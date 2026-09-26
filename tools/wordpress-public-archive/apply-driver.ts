/** Production apply driver for the WordPress public archive — the core.
 *
 * All I/O is injected (apply-cli.ts wires the guarded Wrangler transports;
 * tests wire local Miniflare D1/R2). Dry-run and apply share ONE inspection
 * (`inspectArchiveApply`): the same preconditions and the same bounded
 * selection, so a dry-run lists exactly the operations an apply would run.
 *
 * Write model: strictly one plan operation per `applyOne` call (the importer's
 * own atomic, gate/checkpoint/ledger-guarded unit), sequential, bounded by an
 * operator-supplied --max-operations. First unexpected failure STOPS the run;
 * completed operations stay (no rollback), and rerunning the same command
 * resumes at the next valid plan position. Nothing here publishes. */
import type { D1Database, D1PreparedStatement } from "../../src/server/editorial/db/d1-types.ts";
import type { R2Bucket } from "../../src/server/editorial/db/r2-types.ts";
import { compileD1Sql } from "../release-import/wrangler-d1-readonly.ts";
import { applyOne } from "./apply-one.ts";
import { EXECUTABLE_OPERATIONS, executableIndex, readApprovedPlan, sha256,
  type ArchiveOperation, type ArchivePlan } from "./core.ts";
import { readDestinationSnapshot } from "./destination-snapshot.ts";
import { reconcilePostflight } from "./postflight.ts";
import { ARCHIVE_MIGRATION } from "./preflight.ts";
import { PAYLOAD_OPERATIONS } from "./source-payloads.ts";
import { fileSha256, indexTarMembers, readTarMember, type MemberLocation } from "./verify-media-archives.ts";

/** Dependency order derived from the plan/schema: document→term links need
 * their taxonomy rows (FK); documents reference media by key; historical
 * Pages last. Exact-match reconciles live inside DOCUMENT in plan order —
 * their plan positions (and so the checkpoint) are pinned to that order.
 * PORTFOLIO (held), PROVENANCE (NO_OP) and ACCESS (source gap) have no
 * executable operations and never enter the queue. */
export const PHASE_ORDER = ["MEDIA", "TAXONOMY", "DOCUMENT", "HISTORICAL"] as const;
export const MAX_OPERATIONS_PER_RUN = 500;
export const D1_MAX_STATEMENT_BYTES = 100_000;
export const MAX_COMMAND_BYTES = 900_000;

export type Check = { code: string; ok: boolean; detail: string };
export type SourcePayloadLookup = (sourceKey: string) => { payload: unknown; fingerprint: string } | undefined;

export type DriverInputs = {
  planBytes: Uint8Array;
  /** Must be the FULL SHA-256 of planBytes, given explicitly by the operator. */
  confirmPlanSha256: string;
  /** Read-only verification of account, D1 UUID, R2 bucket and Worker. */
  verifyTargetIdentity: () => Promise<string>;
  /** Every statement through this handle must be a guarded SELECT. */
  readDb: D1Database;
  sourceManifestSha256: string;
  newSourceFingerprintSha256: string;
  sourcePayload: SourcePayloadLookup;
  /** Returns verified bytes or throws (hash/size/part mismatch). */
  assetBytes?: (op: ArchiveOperation) => Uint8Array;
  /** Repository migration filenames, in order (must include 0012). */
  expectedMigrations: readonly string[];
  maxOperations: number;
};

type LedgerRow = { operation_id: string; source_key: string; plan_sha256: string;
  source_fingerprint_sha256: string; result_fingerprint_sha256: string; target_identity: string;
  phase: string; plan_position: number; result: string; target_id: string | null; revision_id: string | null };
type CheckpointRow = { phase: string; next_index: number; version: number };
type GateRow = { target_identity: string; source_snapshot_sha256: string; approved_plan_sha256: string; state: string };

/** Executable operations in dependency order; refuses plans whose own order
 * disagrees (an executable op in an unknown phase, or phases interleaved). */
export function executionQueue(plan: ArchivePlan): ArchiveOperation[] {
  const executable = plan.operations.filter((op) => EXECUTABLE_OPERATIONS.has(op.operation));
  let last = -1;
  for (const op of executable) {
    const rank = PHASE_ORDER.indexOf(op.phase as (typeof PHASE_ORDER)[number]);
    if (rank < 0) throw new Error(`Executable operation in unordered phase ${String(op.phase)}: ${op.source_key}`);
    if (rank < last) throw new Error(`Plan phase order is not monotonic at ${op.source_key}`);
    last = rank;
  }
  return executable;
}

