import type { ArticleAssemblyResult, AssemblyDiagnostic } from "./domain/article-revision.ts";
import { articleSchema } from "./validation/archive.ts";
import { editorialDocumentSchema } from "./validation/document.ts";
import {
  assemblyEnvelopeSchema,
  artifactEnvelopeSchema,
  documentBindingSchema,
} from "./validation/article-revision.ts";
import { auditContentSnapshot } from "./validation/snapshot.ts";
import {
  articleMetadataFingerprint,
  canonicalContentJson,
  contentFingerprint,
} from "./fingerprint.ts";

export type AssemblyPolicy = { supportedNormalizationVersions: readonly string[] };
export const defaultAssemblyPolicy: AssemblyPolicy = {
  // "mm-body-v1" stays supported forever for already-assembled historical
  // content normalized before the legacy-HTML table-support bump; "mm-body-v2"
  // is the current normalization version stamped by that pipeline now.
  supportedNormalizationVersions: ["mm-body-v1", "mm-body-v2", "editorial-document-v1"],
};

/** Compare against an existing expected binding. Never mint/relabel one during assembly. */
export async function assembleArticleRevision(
  input: unknown,
  policy: AssemblyPolicy = defaultAssemblyPolicy,
): Promise<ArticleAssemblyResult> {
  const diagnostics: AssemblyDiagnostic[] = [];
  const add = (code: string, path: string, message: string) =>
    diagnostics.push({ code, path, message, severity: "error" });
  const envelope = assemblyEnvelopeSchema.safeParse(input);
  if (!envelope.success)
    return {
      valid: false,
      diagnostics: envelope.error.issues.map((i) => ({
        code: "INVALID_ASSEMBLY_INPUT",
        path: i.path.join("."),
        message: i.message,
        severity: "error",
      })),
    };
  const raw = envelope.data;
  const article = articleSchema.safeParse(raw.article);
  const body = artifactEnvelopeSchema.safeParse(raw.body);
  const binding = documentBindingSchema.safeParse(raw.binding);
  if (!article.success)
    article.error.issues.forEach((i) =>
      add("INVALID_ARTICLE_METADATA", `article.${i.path.join(".")}`, i.message),
    );
  if (!body.success)
    body.error.issues.forEach((i) =>
      add(
        raw.body == null ? "MISSING_DOCUMENT" : "INVALID_BODY_ARTIFACT",
        `body.${i.path.join(".")}`,
        i.message,
      ),
    );
  if (!binding.success)
    binding.error.issues.forEach((i) =>
      add("INVALID_REVISION_BINDING", `binding.${i.path.join(".")}`, i.message),
    );
  const document = editorialDocumentSchema.safeParse(body.success ? body.data.document : undefined);
  if (!document.success)
    document.error.issues.forEach((i) =>
      add(
        body.success && body.data.document != null ? "INVALID_DOCUMENT" : "MISSING_DOCUMENT",
        `body.document.${i.path.join(".")}`,
        i.message,
      ),
    );
  const audit = auditContentSnapshot(raw.snapshot);
  if (!audit.valid)
    audit.diagnostics.forEach((i) =>
      add("INTEGRITY_FAILURE", `snapshot.${i.path.join(".")}`, `${i.code}: ${i.message}`),
    );
  if (!article.success || !body.success || !binding.success || !document.success || !audit.valid)
    return { valid: false, diagnostics };
  const a = article.data,
    b = body.data,
    expected = binding.data;
  for (const [label, id] of [
    ["body", b.identity],
    ["binding", expected.identity],
  ] as const) {
    if (id.contentId !== a.revision.identity.contentId)
      add(
        "CONTENT_ID_MISMATCH",
        `${label}.identity.contentId`,
        "Article and body binding must own the same content identity",
      );
    if (id.revisionId !== a.revision.identity.revisionId)
      add(
        "REVISION_ID_MISMATCH",
        `${label}.identity.revisionId`,
        "Body belongs to a different exact Article revision",
      );
  }
  if (!policy.supportedNormalizationVersions.includes(b.trace.normalizationVersion))
    add(
      "UNSUPPORTED_NORMALIZATION_VERSION",
      "body.trace.normalizationVersion",
      "Normalization version is not supported by the supplied policy",
    );
  if (expected.metadataFingerprint !== (await articleMetadataFingerprint(a)))
    add(
      "METADATA_FINGERPRINT_MISMATCH",
      "binding.metadataFingerprint",
      "Article metadata changed without a new expected revision binding",
    );
  if (expected.bodyFingerprint !== (await contentFingerprint(document.data)))
    add(
      "BODY_FINGERPRINT_MISMATCH",
      "binding.bodyFingerprint",
      "Body changed without a new expected revision binding",
    );
  if (expected.traceFingerprint !== (await contentFingerprint(b.trace)))
    add(
      "BODY_TRACE_MISMATCH",
      "body.trace",
      "Source revision or normalization trace differs from the registered binding",
    );
  if (expected.normalizationStatus !== b.normalizationStatus)
    add(
      "NORMALIZATION_STATUS_MISMATCH",
      "body.normalizationStatus",
      "Normalization assessment differs from the bound artifact",
    );
  const member = audit.snapshot.articles.find(
    (item) => item.revision.identity.contentId === a.revision.identity.contentId,
  );
  if (!member || canonicalContentJson(member) !== canonicalContentJson(a))
    add(
      "INTEGRITY_FAILURE",
      "snapshot.articles",
      "Snapshot must contain this exact Article metadata/revision, not a substitute",
    );
  if (diagnostics.length) return { valid: false, diagnostics };
  return {
    valid: true,
    diagnostics: [],
    value: {
      article: a,
      body: { ...b, document: document.data },
      binding: expected,
      assemblyId: `article-assembly-v1:${await contentFingerprint(expected)}`,
    },
  };
}
