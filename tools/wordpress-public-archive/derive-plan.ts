/** Derives a NEW v2 candidate plan from the recovered v1 plan plus the
 * CURRENT read-only production snapshot and the review-decision file. The
 * v1 plan is an input pinned by its byte SHA-256, never apply authority.
 * Pure and offline: identical inputs always produce identical plan bytes.
 * Every v1 source key is carried over exactly once; operation identities
 * are recomputed and checked. Anything unresolvable throws. */
import { readFileSync } from "node:fs";
import { PLAN_SCHEMA, sha256, type ArchiveOperation, type ArchivePlan } from "./core.ts";
import { destinationSnapshotSha256, snapshotRows, type DestinationSnapshot, type DraftRow,
  type HeadRow, type RevisionRow, type UrlRow } from "./destination-snapshot.ts";

type Row = Record<string, unknown>;
type Decisions = {
  schema: string;
  likely_release: { source_key: string; candidate_content_id: string; candidate_path: string;
    recommendation: "SAME_CONTENT" | "DISTINCT_CONTENT"; evidence: string[]; approved: boolean };
  portfolio: { source_url: string; proposed_disposition: string; proposed_target_id: string | null;
    candidate_disposition?: string; proposed_title?: string;
    confidence: string; evidence: string; approved: boolean }[];
};