export function validateMaxOperations(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_OPERATIONS_PER_RUN)
    throw new Error(`--max-operations must be an integer between 1 and ${MAX_OPERATIONS_PER_RUN}`);
  return value;
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export async function inspectArchiveApply(input: DriverInputs) {
  const checks: Check[] = [];
  const check = (code: string, ok: boolean, detail: string) => checks.push({ code, ok, detail });
  const maxOperations = validateMaxOperations(input.maxOperations);
  const actualSha = sha256(input.planBytes);
  const tokenOk = /^[a-f0-9]{64}$/.test(input.confirmPlanSha256) && input.confirmPlanSha256 === actualSha;
  check("CONFIRM_PLAN_TOKEN", tokenOk, tokenOk ? actualSha
    : "--confirm-plan must be the full 64-hex SHA-256 of the plan file bytes");
  const refused = (plan: ArchivePlan | null = null) => ({ ok: false, checks, plan, planSha256: actualSha,
    identity: null as string | null, destinationSha256: null as string | null, queue: [] as ArchiveOperation[],
    completed: new Set<string>(), remaining: [] as ArchiveOperation[], selection: [] as ArchiveOperation[],
    checkpoints: new Map<string, CheckpointRow>(), ledger: [] as LedgerRow[], gate: null as GateRow | null });
  if (!tokenOk) return refused();
  let plan: ArchivePlan;
  try { plan = readApprovedPlan(input.planBytes, input.confirmPlanSha256); check("PLAN_SCHEMA_V2", true, plan.schema); }
  catch (error) { check("PLAN_SCHEMA_V2", false, String(error)); return refused(); }
  let queue: ArchiveOperation[] = [];
  try { queue = executionQueue(plan); check("PLAN_ORDER", true, `${queue.length} executable operations`); }
  catch (error) { check("PLAN_ORDER", false, String(error)); return refused(plan); }

  const identity = await input.verifyTargetIdentity().catch((error: unknown) => `UNVERIFIED: ${String(error)}`);
  check("TARGET_IDENTITY", identity === plan.target_identity,
    identity === plan.target_identity ? identity : `verified "${identity}" differs from plan "${plan.target_identity}"`);
  check("SOURCE_MANIFEST", input.sourceManifestSha256 === plan.source_snapshot_manifest_sha256, input.sourceManifestSha256);
  check("SOURCE_FINGERPRINT", input.newSourceFingerprintSha256 === plan.new_source_fingerprint_sha256, input.newSourceFingerprintSha256);

  const applied = (await input.readDb.prepare("SELECT name FROM d1_migrations ORDER BY id")
    .all<{ name: string }>()).results.map((r) => r.name);
  const migrationOk = input.expectedMigrations.includes(ARCHIVE_MIGRATION) && same(applied, input.expectedMigrations);
  check("MIGRATION_0012", migrationOk, migrationOk ? `${applied.length} migrations incl. ${ARCHIVE_MIGRATION}`
    : `destination has [${applied.join(",")}]; apply requires exactly the repository chain including ${ARCHIVE_MIGRATION}`);

  let ledger: LedgerRow[] = [];
  const checkpoints = new Map<string, CheckpointRow>();
  let gate: GateRow | null = null;
  if (migrationOk) {
    gate = await input.readDb.prepare(`SELECT target_identity, source_snapshot_sha256, approved_plan_sha256, state
      FROM wordpress_archive_gate WHERE singleton = 1`).first<GateRow>();
    ledger = (await input.readDb.prepare(`SELECT operation_id, source_key, plan_sha256, source_fingerprint_sha256,
      result_fingerprint_sha256, target_identity, phase, plan_position, result, target_id, revision_id
      FROM wordpress_archive_ledger ORDER BY sequence`).all<LedgerRow>()).results;
    for (const row of (await input.readDb.prepare(`SELECT phase, next_index, version FROM wordpress_archive_checkpoint
      WHERE plan_sha256 = ?`).bind(actualSha).all<CheckpointRow>()).results) checkpoints.set(row.phase, row);
  }
  const gateOk = !!gate && gate.state === "enabled" && gate.target_identity === identity &&
    gate.approved_plan_sha256 === actualSha && gate.source_snapshot_sha256 === plan.source_snapshot_manifest_sha256;
  check("IMPORT_GATE", gateOk, gate ? `state=${gate.state} plan=${gate.approved_plan_sha256}` : "no gate installed");

  // Importer-owned rows are outside the fingerprint scope, so this baseline
  // stays valid throughout the import yet catches any edit to existing content.
  const destination = await readDestinationSnapshot(input.readDb);
  check("DESTINATION_BASELINE", destination.sha256 === plan.destination_snapshot_sha256,
    destination.sha256 === plan.destination_snapshot_sha256 ? destination.sha256
      : `live ${destination.sha256} differs from plan baseline ${plan.destination_snapshot_sha256}`);

  // Ledger ↔ plan ↔ checkpoint: completed work must be exactly a prefix of
  // each phase, every row pinned to this plan, target and position.
  const completed = new Set(ledger.map((r) => r.operation_id));
  const problems = reconcilePostflight(plan, actualSha, ledger).errors;
  for (const row of ledger) {
    const op = plan.operations.find((o) => o.operation_id === row.operation_id);
    if (op && row.plan_position !== executableIndex(plan, op)) problems.push(`POSITION_DRIFT:${row.source_key}`);
    if (row.target_identity !== identity) problems.push(`TARGET_DRIFT:${row.source_key}`);
  }
  for (const phase of PHASE_ORDER) {
    const ops = queue.filter((op) => op.phase === phase);
    if (!ops.length) continue;
    const done = ops.filter((op) => completed.has(op.operation_id)).length;
    if (ops.slice(0, done).some((op) => !completed.has(op.operation_id))) problems.push(`NON_PREFIX_COMPLETION:${phase}`);
    const cp = checkpoints.get(phase);
    if (migrationOk && gateOk && (!cp || cp.next_index !== done || cp.version !== done + 1))
      problems.push(`CHECKPOINT_MISMATCH:${phase}:${cp ? `${cp.next_index}/${cp.version}` : "missing"}≠${done}`);
  }
  const phaseComplete = PHASE_ORDER.map((p) => queue.filter((o) => o.phase === p).every((o) => completed.has(o.operation_id)));
  const firstOpen = phaseComplete.findIndex((x) => !x);
  if (firstOpen >= 0 && queue.some((o) => completed.has(o.operation_id) &&
      PHASE_ORDER.indexOf(o.phase as (typeof PHASE_ORDER)[number]) > firstOpen))
    problems.push("PHASE_STARTED_BEFORE_PREREQUISITE");
  check("LEDGER_CHECKPOINT_CONSISTENT", problems.length === 0, problems.length ? problems.slice(0, 20).join(", ")
    : `${ledger.length} completed operations verified against plan positions`);

  const remaining = queue.filter((op) => !completed.has(op.operation_id));
  const selection = remaining.slice(0, maxOperations);
  // The exact inputs each selected operation will consume, verified now.
  const inputProblems: string[] = [];
  for (const op of selection) {
    if (PAYLOAD_OPERATIONS.has(op.operation)) {
      const found = input.sourcePayload(op.source_key);
      if (!found || found.fingerprint !== op.source_fingerprint_sha256) inputProblems.push(`SOURCE_PAYLOAD:${op.source_key}`);
    }
    if ((op.operation === "MEDIA_UPLOAD" || op.operation === "ASSET_ARCHIVE")) {
      if (!input.assetBytes) inputProblems.push(`MEDIA_SOURCE_UNAVAILABLE:${op.source_key}`);
      else try { input.assetBytes(op); } catch (error) { inputProblems.push(`${String((error as Error).message)}:${op.source_key}`); }
    }
  }
  check("SELECTION_INPUTS_VERIFIED", inputProblems.length === 0,
    inputProblems.length ? inputProblems.slice(0, 20).join(", ") : `${selection.length} selected operations have verified inputs`);
  return { ok: checks.every((c) => c.ok), checks, plan, planSha256: actualSha, identity,
    destinationSha256: destination.sha256, queue, completed, remaining, selection, checkpoints, ledger, gate };
}

