/**
 * Shared types + primitives for the WordPress Release HYDRATION pipeline.
 *
 * Scope: this tool never creates or reconciles a Release (that already
 * happened — see tools/wordpress-public-archive/). It only replaces the
 * deliberate placeholder body/cover of an already-imported CREATE Release
 * draft with content derived from the immutable
 * `wordpress_archive_documents.rendered_html` + `wordpress_archive_assets`
 * rows that import already preserved. It touches `article_drafts` and
 * `media_assets` only — never `article_revisions`, `article_publication_head`,
 * `canonical_urls`, or any `wordpress_archive_*` table.
 */
import { createHash } from "node:crypto";
import type { EditorialDocument } from "../../src/content/domain/document.ts";
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";
import type { ArticleDraftMetadata } from "../../src/server/editorial/validation/draft.ts";

export const sha256 = (bytes: Uint8Array | string) =>
  createHash("sha256").update(bytes).digest("hex");

/** Every id passed here is already a ledger-verified `target_id` — an opaque
 * string this tool never accepts from free-form input — so a plain quoted
 * IN-list (the read-only transport compiles binds to SQL literals
 * client-side, not real server-side parameters) is safe; still escaped via
 * the same single-quote doubling SQLite itself uses. */
export function quotedList(values: readonly string[]): string {
  return values.map((v) => `'${v.replace(/'/g, "''")}'`).join(", ");
}

/**
 * Chunks an IN-list query over `ids` and concatenates results. MANDATORY for
 * every query against a content-ID list this size (~1,300): a single
 * unchunked `WHERE content_id IN (...)` this large has been observed, in
 * production, to occasionally return a wrong/stale value for one row deep in
 * the list even when `success: true` and the row count are both correct — a
 * D1/SQLite large-IN-list edge case, not a transient network fluke (it
 * reproduced consistently for the same row across repeated queries). Small,
 * separately-queried chunks avoid the edge case entirely and this has been
 * verified against the exact same production data. This is ALSO needed for
 * tables with large per-row payloads (`rendered_html`, `document_json`),
 * where the read-only transport's 16MiB subprocess-output cap is the
 * concern — but the correctness issue above is the more important reason
 * this is never optional, even for small-column queries.
 */
export async function fetchChunked<T>(
  db: D1Database,
  ids: readonly string[],
  chunkSize: number,
  buildSql: (idList: string) => string,
): Promise<T[]> {
  const totalChunks = Math.ceil(ids.length / chunkSize);
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const chunkIndex = i / chunkSize;
    // A production incident (D3A.6) had a batched-read failure whose only
    // clue was a bare "Wrangler subprocess failed:" — no indication of WHICH
    // of several sequential chunk reads had failed. Every failure here is
    // rethrown with that chunk's position/size so a forensic read never has
    // to guess.
    try {
      const result = await db.prepare(buildSql(quotedList(chunk))).all<T>();
      if (!result.success) {
        throw new Error(`Chunked query failed (chunk ${chunkIndex}/${totalChunks - 1}, ${chunk.length} ids, offset ${i}): result.success was false`);
      }
      out.push(...result.results);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(
        `fetchChunked: chunk ${chunkIndex}/${totalChunks - 1} (${chunk.length} ids, offset ${i}) failed: ${message}`,
      );
    }
  }
  return out;
}

/** Deterministic JSON: object keys sorted recursively, arrays left in order.
 * Identical in behavior to tools/wordpress-public-archive/derive-plan.ts's
 * canonicalJson — redefined here rather than imported so this tool has no
 * import-time dependency on that (separately owned, uncommitted) module. */
export const canonicalJson = (value: unknown, indent?: number): string =>
  JSON.stringify(
    value,
    (_key, val: unknown) =>
      val && typeof val === "object" && !Array.isArray(val)
        ? Object.fromEntries(
            Object.entries(val as Record<string, unknown>).sort(([a], [b]) =>
              a < b ? -1 : a > b ? 1 : 0,
            ),
          )
        : val,
    indent,
  );

export const hashOf = (value: unknown): string => sha256(canonicalJson(value));

export const HYDRATION_PLAN_SCHEMA = "mm-editorial.wordpress-hydration-plan.v1";

/**
 * The exact literal body every CREATE-imported Release draft was given by
 * `buildWordpressArticleRevision` (tools/wordpress-public-archive/core.ts:218-220).
 * Duplicated here deliberately rather than imported: that module is separate,
 * uncommitted, already-executed-against-production tooling for a DIFFERENT
 * phase (import), and this tool must not create a load-bearing dependency on
 * it. A focused test asserts this constant's hash the same way plan
 * generation does, so drift between the two literals would fail loudly.
 */
