/** Trusted LOCAL importer core. No browser route imports this module. */
import { createHash } from "node:crypto";
import type { Article } from "../../src/content/domain/archive.ts";
import type { ArticleRevisionContent, DocumentRevisionArtifact, DocumentRevisionBinding } from "../../src/content/domain/article-revision.ts";
import type { EditorialDocument } from "../../src/content/domain/document.ts";
import { assembleArticleRevision } from "../../src/content/assemble-article-revision.ts";
import { articleMetadataFingerprint, canonicalContentJson, contentFingerprint } from "../../src/content/fingerprint.ts";
export { historicalSrcDoc } from "../../src/content/legacy-html.ts";

export const sha256 = (bytes: Uint8Array | string) =>
  createHash("sha256").update(bytes).digest("hex");

export type ArchiveOperation = {
  operation_id: string;
  source_key: string;
  operation: string;
  source_fingerprint_sha256: string;
  phase?: string;
  entity?: string;
  taxonomy?: string;
  target_path?: string;
  target_id?: string | null;
  revision_id?: string | null;
  wordpress_attachment_id?: number | null;
  variant_role?: string;
  url?: string;
  filename?: string;
  sha256?: string | null;
  byte_size?: number | null;
  width?: number | null;
  height?: number | null;
  mime_type?: string | null;
  metadata?: unknown;
  extracted_at?: string;
  title?: string;
  plain_title?: string;
  original_published_date?: string;
  expected_destination_fingerprint_sha256?: string | null;
  expected_destination_revision_fingerprint_sha256?: string | null;
  /** RECONCILE_EXACT: frozen from the internal production snapshot. */
  expected_head_revision_id?: string;
  expected_draft_version?: number;
  expected_case_head_revision_id?: string;
  expected_case_draft_version?: number;
  expected_case_content_fingerprint?: string;
  expected_case_revision_fingerprint_sha256?: string;
  original_html_sha256?: string;
  portfolio_slug?: string;
  case_slug?: string;
  source_url?: string;
  slug?: string;
  path?: string | null;
  referenced_asset_source_keys?: string[];
  referenced_media_urls?: string[];
  failed_asset_source_keys?: string[];
  unresolved_media_urls?: string[];
  source_access_pending_featured_media_id?: number | null;
  [key: string]: unknown;
};
export type ArchivePlan = {
  schema: string;
  source_snapshot_manifest_sha256: string;
  new_source_fingerprint_sha256: string;
  destination_snapshot_sha256: string;
  target_identity: string;
  /** "PORTFOLIO_SUPPLEMENT" carries its own Portfolio-shaped final-count
   * reporting in summarizeArchive; "SUPPLEMENT" is the general-purpose kind
   * for any other narrowly-scoped plan (e.g. a single held-item resolution)
   * that supersedes a prior completed plan — see apply-driver.ts's gate-
   * continuation logic, which accepts either as long as `supersedes_plan_sha256`
   * and `superseded_phase_counts` are also present and verified. */
  plan_kind?: "PORTFOLIO_SUPPLEMENT" | "SUPPLEMENT";
  supersedes_plan_sha256?: string;
  superseded_phase_counts?: Record<string, number>;
  reviewed_full_plan_sha256?: string;
  operations: ArchiveOperation[];
};
export type ArchiveFinding = { code: string; sourceKey?: string; detail: string };
export type ArchivePreflight = {
  ok: boolean;
  planSha256: string;
  sourceSnapshotSha256: string;
  /** Fail closed: nothing may be applied while any of these exist. */
  blockers: ArchiveFinding[];
  /** Per-item: the operation is not executable until a human decision lands
   * in a NEW plan. Never blocks unrelated operations. */
  holds: ArchiveFinding[];
  /** Known, explicitly preserved source gaps (SOURCE_MISSING /
   * SOURCE_ACCESS_PENDING and the documents citing them). Recorded, never
   * invented, never a global blocker. */
  findings: ArchiveFinding[];
  operationCounts: Record<string, number>;
};