export type Inspection = Awaited<ReturnType<typeof inspectArchiveApply>>;

const describe = (op: ArchiveOperation, plan: ArchivePlan) => ({ operationId: op.operation_id,
  sourceKey: op.source_key, operation: op.operation, phase: String(op.phase), planPosition: executableIndex(plan, op) });

/** ZERO-WRITE: the inspection itself, reported. Only readDb is touched. */
export async function dryRunArchiveApply(input: DriverInputs) {
  const state = await inspectArchiveApply(input);
  return { mode: "dry-run" as const, wouldExecute: state.ok, checks: state.checks,
    planSha256: state.planSha256, destinationSha256: state.destinationSha256,
    completedOperations: state.completed.size, remainingExecutable: state.remaining.length,
    selected: state.plan ? state.selection.map((op) => describe(op, state.plan!)) : [] };
}

/** Enforces D1's per-statement limit (and a whole-command bound for the
 * Wrangler argv) BEFORE anything is sent. Values are measured exactly as the
 * Wrangler transport will inline them. */
export function withStatementLimits(db: D1Database, maxCommandBytes = MAX_COMMAND_BYTES): D1Database {
  const measure = (statement: D1PreparedStatement) => {
    const s = statement as D1PreparedStatement & { sql?: unknown; values?: unknown[] };
    if (typeof s.sql !== "string") throw new Error("Statement size cannot be measured; refusing to send");
    return Buffer.byteLength(compileD1Sql(s.sql, s.values ?? []), "utf8");
  };
  return {
    prepare: (sql) => db.prepare(sql),
    exec: (sql) => db.exec(sql),
    batch: async <T>(statements: D1PreparedStatement[]) => {
      let total = 0;
      for (const statement of statements) {
        const bytes = measure(statement);
        if (bytes > D1_MAX_STATEMENT_BYTES) throw new Error(`STATEMENT_TOO_LARGE: ${bytes} bytes > ${D1_MAX_STATEMENT_BYTES}`);
        total += bytes;
      }
      if (total > maxCommandBytes) throw new Error(`COMMAND_TOO_LARGE: ${total} bytes > ${maxCommandBytes}`);
      return db.batch<T>(statements);
    },
  };
}