export const canonicalJson = (value: unknown, indent?: number): string =>
  JSON.stringify(value, (_key, val: unknown) =>
    val && typeof val === "object" && !Array.isArray(val)
      ? Object.fromEntries(Object.entries(val as Row).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : val, indent);

const operationId = (op: { source_key: string; operation: string; source_fingerprint_sha256: string }) =>
  sha256(`${op.source_key}\n${op.operation}\n${op.source_fingerprint_sha256}`);

export function derivePlan(input: {
  recoveredPlanBytes: Uint8Array; recoveredPlanSha256: string;
  destination: DestinationSnapshot; decisionsBytes: Uint8Array;
  targetIdentity: string; repositoryHead: string;
}): { bytes: Uint8Array; sha256: string; plan: ArchivePlan } {
  if (sha256(input.recoveredPlanBytes) !== input.recoveredPlanSha256)
    throw new Error("Recovered plan bytes differ from the pinned input SHA-256");
  const v1 = JSON.parse(new TextDecoder().decode(input.recoveredPlanBytes)) as ArchivePlan & Row;
  if (v1.schema !== "mm-editorial.wordpress-applicable-plan.v1") throw new Error("Input is not a v1 plan");
  if (destinationSnapshotSha256(input.destination.tables) !== input.destination.sha256)
    throw new Error("Destination snapshot content does not match its own fingerprint");
  const decisions = JSON.parse(new TextDecoder().decode(input.decisionsBytes)) as Decisions;
  if (decisions.schema !== "mm-editorial.wordpress-review-decisions.v1") throw new Error("Unknown decisions schema");

  const recoveredExtractedAtValues = new Set(
    v1.operations
      .filter((op) => op.source_key.startsWith("wordpress:post:") ||
                      op.source_key.startsWith("wordpress:page:"))
      .map((op) => op.extracted_at)
      .filter((value): value is string => typeof value === "string" && value.length > 0),
  );
  if (recoveredExtractedAtValues.size !== 1)
    throw new Error("Recovered v1 plan does not expose one unique source extraction timestamp");
  const recoveredExtractedAt = [...recoveredExtractedAtValues][0]!;

  const rows = <T,>(table: string) => snapshotRows<T>(input.destination, table);
  const heads = new Map(rows<HeadRow>("article_publication_head").map((r) => [r.content_id, r]));
  const drafts = new Map(rows<DraftRow>("article_drafts").map((r) => [r.content_id, r]));
  const revisions = new Map(rows<RevisionRow>("article_revisions").map((r) => [r.revision_id, r]));
  const primaryOwner = new Map(rows<UrlRow>("canonical_urls").filter((u) => u.is_primary === 1)
    .map((u) => [u.canonical_path, u.content_id]));

  const caseDrafts = new Map(rows<DraftRow>("case_drafts").map((r) => [r.content_id, r]));
  const caseHeads = new Map(rows<HeadRow>("case_publication_head").map((r) => [r.content_id, r]));
  const caseRevisions = new Map(rows<{ revision_id: string; content_id: string;
    content_fingerprint: string; created_at: string }>("case_revisions").map((r) => [r.revision_id, r]));
  const casePrimaryPaths = new Map(rows<UrlRow>("case_canonical_urls").filter((u) => u.is_primary === 1)
    .map((u) => [u.content_id, u.canonical_path]));

  /** Freezes the exact internal state a provenance-only reconcile may touch. */
  const freeze = (path: string, expectedOwner?: string) => {
    const contentId = primaryOwner.get(path);
    if (!contentId || (expectedOwner && contentId !== expectedOwner))
      throw new Error(`No unique current primary owner for ${path}`);
    const head = heads.get(contentId), draft = drafts.get(contentId);
    const revision = head ? revisions.get(head.revision_id) : undefined;
    if (!head || !draft || !revision || draft.trashed_at !== null)
      throw new Error(`Current article ${contentId} is not a live published revision`);
    const frozen = { content_id: contentId, head_revision_id: head.revision_id,
      draft_version: draft.version, metadata_fingerprint: revision.metadata_fingerprint,
      body_fingerprint: revision.body_fingerprint };
    return { target_id: contentId, target_path: path,
      expected_head_revision_id: frozen.head_revision_id, expected_draft_version: frozen.draft_version,
      expected_head_editorial_date: head.editorial_date ?? null,
      expected_destination_revision_fingerprint_sha256: sha256(canonicalJson(frozen)),
      reconcile_mode: "PROVENANCE_ONLY_NO_CMS_OVERWRITE" };
  };

  // KNOWN FOLLOW-UP (out of scope for the current resume-at-position-3
  // repair, which never regenerates a plan): destination-snapshot.ts's
  // DESTINATION_SNAPSHOT_QUERIES deliberately no longer includes Case
  // tables, so `caseDrafts`/`caseHeads`/`caseRevisions`/`casePrimaryPaths`
  // above will always be empty and this function will always throw once a
  // Portfolio decision is actually approved. A future plan-derivation pass
  // needs its own separate, live (non-drift-fingerprinted) read of Case
  // tables to freeze `expected_case_*` provenance metadata — the frozen
  // values are recorded for audit only; RECONCILE_CASE's apply-time guard
  // (apply-driver.ts's reconcileCaseTargetChange) never re-checks them.
  const freezeCase = (contentId: string) => {
    const draft = caseDrafts.get(contentId);
    const head = caseHeads.get(contentId);
    const revision = head ? caseRevisions.get(head.revision_id) : undefined;
    const targetPath = casePrimaryPaths.get(contentId);
    if (!draft || !head || !revision || !targetPath || draft.trashed_at !== null)
      throw new Error(`Current Case ${contentId} is not a live published revision`);
    const frozen = {
      content_id: contentId,
      head_revision_id: head.revision_id,
      draft_version: draft.version,
      content_fingerprint: revision.content_fingerprint,
      target_path: targetPath,
    };
    return {
      target_id: contentId,
      target_path: targetPath,
      expected_case_head_revision_id: head.revision_id,
      expected_case_draft_version: draft.version,
      expected_case_content_fingerprint: frozen.content_fingerprint,
      expected_case_revision_fingerprint_sha256: sha256(canonicalJson(frozen)),
      reconcile_mode: "PORTFOLIO_PROVENANCE_ONLY_NO_CASE_OVERWRITE",
    };
  };

  const portfolioSlug = (sourceUrl: string) => {
    const match = /^https:\/\/mmeditorial\.com\.br\/portfolio_page\/([a-z0-9]+(?:-[a-z0-9]+)*)\/$/.exec(sourceUrl);
    if (!match) throw new Error(`Invalid Portfolio source URL: ${sourceUrl}`);
    return match[1]!;
  };

  const portfolioDecisions = new Map(decisions.portfolio.map((d) => [d.source_url, d]));
  if (portfolioDecisions.size !== decisions.portfolio.length ||
      portfolioDecisions.size !== v1.operations.filter((o) => o.phase === "PORTFOLIO").length)
    throw new Error("Exactly one decision per Portfolio source is required");
  const operations: ArchiveOperation[] = v1.operations.map((op) => {
    if (op.operation_id !== operationId(op)) throw new Error(`Invalid v1 operation identity: ${op.source_key}`);
    if (op.operation === "RECONCILE_EXACT") {
      const frozen = freeze(String(op.target_path));
      return { ...op, ...frozen, match_basis: "EXACT_EXISTING_MATCH",
        ...(frozen.expected_head_editorial_date !== op.original_published_date
          ? { date_note: `WordPress date ${String(op.original_published_date)} differs from approved CMS editorial date ${String(frozen.expected_head_editorial_date)}; CMS date is kept` }
          : {}) };
    }
    if (op.operation === "REVIEW_LIKELY") {
      const d = decisions.likely_release;
      if (d.source_key !== op.source_key) throw new Error(`No decision for likely match ${op.source_key}`);
      const frozen = freeze(d.candidate_path, d.candidate_content_id);
      const review = { review_recommendation: d.recommendation, review_evidence: d.evidence,
        review_candidate_path: d.candidate_path };
      if (!d.approved)
        return { ...op, ...review, review_candidate_target_id: frozen.target_id,
          review_candidate_head_revision_id: frozen.expected_head_revision_id,
          review_status: "RECOMMENDED_PENDING_OPERATOR_APPROVAL" };
      if (d.recommendation !== "SAME_CONTENT") throw new Error("Approved DISTINCT_CONTENT needs its own CREATE path");
      const reconciled = { ...op, ...review, ...frozen, operation: "RECONCILE_EXACT",
        match_basis: "OPERATOR_APPROVED_LIKELY", review_status: "APPROVED" };
      return { ...reconciled, operation_id: operationId(reconciled) };
    }
    if (op.operation === "REVIEW_AMBIGUOUS") {
      const d = portfolioDecisions.get(String(op.source_url));
      if (!d) throw new Error(`No Portfolio decision for ${String(op.source_url)}`);
      const review = {
        proposed_disposition: d.proposed_disposition,
        proposed_target_id: d.proposed_target_id,
        ...(d.candidate_disposition ? { candidate_disposition: d.candidate_disposition } : {}),
        ...(d.proposed_title ? { proposed_title: d.proposed_title } : {}),
        review_confidence: d.confidence,
        review_evidence: d.evidence,
      };
      if (!d.approved)
        return { ...op, ...review, review_status: "PROPOSED_PENDING_OPERATOR_APPROVAL" };

      const sourceUrl = String(op.source_url);
      const slug = portfolioSlug(sourceUrl);

      if (d.proposed_disposition === "RECONCILE_EXISTING_CASE") {
        if (!d.proposed_target_id) throw new Error(`Approved Portfolio reconcile lacks Case target: ${sourceUrl}`);
        const frozen = freezeCase(d.proposed_target_id);
        const reconciled = { ...op, ...review, ...frozen, entity: "case",
          operation: "RECONCILE_CASE", portfolio_slug: slug,
          extracted_at: recoveredExtractedAt, review_status: "APPROVED" };
        return { ...reconciled, operation_id: operationId(reconciled) };
      }

      if (d.proposed_disposition === "CREATE_NEW_CASE") {
        if (d.proposed_target_id !== null)
          throw new Error(`CREATE_NEW_CASE must not name an existing target: ${sourceUrl}`);
        if (!d.proposed_title?.trim())
          throw new Error(`CREATE_NEW_CASE lacks reviewed source title: ${sourceUrl}`);
        const created = { ...op, ...review, entity: "case", operation: "CREATE_CASE",
          target_id: `wp-portfolio-case:${slug}`, target_path: `/cases/${slug}`,
          case_slug: slug, title: d.proposed_title.trim(),
          extracted_at: recoveredExtractedAt, review_status: "APPROVED" };
        return { ...created, operation_id: operationId(created) };
      }

      if (d.proposed_disposition === "HISTORICAL_PAGE_IMPORT") {
        if (d.proposed_target_id !== null)
          throw new Error(`HISTORICAL_PAGE_IMPORT must not name an existing target: ${sourceUrl}`);
        if (!d.proposed_title?.trim())
          throw new Error(`HISTORICAL_PAGE_IMPORT lacks reviewed source title: ${sourceUrl}`);
        const historical = { ...op, ...review, entity: "historical-page",
          operation: "HISTORICAL_PAGE_IMPORT",
          target_id: `wp-portfolio:${slug}`,
          target_path: `/arquivo/wordpress/portfolio/${slug}`,
          portfolio_slug: slug, title: d.proposed_title.trim(),
          extracted_at: recoveredExtractedAt, review_status: "APPROVED" };
        return { ...historical, operation_id: operationId(historical) };
      }

      throw new Error(`Unsupported approved Portfolio disposition ${d.proposed_disposition}: ${sourceUrl}`);
    }
    return op;
  });
  const before = v1.operations.map((o) => o.source_key).sort();
  const after = operations.map((o) => o.source_key).sort();
  if (canonicalJson(before) !== canonicalJson(after) || new Set(after).size !== after.length)
    throw new Error("Source accounting changed between v1 and v2");

  const plan = {
    schema: PLAN_SCHEMA,
    status: "CANDIDATE_NOT_APPROVED_FOR_APPLY",
    supersedes_plan_sha256: input.recoveredPlanSha256,
    source_snapshot_manifest_sha256: v1.source_snapshot_manifest_sha256,
    new_source_fingerprint_sha256: v1.new_source_fingerprint_sha256,
    destination_snapshot_sha256: input.destination.sha256,
    destination_snapshot_scope: "pre-existing CMS content; excludes wp-post:* rows and wordpress_archive_* tables",
    review_decisions_sha256: sha256(input.decisionsBytes),
    target_identity: input.targetIdentity,
    repository_head: input.repositoryHead,
    import_and_publish_separate: true,
    requires_explicit_plan_sha_approval: true,
    operations,
  };
  const bytes = new TextEncoder().encode(canonicalJson(plan, 2) + "\n");
  return { bytes, sha256: sha256(bytes), plan: plan as ArchivePlan };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [recoveredPlan, recoveredSha, destination, decisions, identity, head, out] = process.argv.slice(2);
  if (!recoveredPlan || !recoveredSha || !destination || !decisions || !identity || !head || !out)
    throw new Error("usage: derive-plan.ts <v1-plan> <v1-sha256> <destination-snapshot.json> <decisions.json> <target-identity> <repo-head> <out.json>");
  const result = derivePlan({ recoveredPlanBytes: readFileSync(recoveredPlan), recoveredPlanSha256: recoveredSha,
    destination: JSON.parse(readFileSync(destination, "utf8")) as DestinationSnapshot,
    decisionsBytes: readFileSync(decisions), targetIdentity: identity, repositoryHead: head });
  const { writeFileSync } = await import("node:fs");
  writeFileSync(out, result.bytes);
  writeFileSync(`${out}.sha256`, `${result.sha256}  ${out.split("/").at(-1)}\n`);
  const counts: Record<string, number> = {};
  for (const op of result.plan.operations) counts[op.operation] = (counts[op.operation] ?? 0) + 1;
  process.stdout.write(canonicalJson({ planSha256: result.sha256, operations: result.plan.operations.length, counts }, 1) + "\n");
}