/** v1 plans (including the stale Work plan dd266216…) are superseded: v2
 * adds the internal production snapshot and frozen exact-match revisions. */
export const PLAN_SCHEMA = "mm-editorial.wordpress-applicable-plan.v2";
export const EXECUTABLE_OPERATIONS: ReadonlySet<string> = new Set([
  "MEDIA_UPLOAD", "ASSET_ARCHIVE", "HISTORICAL_PAGE_IMPORT", "CREATE", "RECONCILE_EXACT",
  "CREATE_CASE", "RECONCILE_CASE",
]);
export const HELD_OPERATIONS: ReadonlySet<string> = new Set(["REVIEW_LIKELY", "REVIEW_AMBIGUOUS"]);
export const SOURCE_GAP_OPERATIONS: ReadonlySet<string> = new Set(["SOURCE_MISSING", "SOURCE_ACCESS_PENDING"]);
const RECORD_ONLY_OPERATIONS: ReadonlySet<string> = new Set(["NO_OP"]);

/** Position of `op` among the executable operations of its phase, in plan
 * order — the value its phase checkpoint must hold when it is applied. */
export function executableIndex(plan: ArchivePlan, op: ArchiveOperation): number {
  return plan.operations
    .filter((x) => x.phase === op.phase && EXECUTABLE_OPERATIONS.has(x.operation))
    .findIndex((x) => x.operation_id === op.operation_id);
}

/** Parses the exact bytes that the operator approved; no reserialized SHA. */
export function readApprovedPlan(rawBytes: Uint8Array, approvedSha256: string): ArchivePlan {
  if (!/^[a-f0-9]{64}$/.test(approvedSha256) || sha256(rawBytes) !== approvedSha256)
    throw new Error("Stale or unapproved plan SHA-256");
  const plan = JSON.parse(new TextDecoder().decode(rawBytes)) as ArchivePlan;
  if (plan.schema !== PLAN_SCHEMA)
    throw new Error(`Unsupported or superseded migration plan schema: ${String(plan.schema)}`);
  if (new Set(plan.operations.map((o) => o.operation_id)).size !== plan.operations.length ||
      new Set(plan.operations.map((o) => o.source_key)).size !== plan.operations.length)
    throw new Error("Duplicate operation identity or source key");
  for (const op of plan.operations) {
    const identity=sha256(`${op.source_key}\n${op.operation}\n${op.source_fingerprint_sha256}`);
    if (op.operation_id!==identity) throw new Error(`Invalid source operation identity: ${op.source_key}`);
  }
  return plan;
}