/** Media bytes straight from the recovered tar parts (never copied into the
 * repository): whole-part SHA-256 verified against the export manifest on
 * first use, then the member's own SHA-256/size against the plan operation. */
export function createArchiveMediaSource(tarDir: string, manifest: { parts: { filename: string; sha256: string }[] }) {
  const locations = new Map<string, MemberLocation>();
  const partSha = new Map(manifest.parts.map((p) => [p.filename, p.sha256]));
  for (const part of manifest.parts) {
    const index = indexTarMembers(`${tarDir}/${part.filename}`);
    if (!index.complete) throw new Error(`MEDIA_PART_TRUNCATED: ${part.filename}`);
    for (const [name, location] of Object.entries(index.members)) locations.set(name, location);
  }
  const verifiedParts = new Set<string>();
  return (op: ArchiveOperation): Uint8Array => {
    const location = typeof op.path === "string" ? locations.get(op.path) : undefined;
    if (!location) throw new Error("MEDIA_MEMBER_MISSING");
    if (!verifiedParts.has(location.part)) {
      if (fileSha256(location.file) !== partSha.get(location.part)) throw new Error(`MEDIA_PART_SHA_MISMATCH: ${location.part}`);
      verifiedParts.add(location.part);
    }
    const bytes = readTarMember(location);
    if (sha256(bytes) !== op.sha256 || bytes.length !== op.byte_size) throw new Error("MEDIA_HASH_MISMATCH");
    return bytes;
  };
}