export const PLACEHOLDER_DOCUMENT: EditorialDocument = {
  version: 2,
  blocks: [
    {
      type: "paragraph",
      content: [
        {
          type: "text",
          text: "Conteúdo histórico preservado integralmente no arquivo WordPress; revisão da apresentação pendente.",
        },
      ],
    },
  ],
};
export const PLACEHOLDER_DOCUMENT_HASH = hashOf(PLACEHOLDER_DOCUMENT);

/** Per-Release plan item: every field the apply step must re-verify (drift
 * protection) plus the exact target it would write. Nothing here is ever
 * re-derived at apply time from title/date/slug — only from the frozen
 * hashes and the ledger-verified contentId. */
export type HydrationPlanItem = {
  sourceKey: string; // "wordpress:post:<id>"
  wordpressPostId: number;
  contentId: string; // CMS article content_id (target of the archive import)
  currentDraftVersion: number;
  currentDraftDocumentHash: string; // must equal PLACEHOLDER_DOCUMENT_HASH at plan time
  currentDraftMetadataHash: string;
  expectedTitle: string;
  expectedEditorialDate: string | null;
  expectedCanonicalPath: string | null;
  sourceArchiveRenderedHtmlHash: string; // sha256 of the immutable archived HTML used
  inlineMediaMappingHash: string; // sha256(canonicalJson(inline media resolution decisions))
  featuredImageDecisionHash: string; // sha256(canonicalJson(cover decision))
  targetDocumentHash: string;
  targetMetadataHash: string;
  targetDocument: EditorialDocument;
  targetMetadata: ArticleDraftMetadata;
  mediaAssetsToPromote: PromotedMediaAsset[];
  diagnostics: HydrationDiagnostic[];
};

export type PromotedMediaAsset = {
  mediaId: string; // "native-image:<sha256>"
  objectKey: string; // existing "wordpress-public-archive/sha256/<sha256>" R2 key (zero-copy)
  contentHash: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  byteSize: number;
  width: number;
  height: number;
};

export type HydrationDiagnostic = {
  code:
    | "FEATURED_MEDIA_NONE_IN_SOURCE"
    | "FEATURED_MEDIA_UNRESOLVED"
    | "FEATURED_MEDIA_UNSUPPORTED_MIME"
    | "FEATURED_MEDIA_PROMOTED"
    | "FEATURED_MEDIA_SUPPRESSED_DECORATIVE_DUPLICATE"
    | "FEATURED_MEDIA_SUPPRESSED_TOO_SMALL"
    | "INLINE_MEDIA_UNRESOLVED"
    | "INLINE_MEDIA_UNSUPPORTED_MIME"
    | "INLINE_MEDIA_PROMOTED"
    | "INLINE_MEDIA_HTTP_SOURCE"
    | "INLINE_MEDIA_SUPPRESSED_DECORATIVE_DUPLICATE"
    | "PAGE_ARTIFACT_REMOVED"
    | "TITLE_DATE_HEADER_REMOVED";
  detail: string;
};

/**
 * Deliberately carries NO generation timestamp or other volatile metadata:
 * this exact object is what gets canonically serialized and SHA-256'd into
 * the production confirmation token (`readApprovedHydrationPlan`), so two
 * plan generations against unchanged production state must produce
 * byte-identical output. A human-readable generation time is reported
 * separately by the CLI (outside the hashed artifact), never embedded here.
 */
export type HydrationPlan = {
  schema: typeof HYDRATION_PLAN_SCHEMA;
  targetIdentity: string;
  sourceArchivePlanSha256: string; // the wordpress_archive_gate.approved_plan_sha256 this depends on
  items: HydrationPlanItem[];
};

export function planBytes(plan: HydrationPlan): Uint8Array {
  return new TextEncoder().encode(canonicalJson(plan, 2) + "\n");
}

export function readApprovedHydrationPlan(rawBytes: Uint8Array, approvedSha256: string): HydrationPlan {
  if (!/^[a-f0-9]{64}$/.test(approvedSha256) || sha256(rawBytes) !== approvedSha256)
    throw new Error("Stale or unapproved hydration plan SHA-256");
  const plan = JSON.parse(new TextDecoder().decode(rawBytes)) as HydrationPlan;
  if (plan.schema !== HYDRATION_PLAN_SCHEMA)
    throw new Error(`Unsupported or superseded hydration plan schema: ${String(plan.schema)}`);
  if (new Set(plan.items.map((i) => i.contentId)).size !== plan.items.length)
    throw new Error("Duplicate contentId in hydration plan");
  return plan;
}