export function preflightPlan(input: {
  plan: ArchivePlan;
  approvedSha256: string;
  rawPlan: Uint8Array;
  sourceSnapshotSha256: string;
  currentDestinationSnapshotSha256?: string;
  /** Set only by a caller that has independently verified (via
   * destination-snapshot.ts's `verifyLegacyDestinationBaseline`) that a
   * cryptographically-authentic frozen legacy snapshot — one whose own
   * SHA-256 equals this exact plan's `destination_snapshot_sha256` — has a
   * non-Case-table projection matching the current live snapshot's
   * projection. Never true merely because the caller decided to trust the
   * live hash; it requires an artifact that hashes to the plan's own frozen
   * value. Lets an approved plan captured under an older destination-
   * snapshot algorithm (one that still fingerprinted Case content) pass this
   * check without weakening drift detection for anything else. */
  destinationBaselineVerified?: boolean;
  targetIdentity: string;
  assets: ReadonlySet<string>;
}): ArchivePreflight {
  const blockers: ArchiveFinding[] = [];
  const holds: ArchiveFinding[] = [];
  const findings: ArchiveFinding[] = [];
  const entry = (code: string, detail: string, sourceKey?: string): ArchiveFinding =>
    ({ code, detail, ...(sourceKey ? { sourceKey } : {}) });
  const fail = (code: string, detail: string, sourceKey?: string) =>
    blockers.push(entry(code, detail, sourceKey));
  let plan: ArchivePlan;
  try {
    plan = readApprovedPlan(input.rawPlan, input.approvedSha256);
  } catch (error) {
    fail("STALE_PLAN", String(error));
    plan = input.plan;
  }
  if (canonicalContentJson(plan) !== canonicalContentJson(input.plan))
    fail("PLAN_PAYLOAD_DRIFT", "Caller plan differs from the approved plan bytes");
  if (plan.source_snapshot_manifest_sha256 !== input.sourceSnapshotSha256)
    fail("SOURCE_DRIFT", "Frozen WordPress snapshot SHA differs");
  if (!input.currentDestinationSnapshotSha256 ||
      (plan.destination_snapshot_sha256 !== input.currentDestinationSnapshotSha256 &&
        !input.destinationBaselineVerified))
    fail("DESTINATION_DRIFT", "Current read-only CMS fingerprint must match");
  if (plan.target_identity !== input.targetIdentity)
    fail("TARGET_MISMATCH", "Expected target Worker/D1 identity differs");
  const counts: Record<string, number> = {};
  for (const op of plan.operations) {
    counts[op.operation] = (counts[op.operation] ?? 0) + 1;
    if (HELD_OPERATIONS.has(op.operation))
      holds.push(entry("UNRESOLVED_MATCH", "Human review required before merging", op.source_key));
    else if (SOURCE_GAP_OPERATIONS.has(op.operation))
      findings.push(entry(op.operation, "Source binary or private attachment unavailable; preserved as unresolved", op.source_key));
    else if (!EXECUTABLE_OPERATIONS.has(op.operation) && !RECORD_ONLY_OPERATIONS.has(op.operation))
      fail("UNKNOWN_OPERATION", `Operation type ${op.operation} has no importer path`, op.source_key);
    // The plan claims these bytes will be uploaded: absence is fail-closed.
    if (["MEDIA_UPLOAD", "ASSET_ARCHIVE"].includes(op.operation) &&
        !input.assets.has(op.source_key))
      fail("ASSET_MISSING", "Verified binary unavailable", op.source_key);
    if (op.operation === "RECONCILE_EXACT" &&
        (typeof op.target_id !== "string" || typeof op.expected_head_revision_id !== "string" ||
         typeof op.expected_draft_version !== "number" || typeof op.target_path !== "string"))
      fail("EXACT_INTERNAL_FINGERPRINT_UNKNOWN",
        "Exact match lacks frozen D1 owner/head revision/draft version", op.source_key);
    if (op.operation === "CREATE_CASE" &&
        (typeof op.target_id !== "string" ||
         !op.target_id.startsWith("wp-portfolio-case:") ||
         typeof op.case_slug !== "string" ||
         typeof op.title !== "string" ||
         op.target_path !== `/cases/${String(op.case_slug)}`))
      fail("CASE_CREATE_IDENTITY_INVALID",
        "Portfolio Case create lacks exact importer-owned identity/path/title", op.source_key);
    // Provenance-only: unlike RECONCILE_EXACT, no frozen head revision/draft
    // version/content fingerprint is required here — the live apply guard
    // (apply-driver.ts's reconcileCaseTargetChange) only re-checks published/
    // not-trashed/primary-path-owner at apply time, so a legitimate edit to
    // the existing Case after this plan was approved never blocks reconcile.
    if (op.operation === "RECONCILE_CASE" &&
        (typeof op.target_id !== "string" || typeof op.target_path !== "string"))
      fail("CASE_RECONCILE_IDENTITY_INVALID",
        "Portfolio Case reconcile lacks approved target Case id/path", op.source_key);
  }
  return { ok: blockers.length === 0, planSha256: input.approvedSha256,
           sourceSnapshotSha256: input.sourceSnapshotSha256, blockers, holds, findings,
           operationCounts: counts };
}

export type WordPressPost = {
  id: number; type: string; slug: string; link: string;
  date: string; date_gmt: string; modified_gmt: string;
  title: { rendered: string }; excerpt: { rendered: string };
  content: { rendered: string }; categories: number[]; tags: number[];
  author: number; featured_media: number;
};

/** These fields are created ONLY here; the regular draft/revision service
 * continues hardcoding { system: "native" }. No Admin request takes them. */