/** One guarded SELECT per operation proving its expected end state. */
export async function verifyOperationResult(db: D1Database, planSha: string, identity: string,
  op: ArchiveOperation, position: number, payload: unknown): Promise<string[]> {
  const result = op.operation === "RECONCILE_EXACT" ? "reconciled" : "staged";
  const links = payload as { categories?: unknown[]; tags?: unknown[] } | undefined;
  const terms = (links?.categories?.length ?? 0) + (links?.tags?.length ?? 0);
  const expectations: [string, string, unknown[], number][] = [
    ["ledger", `SELECT COUNT(*) FROM wordpress_archive_ledger WHERE operation_id = ? AND plan_sha256 = ?
      AND target_identity = ? AND plan_position = ? AND result = ?`, [op.operation_id, planSha, identity, position, result], 1],
  ];
  const add = (label: string, sql: string, values: unknown[], expected: number) => expectations.push([label, sql, values, expected]);
  if (op.operation === "MEDIA_UPLOAD" || op.operation === "ASSET_ARCHIVE")
    add("asset", `SELECT COUNT(*) FROM wordpress_archive_assets WHERE asset_key = ? AND sha256 = ? AND byte_size = ?`,
      [op.source_key, op.sha256, op.byte_size], 1);
  else if (op.operation === "CREATE" && op.entity === "taxonomy")
    add("term", `SELECT COUNT(*) FROM wordpress_archive_terms WHERE taxonomy = ? AND source_fingerprint_sha256 = ?
      AND wordpress_term_id = ?`, [op.taxonomy, op.source_fingerprint_sha256, (payload as { id: number }).id], 1);
  else if (op.operation === "CREATE") {
    const id = String(op.target_id);
    add("article", "SELECT COUNT(*) FROM articles WHERE content_id = ? AND kind = 'release'", [id], 1);
    add("draft", "SELECT COUNT(*) FROM article_drafts WHERE content_id = ? AND version = 1 AND trashed_at IS NULL", [id], 1);
    add("revision", "SELECT COUNT(*) FROM article_revisions WHERE revision_id = ? AND content_id = ?", [op.revision_id, id], 1);
    add("url", "SELECT COUNT(*) FROM canonical_urls WHERE canonical_path = ? AND content_id = ? AND is_primary = 1", [op.target_path, id], 1);
    add("document", "SELECT COUNT(*) FROM wordpress_archive_documents WHERE source_key = ? AND target_kind = 'article' AND target_id = ?", [op.source_key, id], 1);
    add("legacy-url", "SELECT COUNT(*) FROM wordpress_archive_url_sources WHERE source_key = ? AND target_id = ?", [op.source_key, id], 1);
    add("terms", "SELECT COUNT(*) FROM wordpress_archive_document_terms WHERE source_key = ?", [op.source_key], terms);
    add("unpublished", "SELECT COUNT(*) FROM article_publication_head WHERE content_id = ?", [id], 0);
    add("no-publish-event", "SELECT COUNT(*) FROM publication_events WHERE content_id = ?", [id], 0);
  } else if (op.operation === "RECONCILE_EXACT") {
    const id = String(op.target_id);
    add("document", "SELECT COUNT(*) FROM wordpress_archive_documents WHERE source_key = ? AND target_kind = 'article' AND target_id = ?", [op.source_key, id], 1);
    add("legacy-url", "SELECT COUNT(*) FROM wordpress_archive_url_sources WHERE source_key = ? AND target_id = ?", [op.source_key, id], 1);
    add("terms", "SELECT COUNT(*) FROM wordpress_archive_document_terms WHERE source_key = ?", [op.source_key], terms);
    add("cms-untouched", `SELECT COUNT(*) FROM article_publication_head h JOIN article_drafts d ON d.content_id = h.content_id
      WHERE h.content_id = ? AND h.revision_id = ? AND d.version = ?`, [id, op.expected_head_revision_id, op.expected_draft_version], 1);
  } else if (op.operation === "HISTORICAL_PAGE_IMPORT") {
    add("document", "SELECT COUNT(*) FROM wordpress_archive_documents WHERE source_key = ? AND target_kind = 'historical-page'", [op.source_key], 1);
    add("page", "SELECT COUNT(*) FROM wordpress_historical_pages WHERE source_key = ? AND proposed_archive_path = ? AND publication_state = 'staged'", [op.source_key, op.target_path], 1);
    add("legacy-url", "SELECT COUNT(*) FROM wordpress_archive_url_sources WHERE source_key = ?", [op.source_key], 1);
  }
  const sql = "SELECT " + expectations.map(([label, q]) => `(${q.replace(/\s+/g, " ")}) AS "${label}"`).join(", ");
  const row = await db.prepare(sql).bind(...expectations.flatMap(([, , values]) => values)).first<Record<string, number>>();
  return expectations.filter(([label, , , expected]) => row?.[label] !== expected)
    .map(([label, , , expected]) => `${label}: expected ${expected}, found ${String(row?.[label])}`);
}

/** Aggregate postflight: ledger completeness (existing postflight logic),
 * zero publication side effects, and — once nothing executable remains —
 * row totals across every archive table equal the plan's expectations. */
