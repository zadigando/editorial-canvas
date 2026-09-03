import type { Article } from "../../src/content/domain/archive.ts";
import { articleSchema, publicUrlSchema } from "../../src/content/validation/archive.ts";
import { timestampSchema } from "../../src/content/validation/revision.ts";
import type {
  BodyAnalysis,
  Diagnostic,
  LegacyMedia,
  LegacyTerm,
  SampleEntry,
  StagedPost,
} from "./contracts.ts";
import { analyzeBody, normalizeText } from "./html-analysis.ts";
import { diagnostic, fingerprint } from "./staging.ts";

export type AnalyzedPost = {
  postId: number;
  sourceKey: string;
  sourceUrl: string;
  reason: string;
  rawTitle: string;
  title: string;
  summary: string;
  slug: string;
  classification: SampleEntry["classification"];
  body: BodyAnalysis;
  legacyTerms: LegacyTerm[];
  organizationProposals: {
    status: "proposed";
    review: "unreviewed";
    label: string;
    evidence: string;
  }[];
  media: LegacyMedia[];
  candidate: Article | null;
  diagnostics: Diagnostic[];
};
export function analyzePost(
  stage: StagedPost,
  sample: SampleEntry,
  allMedia: LegacyMedia[],
  allTerms: LegacyTerm[],
): AnalyzedPost {
  const raw = stage.raw;
  const context = { ...sample, url: raw.link };
  const diagnostics: Diagnostic[] = [];
  const add = (
    code: Diagnostic["code"],
    field: string,
    message: string,
    severity: Diagnostic["severity"] = "warning",
  ) => diagnostics.push(diagnostic(context, code, field, message, severity));
  const title = normalizeText(raw.title.rendered);
  const summary = normalizeText(raw.excerpt.rendered);
  if (title !== raw.title.rendered)
    add(
      "TITLE_NORMALIZATION",
      "title.rendered",
      "Markup/entities/Unicode whitespace normalized; raw title retained",
      "info",
    );
  const body = analyzeBody(raw.content.rendered);
  if (body.unsupportedTags.length || body.parserErrors.length || body.activeAttributes.length)
    add(
      "BODY_UNSUPPORTED",
      "content.rendered",
      `Requires body policy: tags=${body.unsupportedTags.join(",")}; parser=${body.parserErrors.join(",")}; active attributes=${body.activeAttributes.join(",")}`,
    );
  for (const pattern of body.artifactPatterns) add("BODY_ARTIFACT", "content.rendered", pattern);
  if (body.images.some((image) => Number(image.width) === 1 || Number(image.height) === 1))
    add(
      "BODY_LEGACY_SIZING",
      "content.rendered",
      "Inline image has a 1px dimension; source retained without repair",
    );
  if (!raw.featured_media)
    add(
      "MEDIA_MISSING",
      "featured_media",
      "No featured media; do not substitute inline images automatically",
    );
  if (body.images.length)
    add(
      "MEDIA_INLINE",
      "content.rendered",
      `${body.images.length} inline image occurrence(s), inventoried separately from featured media`,
      "info",
    );
  const ids = [
    ...new Set(
      [raw.featured_media, ...body.images.map((image) => image.mediaId ?? 0)].filter(
        (id) => id > 0,
      ),
    ),
  ];
  const media = allMedia.filter((item) => ids.includes(item.id));
  for (const id of ids)
    if (!media.some((item) => item.id === id))
      add("MEDIA_MISSING", `media.${id}`, "Referenced public media metadata was not retrieved");
  for (const image of body.images) {
    if (!image.alt?.trim())
      add(
        "MEDIA_ALT_MISSING",
        "content.rendered.img.alt",
        "Inline image has no meaningful alt; no text generated",
      );
    if (/^http:/i.test(image.src)) add("MEDIA_HTTP", "content.rendered.img.src", image.src);
  }
  for (const item of media) {
    if (!item.alt_text.trim())
      add(
        "MEDIA_ALT_MISSING",
        `media.${item.id}.alt_text`,
        "Empty attachment alt text; caption is not substituted",
      );
    const urls = [
      item.source_url,
      ...Object.values(item.media_details.sizes ?? {}).map((size) => size.source_url ?? ""),
    ];
    if (urls.some((url) => /^http:/i.test(url)))
      add("MEDIA_HTTP", `media.${item.id}.source_url`, "Attachment/or generated size uses HTTP");
    if (Object.keys(item.media_details.sizes ?? {}).length > 1)
      add(
        "MEDIA_VARIANTS",
        `media.${item.id}.media_details.sizes`,
        "WordPress generated size family; do not treat variants as distinct original assets",
        "info",
      );
    if (
      /\uFFFD|Ã[\u0080-\u00bf]|Â[\u0080-\u00bf]/u.test(
        item.caption.rendered + item.description.rendered,
      )
    )
      add(
        "BODY_ARTIFACT",
        `media.${item.id}.caption`,
        "Possible encoding artifact in attachment caption/description",
      );
  }
  const legacyTerms = allTerms.filter((term) =>
    (term.taxonomy === "category" ? raw.categories : raw.tags).includes(term.id),
  );
  if (raw.categories.length || raw.tags.length)
    add(
      "TAXONOMY_UNMAPPED",
      "categories/tags",
      "Legacy IDs/names/slugs retained only; no domain taxonomy mapping approved",
    );
  const organizationProposals: AnalyzedPost["organizationProposals"] = legacyTerms
    .filter((term) => ["ZF", "Foton"].includes(normalizeText(term.name)))
    .map((term) => ({
      status: "proposed",
      review: "unreviewed",
      label: normalizeText(term.name),
      evidence: `${term.taxonomy}:${term.id}:${term.slug}`,
    }));
  for (const proposal of organizationProposals)
    add(
      "ORGANIZATION_MAPPING_UNREVIEWED",
      "legacyTerms",
      `Possible organization label ${proposal.label}; no entity, role, relationship status or authorization created`,
    );
  if (sample.classification.status !== "confirmed")
    add(
      "ARTICLE_KIND_UNRESOLVED",
      "classification",
      `${sample.classification.status}: ${sample.classification.basis}`,
    );
  const originalDates: { originalPublishedAt?: string; originalModifiedAt?: string } = {};
  for (const [field, dest] of [
    ["date_gmt", "originalPublishedAt"],
    ["modified_gmt", "originalModifiedAt"],
  ] as const) {
    const value = raw[field];
    if (value && timestampSchema.safeParse(`${value}Z`).success) originalDates[dest] = `${value}Z`;
    else
      add(
        "SOURCE_DATE",
        field,
        "No valid GMT timestamp; local source value retained, timezone not inferred",
      );
  }
  let publicUrl: Article["publicUrl"];
  try {
    const url = new URL(raw.link);
    if (
      url.origin !== new URL(stage.sourceSite).origin ||
      url.search ||
      url.hash ||
      url.username ||
      url.password
    )
      throw new Error("Source URL is not a canonical path on the configured site");
    // Validate the literal source path before URL() can silently collapse dot segments.
    const literal = /^https?:\/\/[^/?#]+(\/[^?#]*)?$/i.exec(raw.link);
    if (!literal) throw new Error("Malformed source URL");
    publicUrl = publicUrlSchema.parse({
      canonicalPath: literal[1] ?? "/",
      ...(raw.slug ? { slug: raw.slug } : {}),
    });
  } catch (error) {
    add("URL_INVALID", "link", String(error), "error");
  }
  let candidate: Article | null = null;
  if (sample.classification.status === "confirmed" && publicUrl && raw.status === "publish") {
    // Mapping/normalizer changes invalidate revision identity; extraction time alone does not.
    const input = {
      type: "article",
      kind: sample.classification.kind,
      title,
      ...(summary ? { summary } : {}),
      publicUrl,
      organizationRefs: [],
      caseIds: [],
      eventIds: [],
      taxonomyRefs: [],
      revision: {
        identity: {
          contentId: `wp:${fingerprint(stage.sourceSite)}:post:${raw.id}`,
          revisionId: `probe-v1:${fingerprint({ raw, classification: sample.classification, version: 1 })}`,
        },
        provenance: {
          system: "wordpress",
          sourceSite: stage.sourceSite,
          sourceType: "post",
          sourceId: raw.id,
          originalUrl: raw.link,
          ...originalDates,
          extractedAt: stage.extractedAt,
        },
        availability: "active",
      },
    };
    const parsed = articleSchema.safeParse(input);
    if (parsed.success) candidate = parsed.data;
    else
      for (const issue of parsed.error.issues)
        add("INVALID_DOMAIN_CANDIDATE", issue.path.join("."), issue.message, "error");
  } else if (sample.classification.status === "confirmed") {
    add(
      "INVALID_DOMAIN_CANDIDATE",
      "status/link",
      "Confirmed kind cannot bypass invalid URL or non-public source state",
      "error",
    );
  }
  return {
    postId: raw.id,
    sourceKey: stage.sourceKey,
    sourceUrl: raw.link,
    reason: sample.reason,
    rawTitle: raw.title.rendered,
    title,
    summary,
    slug: raw.slug,
    classification: sample.classification,
    body,
    legacyTerms,
    organizationProposals,
    media,
    candidate,
    diagnostics,
  };
}

/** Collision candidates are reported on every record; neither title nor slug is identity. */
export function collisionDiagnostics(posts: AnalyzedPost[]): Diagnostic[] {
  const result: Diagnostic[] = [];
  for (const [field, code, key] of [
    ["title", "DUPLICATE_TITLE_CANDIDATE", (p: AnalyzedPost) => p.title],
    ["slug", "DUPLICATE_SLUG_CANDIDATE", (p: AnalyzedPost) => p.slug],
    [
      "link",
      "URL_COLLISION",
      (p: AnalyzedPost) => {
        try {
          return new URL(p.sourceUrl).pathname;
        } catch {
          return "";
        }
      },
    ],
  ] as const) {
    const groups = new Map<string, AnalyzedPost[]>();
    for (const post of posts) {
      const value = key(post);
      if (value) groups.set(value, [...(groups.get(value) ?? []), post]);
    }
    for (const group of groups.values())
      if (group.length > 1)
        for (const post of group)
          result.push({
            code,
            field,
            postId: post.postId,
            sourceUrl: post.sourceUrl,
            severity: code === "URL_COLLISION" ? "error" : "warning",
            message: `Shared ${field} with source IDs ${group
              .filter((p) => p !== post)
              .map((p) => p.postId)
              .join(",")}; no automatic deduplication`,
          });
  }
  return result;
}