export function trustedWordpressProvenance(
  post: WordPressPost, sourceFingerprint: string, snapshotFingerprint: string,
  extractedAt: string,
) {
  if (!/^[a-f0-9]{64}$/.test(sourceFingerprint) ||
      !/^[a-f0-9]{64}$/.test(snapshotFingerprint) ||
      !/^https:\/\/mmeditorial\.com\.br\//.test(post.link) ||
      post.type !== "post" || !Number.isSafeInteger(post.id) || post.id <= 0)
    throw new Error("Invalid trusted WordPress source evidence");
  const wpUtc = (value: string) => value.endsWith("Z") ? value : `${value}Z`;
  return {
    system: "wordpress" as const,
    sourceSite: "https://mmeditorial.com.br",
    sourceType: "post",
    sourceId: post.id,
    originalUrl: post.link,
    originalSlug: post.slug,
    originalPublishedAt: wpUtc(post.date_gmt),
    originalModifiedAt: wpUtc(post.modified_gmt),
    extractedAt,
    sourceFingerprintSha256: sourceFingerprint,
    snapshotFingerprintSha256: snapshotFingerprint,
  };
}

/** The canonical document is explicitly review-required; the *complete*
 * rendered HTML is stored byte-for-byte in wordpress_archive_documents. It
 * cannot be silently inferred to be a faithful structured normalization. */
export async function buildWordpressArticleRevision(input: {
  post: WordPressPost;
  plainTitle: string;
  sourceFingerprint: string;
  snapshotFingerprint: string;
  extractedAt: string;
  contentId: string;
  revisionId: string;
}): Promise<ArticleRevisionContent> {
  const { post } = input;
  const identity = { contentId: input.contentId, revisionId: input.revisionId };
  const document: EditorialDocument = { version: 2, blocks: [{ type: "paragraph", content: [{
    type: "text", text: "Conteúdo histórico preservado integralmente no arquivo WordPress; revisão da apresentação pendente.",
  }] }] };
  const article: Article = {
    type: "article", kind: "release", title: input.plainTitle,
    editorialDate: post.date.slice(0, 10),
    organizationRefs: [], caseIds: [], eventIds: [], taxonomyRefs: [],
    revision: { identity,
      provenance: trustedWordpressProvenance(post, input.sourceFingerprint,
                                             input.snapshotFingerprint, input.extractedAt),
      availability: "archived" },
  };
  const body: DocumentRevisionArtifact = {
    identity, document,
    trace: { sourceKey: `wordpress:post:${post.id}`,
             sourceRevision: post.modified_gmt,
             normalizationVersion: "editorial-document-v1",
             inputFingerprint: input.sourceFingerprint },
    normalizationStatus: "review-required",
  };
  const binding: DocumentRevisionBinding = {
    version: 1, identity,
    metadataFingerprint: await articleMetadataFingerprint(article),
    bodyFingerprint: await contentFingerprint(document),
    traceFingerprint: await contentFingerprint(body.trace),
    normalizationStatus: body.normalizationStatus,
  };
  const assembled = await assembleArticleRevision({article, body, binding,
    snapshot:{organizations:[], articles:[article], cases:[], events:[], terms:[]}});
  if (!assembled.valid) throw new Error("WordPress canonical revision invalid: " + JSON.stringify(assembled.diagnostics));
  return assembled.value;
}

/** Browser rendering must never use dangerouslySetInnerHTML with this HTML.
 * Sandboxed srcdoc keeps original tables/styles/form/iframe evidence intact;
 * scripts, nested frames, forms and outgoing requests are blocked by CSP. */
export function safeLegacyAssetHeaders(mime: string, filename: string, quarantined: boolean) {
  const safe = filename.replace(/[\r\n"\\]/g, "_").slice(0, 180);
  const inline = !quarantined && /^image\/(jpeg|png|webp|x-icon)$/.test(mime);
  return {
    "Content-Type": quarantined ? "application/octet-stream" : mime,
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${safe}"`,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox",
  };
}