export async function summarizeArchive(db: D1Database, plan: ArchivePlan, planSha: string, sourcePayload: SourcePayloadLookup) {
  const ledger = (await db.prepare(`SELECT operation_id, source_key, plan_sha256, source_fingerprint_sha256,
    result_fingerprint_sha256, target_identity, phase, plan_position, result, target_id, revision_id
    FROM wordpress_archive_ledger`).all<LedgerRow>()).results;
  const post = reconcilePostflight(plan, planSha, ledger);
  const executable = post.entries.filter((e) => EXECUTABLE_OPERATIONS.has(e.operation));
  const done = executable.filter((e) => e.result === (e.operation === "RECONCILE_EXACT" ? "reconciled" : "staged")).length;
  const side = await db.prepare(`SELECT (SELECT COUNT(*) FROM article_publication_head WHERE content_id LIKE 'wp-post:%') AS heads,
    (SELECT COUNT(*) FROM publication_events WHERE content_id LIKE 'wp-post:%') AS events,
    (SELECT COUNT(*) FROM wordpress_historical_pages WHERE publication_state <> 'staged') AS pages`)
    .first<{ heads: number; events: number; pages: number }>();
  const publicationSideEffects = (side?.heads ?? 0) + (side?.events ?? 0) + (side?.pages ?? 0);
  let finalCounts: { ok: boolean; mismatches: string[] } | null = null;
  if (done === executable.length) {
    const ops = plan.operations.filter((o) => EXECUTABLE_OPERATIONS.has(o.operation));
    const count = (pred: (o: ArchiveOperation) => boolean) => ops.filter(pred).length;
    const creates = count((o) => o.operation === "CREATE" && o.entity !== "taxonomy");
    const docs = ops.filter((o) => (o.operation === "CREATE" && o.entity !== "taxonomy") || o.operation === "RECONCILE_EXACT");
    const termLinks = docs.reduce((n, o) => { const p = sourcePayload(o.source_key)?.payload as { categories?: unknown[]; tags?: unknown[] } | undefined;
      return n + (p?.categories?.length ?? 0) + (p?.tags?.length ?? 0); }, 0);
    const expected: Record<string, number> = {
      assets: count((o) => o.operation === "MEDIA_UPLOAD" || o.operation === "ASSET_ARCHIVE"),
      terms: count((o) => o.operation === "CREATE" && o.entity === "taxonomy"),
      documents: docs.length + count((o) => o.operation === "HISTORICAL_PAGE_IMPORT"),
      pages: count((o) => o.operation === "HISTORICAL_PAGE_IMPORT"),
      legacy_urls: docs.length + count((o) => o.operation === "HISTORICAL_PAGE_IMPORT"),
      term_links: termLinks, articles: creates, drafts: creates, revisions: creates, urls: creates,
    };
    const actual = await db.prepare(`SELECT (SELECT COUNT(*) FROM wordpress_archive_assets) AS assets,
      (SELECT COUNT(*) FROM wordpress_archive_terms) AS terms, (SELECT COUNT(*) FROM wordpress_archive_documents) AS documents,
      (SELECT COUNT(*) FROM wordpress_historical_pages) AS pages, (SELECT COUNT(*) FROM wordpress_archive_url_sources) AS legacy_urls,
      (SELECT COUNT(*) FROM wordpress_archive_document_terms) AS term_links,
      (SELECT COUNT(*) FROM articles WHERE content_id LIKE 'wp-post:%') AS articles,
      (SELECT COUNT(*) FROM article_drafts WHERE content_id LIKE 'wp-post:%') AS drafts,
      (SELECT COUNT(*) FROM article_revisions WHERE content_id LIKE 'wp-post:%') AS revisions,
      (SELECT COUNT(*) FROM canonical_urls WHERE content_id LIKE 'wp-post:%') AS urls`).first<Record<string, number>>();
    const mismatches = Object.entries(expected).filter(([k, v]) => actual?.[k] !== v)
      .map(([k, v]) => `${k}: expected ${v}, found ${String(actual?.[k])}`);
    finalCounts = { ok: mismatches.length === 0, mismatches };
  }
  return { executableTotal: executable.length, executableCompleted: done, remainingExecutable: executable.length - done,
    heldForReview: post.heldForReview, preservedSourceGaps: post.preservedSourceGaps,
    noOp: post.entries.filter((e) => e.operation === "NO_OP").length, ledgerErrors: post.errors,
    publicationSideEffects, finalCounts,
    fullyComplete: done === executable.length && post.errors.length === 0 && publicationSideEffects === 0 && !!finalCounts?.ok };
}

