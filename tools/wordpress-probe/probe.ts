import { auditContentSnapshot } from "../../src/content/validation/snapshot.ts";
import { timestampSchema } from "../../src/content/validation/revision.ts";
import { evaluatePublication } from "../../src/content/domain/evaluate-publication.ts";
import { analyzePost, collisionDiagnostics, type AnalyzedPost } from "./analyze.ts";
import { analyzeBody } from "./html-analysis.ts";
import { normalizeLegacyBody } from "./normalize-body.ts";
import { assembleProbeArticle } from "./assemble.ts";
import {
  mediaSchema,
  termSchema,
  type Diagnostic,
  type LegacyMedia,
  type LegacyTerm,
  type SampleEntry,
  type StagedPost,
} from "./contracts.ts";
import type { FetchResult, ReadClient } from "./read-client.ts";
import { diagnostic, stagePost } from "./staging.ts";

/** Sequential bounded probe. No archives, CMS writes, media downloads or inferred relations. */
export async function runProbe(
  client: ReadClient,
  sample: readonly SampleEntry[],
  extractedAt: string,
) {
  timestampSchema.parse(extractedAt);
  if (
    !sample.length ||
    sample.length > 12 ||
    new Set(sample.map((item) => item.id)).size !== sample.length
  )
    throw new Error("Probe requires 1–12 distinct explicitly selected post IDs");
  const diagnostics: Diagnostic[] = [];
  const stages: StagedPost[] = [];
  const responses: { requestedPostId: number | null; response: FetchResult }[] = [];
  const media: LegacyMedia[] = [];
  const terms: LegacyTerm[] = [];
  let fetched = 0;
  const attemptStart = client.attempts.length;
  for (const item of sample) {
    try {
      const response = await client.post(item.id);
      responses.push({ requestedPostId: item.id, response });
      fetched++;
      const result = stagePost(response.data, client.sourceSite, extractedAt, item);
      diagnostics.push(...result.diagnostics);
      if (result.stage) stages.push(result.stage);
    } catch (error) {
      diagnostics.push(diagnostic(item, "SOURCE_FETCH", "post", String(error), "error"));
    }
  }
  const sampleFor = (stage: StagedPost) => ({
    ...sample.find((item) => item.id === stage.raw.id)!,
    url: stage.raw.link,
  });
  const resources = ["media", "categories", "tags"] as const;
  for (const resource of resources) {
    const references = new Map<number, StagedPost[]>();
    for (const stage of stages) {
      const ids =
        resource === "media"
          ? [
              stage.raw.featured_media,
              ...analyzeBody(stage.raw.content.rendered).images.map((image) => image.mediaId ?? 0),
            ]
          : resource === "categories"
            ? stage.raw.categories
            : stage.raw.tags;
      for (const id of new Set(ids.filter((id) => Number.isSafeInteger(id) && id > 0)))
        references.set(id, [...(references.get(id) ?? []), stage]);
    }
    const ids = [...references.keys()].sort((a, b) => a - b);
    const capped = ids.slice(0, 40);
    for (const id of ids.slice(40))
      for (const stage of references.get(id)!)
        diagnostics.push(
          diagnostic(
            sampleFor(stage),
            "PROBE_LIMIT",
            resource,
            "Metadata cap of 40 IDs per resource reached; excess IDs remain unresolved",
          ),
        );
    for (let offset = 0; offset < capped.length; offset += 20) {
      const chunk = capped.slice(offset, offset + 20);
      const owners = [...new Set(chunk.flatMap((id) => references.get(id)!))];
      try {
        const response =
          resource === "media" ? await client.media(chunk) : await client.terms(resource, chunk);
        responses.push({ requestedPostId: null, response });
        if (!Array.isArray(response.data)) throw new Error("Expected public REST collection array");
        if (response.totalPages !== null && response.totalPages > 1)
          for (const stage of owners)
            diagnostics.push(
              diagnostic(
                sampleFor(stage),
                "PROBE_LIMIT",
                resource,
                "Unexpected additional metadata pages; not followed automatically",
              ),
            );
        const found = new Set<number>();
        for (const row of response.data) {
          const parsed =
            resource === "media" ? mediaSchema.safeParse(row) : termSchema.safeParse(row);
          if (!parsed.success) {
            for (const stage of owners)
              diagnostics.push(
                diagnostic(
                  sampleFor(stage),
                  resource === "media" ? "MEDIA_METADATA_INVALID" : "SOURCE_SHAPE",
                  resource,
                  parsed.error.issues
                    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
                    .join("; "),
                ),
              );
          } else if (
            !chunk.includes(parsed.data.id) ||
            found.has(parsed.data.id) ||
            (resource !== "media" &&
              "taxonomy" in parsed.data &&
              parsed.data.taxonomy !== (resource === "categories" ? "category" : "post_tag"))
          ) {
            for (const stage of owners)
              diagnostics.push(
                diagnostic(
                  sampleFor(stage),
                  "SOURCE_SHAPE",
                  resource,
                  "Unexpected/duplicate metadata identity or taxonomy in response",
                  "error",
                ),
              );
          } else {
            found.add(parsed.data.id);
            if ("mime_type" in parsed.data) media.push(parsed.data);
            else terms.push(parsed.data);
          }
        }
        for (const id of chunk.filter((id) => !found.has(id)))
          for (const stage of references.get(id)!)
            diagnostics.push(
              diagnostic(
                sampleFor(stage),
                resource === "media" ? "MEDIA_MISSING" : "TAXONOMY_UNMAPPED",
                `${resource}.${id}`,
                "Referenced metadata absent from public collection",
              ),
            );
      } catch (error) {
        for (const stage of owners)
          diagnostics.push(
            diagnostic(sampleFor(stage), "SOURCE_FETCH", resource, String(error), "error"),
          );
      }
    }
  }
  const records: AnalyzedPost[] = [];
  for (const stage of stages) {
    try {
      const record = analyzePost(stage, sampleFor(stage), media, terms);
      records.push(record);
      diagnostics.push(...record.diagnostics);
    } catch (error) {
      diagnostics.push(
        diagnostic(
          sampleFor(stage),
          "INVALID_DOMAIN_CANDIDATE",
          "analysis",
          String(error),
          "error",
        ),
      );
    }
  }
  diagnostics.push(...collisionDiagnostics(records));
  const candidates = records.flatMap((record) => (record.candidate ? [record.candidate] : []));
  const audit = auditContentSnapshot({
    organizations: [],
    articles: candidates,
    cases: [],
    events: [],
    terms: [],
  });
  if (!audit.valid)
    for (const issue of audit.diagnostics) {
      const index =
        issue.path[0] === "articles" && typeof issue.path[1] === "number" ? issue.path[1] : null;
      const affected =
        index === null
          ? records
          : records.filter((record) => record.candidate === candidates[index]);
      for (const record of affected)
        diagnostics.push({
          code: "INVALID_DOMAIN_CANDIDATE",
          postId: record.postId,
          sourceUrl: record.sourceUrl,
          severity: "error",
          field: issue.path.join("."),
          message: `${issue.code}: ${issue.message}`,
        });
    }
  const publicationChecks = candidates.map((candidate) => ({
    contentId: candidate.revision.identity.contentId,
    decision: evaluatePublication({
      revision: candidate.revision,
      exposure: "standard",
      channel: "public",
      now: extractedAt,
    }),
  }));
  diagnostics.sort(
    (a, b) =>
      a.postId - b.postId ||
      a.code.localeCompare(b.code, "en") ||
      a.field.localeCompare(b.field, "en") ||
      a.message.localeCompare(b.message, "en"),
  );
  const counts: Record<string, number> = {};
  for (const issue of diagnostics) counts[issue.code] = (counts[issue.code] ?? 0) + 1;
  const attempts = client.attempts.slice(attemptStart);
  // Independent of Article classification and staging success; raw records stay untouched.
  const bodyNormalizations = stages.map((stage) => ({
    postId: stage.raw.id,
    result: normalizeLegacyBody({
      source: {
        key: stage.sourceKey,
        postId: stage.raw.id,
        url: stage.raw.link,
        revision: stage.responseHash,
      },
      html: stage.raw.content.rendered,
      media,
      featuredMediaId: stage.raw.featured_media,
    }),
  }));
  const articleAssemblies = [];
  for (const stage of stages) {
    const normalized = bodyNormalizations.find((item) => item.postId === stage.raw.id)!.result;
    try {
      articleAssemblies.push(
        await assembleProbeArticle(
          stage,
          sampleFor(stage),
          records.find((item) => item.postId === stage.raw.id)?.candidate ?? null,
          normalized,
          media,
          terms,
          extractedAt,
        ),
      );
    } catch {
      articleAssemblies.push({
        postId: stage.raw.id,
        status: "adapter-invalid" as const,
        reason: "Assembly adapter failed; original staged record retained",
      });
    }
  }
  return {
    raw: { extractedAt, sourceSite: client.sourceSite, responses, stages },
    report: {
      version: 1,
      extractedAt,
      sourceSite: client.sourceSite,
      summary: {
        requested: sample.length,
        fetched,
        staged: stages.length,
        candidates: candidates.length,
        unresolved: sample
          .filter(
            (item) => !records.some((record) => record.postId === item.id && record.candidate),
          )
          .map((item) => item.id),
        httpFailures: attempts.filter((attempt) => attempt.status !== null && attempt.status >= 400)
          .length,
        failedAttempts: attempts.filter((attempt) => attempt.error !== null).length,
        mediaRecords: media.length,
        taxonomyRecords: terms.length,
        diagnosticCounts: counts,
      },
      sample,
      records,
      diagnostics,
      attempts,
      publicationChecks,
      bodyNormalizations,
      articleAssemblies,
      domainSnapshot: {
        valid: audit.valid,
        diagnostics: audit.diagnostics,
        scope:
          "Metadata-only candidates with confirmed kind; mappings, body, media and editorial approval remain incomplete",
      },
    },
  };
}