export type ApplyInputs = DriverInputs & {
  writeDb: D1Database;
  r2: R2Bucket;
  assetBytes: (op: ArchiveOperation) => Uint8Array;
  now: () => string;
  resumeCommand: string;
  /** Re-verify the destination baseline every N operations within one run. */
  destinationRecheckEvery?: number;
  /** Test seam only: runs right before each operation. */
  onBeforeOperation?: (op: ArchiveOperation) => Promise<void>;
};

async function reconcileTargetChange(db: D1Database, op: ArchiveOperation): Promise<string | null> {
  const row = await db.prepare(`SELECT h.revision_id AS revision_id, d.version AS version, d.trashed_at AS trashed_at,
      (SELECT content_id FROM canonical_urls WHERE canonical_path = ? AND is_primary = 1) AS owner
    FROM article_publication_head h JOIN article_drafts d ON d.content_id = h.content_id WHERE h.content_id = ?`)
    .bind(op.target_path, op.target_id).first<{ revision_id: string; version: number; trashed_at: string | null; owner: string | null }>();
  if (!row) return `${String(op.target_id)} is no longer published`;
  const changes = [
    row.revision_id !== op.expected_head_revision_id && `head revision ${row.revision_id}≠${String(op.expected_head_revision_id)}`,
    row.version !== op.expected_draft_version && `draft version ${row.version}≠${String(op.expected_draft_version)}`,
    row.trashed_at !== null && "trashed",
    row.owner !== op.target_id && `path owner ${String(row.owner)}`,
  ].filter(Boolean);
  return changes.length ? changes.join(", ") : null;
}

/** Bounded apply. Refuses (no writes) unless every check passes. */
export async function runArchiveApply(input: ApplyInputs) {
  const state = await inspectArchiveApply(input);
  if (!state.ok || !state.plan || !state.identity || !state.destinationSha256)
    return { mode: "apply" as const, status: "refused" as const, checks: state.checks, completedThisRun: [] as string[] };
  const { plan, planSha256, identity } = state;
  // A crash between a committed unit and its verification leaves the last
  // completed operation of a phase unverified: prove it before continuing.
  for (const phase of PHASE_ORDER) {
    const done = state.queue.filter((o) => o.phase === phase && state.completed.has(o.operation_id));
    const last = done.at(-1);
    if (!last) continue;
    const problems = await verifyOperationResult(input.readDb, planSha256, identity, last,
      executableIndex(plan, last), input.sourcePayload(last.source_key)?.payload);
    if (problems.length)
      return { mode: "apply" as const, status: "refused" as const, completedThisRun: [] as string[],
        checks: [...state.checks, { code: "LAST_COMPLETED_VERIFIED", ok: false, detail: `${last.source_key}: ${problems.join("; ")}` }] };
  }
  const completedThisRun: string[] = [];
  const skippedAlreadyComplete: string[] = [];
  let lastSuccessful: ArchiveOperation | null = null;
  const recheck = input.destinationRecheckEvery ?? 50;
  for (const [i, op] of state.selection.entries()) {
    const position = executableIndex(plan, op);
    try {
      await input.onBeforeOperation?.(op);
      if (i > 0 && i % recheck === 0) {
        const live = (await readDestinationSnapshot(input.readDb)).sha256;
        if (live !== plan.destination_snapshot_sha256) throw new Error(`DESTINATION_DRIFT: ${live}`);
      }
      if (op.operation === "RECONCILE_EXACT") {
        const change = await reconcileTargetChange(input.readDb, op);
        if (change) throw new Error(`EXISTING_CONTENT_CHANGED: ${change}; not touched`);
      }
      const source = PAYLOAD_OPERATIONS.has(op.operation) ? input.sourcePayload(op.source_key) : undefined;
      if (PAYLOAD_OPERATIONS.has(op.operation) && source?.fingerprint !== op.source_fingerprint_sha256)
        throw new Error("SOURCE_PAYLOAD_MISMATCH");
      const bytes = op.operation === "MEDIA_UPLOAD" || op.operation === "ASSET_ARCHIVE" ? input.assetBytes(op) : undefined;
      const outcome = await applyOne({ db: input.writeDb, r2: input.r2, plan, rawPlan: input.planBytes,
        approvedPlanSha256: planSha256, sourceSnapshotSha256: plan.source_snapshot_manifest_sha256,
        currentDestinationSnapshotSha256: state.destinationSha256, targetIdentity: identity, operation: op,
        ...(source ? { sourcePayload: source.payload as Record<string, unknown> } : {}),
        ...(bytes ? { assetBytes: bytes } : {}),
        expectedCheckpointIndex: position, expectedCheckpointVersion: position + 1, now: input.now() });
      const problems = await verifyOperationResult(input.readDb, planSha256, identity, op, position, source?.payload);
      if (problems.length) throw new Error(`POSTCONDITION_FAILED: ${problems.join("; ")}`);
      (outcome.status === "already-applied" ? skippedAlreadyComplete : completedThisRun).push(op.operation_id);
      lastSuccessful = op;
    } catch (error) {
      const checkpoint = (await input.readDb.prepare(`SELECT phase, next_index, version FROM wordpress_archive_checkpoint
        WHERE plan_sha256 = ? ORDER BY phase`).bind(planSha256).all<CheckpointRow>()).results;
      return { mode: "apply" as const, status: "stopped" as const, checks: state.checks, completedThisRun, skippedAlreadyComplete,
        lastSuccessful: lastSuccessful ? describe(lastSuccessful, plan) : null,
        failure: { ...describe(op, plan), error: error instanceof Error ? error.message : String(error) },
        checkpoint, resumeCommand: input.resumeCommand,
        summary: await summarizeArchive(input.readDb, plan, planSha256, input.sourcePayload) };
    }
  }
  return { mode: "apply" as const, status: "ok" as const, checks: state.checks, completedThisRun, skippedAlreadyComplete,
    lastSuccessful: lastSuccessful ? describe(lastSuccessful, plan) : null, resumeCommand: input.resumeCommand,
    summary: await summarizeArchive(input.readDb, plan, planSha256, input.sourcePayload) };
}

/** Installs the plan gate and zeroed phase checkpoints. Separate, explicit
 * operator step; refuses unless everything except the gate itself checks out
 * and nothing has been imported yet. */
export async function installArchiveGate(input: DriverInputs & { writeDb: D1Database; now: () => string }) {
  const state = await inspectArchiveApply({ ...input, maxOperations: 1 });
  const required = state.checks.filter((c) => !["IMPORT_GATE", "LEDGER_CHECKPOINT_CONSISTENT", "SELECTION_INPUTS_VERIFIED"].includes(c.code));
  const blockers = required.filter((c) => !c.ok);
  if (state.gate) blockers.push({ code: "GATE_ALREADY_PRESENT", ok: false, detail: `plan=${state.gate.approved_plan_sha256}` });
  if (state.ledger.length || state.checkpoints.size) blockers.push({ code: "IMPORT_ALREADY_STARTED", ok: false, detail: `${state.ledger.length} ledger rows` });
  if (blockers.length || !state.plan || !state.identity) return { mode: "install-gate" as const, status: "refused" as const, checks: [...state.checks, ...blockers] };
  const now = input.now();
  const phases = PHASE_ORDER.filter((p) => state.queue.some((o) => o.phase === p));
  await input.writeDb.batch([
    input.writeDb.prepare(`INSERT INTO wordpress_archive_gate (singleton, target_identity, source_snapshot_sha256,
      approved_plan_sha256, state, installed_at) SELECT 1, ?, ?, ?, 'enabled', ?
      WHERE NOT EXISTS (SELECT 1 FROM wordpress_archive_gate)`)
      .bind(state.identity, state.plan.source_snapshot_manifest_sha256, state.planSha256, now),
    ...phases.map((phase) => input.writeDb.prepare(`INSERT INTO wordpress_archive_checkpoint
      (plan_sha256, phase, next_index, version, updated_at) SELECT ?, ?, 0, 1, ?
      WHERE NOT EXISTS (SELECT 1 FROM wordpress_archive_checkpoint WHERE plan_sha256 = ? AND phase = ?)`)
      .bind(state.planSha256, phase, now, state.planSha256, phase)),
  ]);
  const after = await inspectArchiveApply({ ...input, maxOperations: 1 });
  const gateCheck = after.checks.find((c) => c.code === "IMPORT_GATE");
  return { mode: "install-gate" as const, status: gateCheck?.ok ? "ok" as const : "refused" as const,
    phases, checks: after.checks };
}
