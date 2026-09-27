/**
 * Operator CLI for WordPress Release HYDRATION (production).
 *
 *   audit      ZERO-WRITE: derives a fresh plan against the CURRENT production
 *              state and prints eligibility/coverage counts. Never writes a
 *              plan file.
 *   plan       ZERO-WRITE: derives a plan and writes it (+ its SHA-256) to
 *              --out. Review the plan file before approving it for dry-run/apply.
 *              Execution plans are immutable audit artifacts: if --out
 *              already exists, this refuses rather than overwriting it (no
 *              --force escape hatch) — generate a new, uniquely-named plan
 *              instead of regenerating into an existing path.
 *   dry-run    ZERO-WRITE: loads an approved plan and re-checks every item's
 *              drift condition against the CURRENT state — exactly what an
 *              apply with the same --max-operations would (not) do.
 *   apply      Bounded write: at most --max-operations, one hydrateOne() each.
 *              Rerun the identical command to resume (idempotent).
 *   verify     ZERO-WRITE: per-item current status against an approved plan.
 *   postflight ZERO-WRITE: aggregate completeness counts against an approved plan.
 *
 * Required: --plan (dry-run/apply/verify/postflight) or --source-archive-plan-sha256
 * --out (audit/plan); --confirm-plan <64-hex> required for apply; --max-operations
 * required for apply. Confirmation is argv-only: no prompt, no environment
 * variable, no prefix — same discipline as tools/wordpress-public-archive/apply-cli.ts.
 *
 * Production wiring mirrors that tool exactly: identity from target-identity.ts
 * (Cloudflare read-only info calls), reads through the guarded read-only D1
 * transport, writes through the same Wrangler D1 transport. No R2 access at
 * all — hydration's media promotion is zero-copy (see media-promotion.ts).
 *
 * NAMING A NEW PLAN: --out should be unique per generation, not a fixed
 * filename reused across runs (that's exactly how a prior plan's frozen
 * bytes got silently overwritten). Prefer
 * `.content-wordpress-hydration/<purpose>-<timestamp-or-source-sha-prefix>.json`,
 * e.g. `main-plan-20260925T181800Z-1145f38e.json` — purpose, a stable
 * timestamp or source identifier, and (once known) the resulting plan's own
 * SHA-256 prefix all help a later reader tell two plans apart at a glance.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createProductionReadOnlyD1, PRODUCTION_ACCOUNT_ID, PRODUCTION_D1_CONFIG_PATH, PRODUCTION_DATABASE_NAME,
} from "../release-import/wrangler-d1-readonly.ts";
import { createWranglerD1 } from "../organization-portfolio-2026-09-24/wrangler-transport.ts";
import { PRODUCTION_WORKER_CONFIG_PATH, targetIdentityString, verifyProductionTargetIdentity } from "../wordpress-public-archive/target-identity.ts";
import { deriveHydrationPlan } from "./derive-plan.ts";
import { hydrateOne } from "./hydrate-one.ts";
import { readApprovedHydrationPlan, sha256, type HydrationPlan } from "./core.ts";
import { appendLocalLedger, loadLocalLedger } from "./local-ledger.ts";
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MODES = ["audit", "plan", "dry-run", "apply", "verify", "postflight"] as const;
type Mode = (typeof MODES)[number];
const FLAGS = [
  "--plan", "--confirm-plan", "--out", "--max-operations", "--ledger", "--source-archive-plan-sha256", "--report", "--only",
  "--allow-already-hydrated", "--only-ids",
] as const;
/** Boolean flags: presence alone means true, no following value consumed. */
const BOOLEAN_FLAGS = ["--correction-only"] as const;

export type CliArgs = {
  mode: Mode;
  plan: string | null;
  confirmPlan: string | null;
  out: string | null;
  maxOperations: number;
  ledger: string;
  sourceArchivePlanSha256: string | null;
  report: string | null;
  /** Restricts dry-run/apply/verify/postflight to exactly this one plan
   * item's contentId. With apply, this is what actually guarantees a
   * single-item canary regardless of --max-operations: the pending
   * selection is filtered to at most this one id before the loop runs. */
  only: string | null;
  /** Like --only but for an explicit, named SET of items (e.g. a small
   * corrective re-hydration batch) rather than exactly one. Mutually
   * exclusive with --only. Every named id must exist in the plan; the
   * pending selection is filtered to exactly this set, never more. */
  onlyIds: string[] | null;
  /** audit/plan only: comma-separated content IDs to plan a RE-hydration
   * for, even though their draft is no longer the placeholder (a prior
   * hydration already ran). Never applies to anything not explicitly named
   * here — see deriveHydrationPlan's own doc comment. */
  allowAlreadyHydrated: string[];
  /** audit/plan only: when true (requires --allow-already-hydrated), the
   * plan contains ONLY the named ids — never unioned with the ordinary
   * still-placeholder eligible set. See deriveHydrationPlan's own doc
   * comment for why this exists (a real, hardened-after-the-fact safety
   * property, not cosmetic). */
  correctionOnly: boolean;
};

export function parseArgs(argv: readonly string[]): CliArgs {
  const [mode, ...rest] = argv;
  if (!MODES.includes(mode as Mode)) throw new Error(`usage: apply-cli.ts <${MODES.join("|")}> …`);
  const values = new Map<string, string>();
  const booleans = new Set<string>();
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i]!;
    if ((BOOLEAN_FLAGS as readonly string[]).includes(flag)) {
      if (booleans.has(flag)) throw new Error(`${flag} given twice`);
      booleans.add(flag);
      continue;
    }
    if (!FLAGS.includes(flag as (typeof FLAGS)[number])) throw new Error(`Unknown flag ${flag}`);
    const value = rest[++i];
    if (value === undefined || value.startsWith("--")) throw new Error(`${flag} requires a value`);
    if (values.has(flag)) throw new Error(`${flag} given twice`);
    values.set(flag, value);
  }
  const m = mode as Mode;
  const need = (flag: string) => {
    const v = values.get(flag);
    if (!v) throw new Error(`${flag} is required for mode ${m}`);
    return v;
  };
  const confirmPlan = values.get("--confirm-plan") ?? null;
  if (confirmPlan && !/^[a-f0-9]{64}$/.test(confirmPlan))
    throw new Error("--confirm-plan must be the full 64-hex plan SHA-256 (no prefix)");
  if (m === "apply" && !confirmPlan) throw new Error("apply requires --confirm-plan");
  const rawMax = values.get("--max-operations");
  if (m === "apply" && rawMax === undefined) throw new Error("apply requires an explicit --max-operations");
  const maxOperations = rawMax === undefined ? 10 : Number(rawMax);
  if (!Number.isInteger(maxOperations) || maxOperations < 1 || maxOperations > 500)
    throw new Error("--max-operations must be an integer between 1 and 500");
  if ((m === "dry-run" || m === "apply" || m === "verify" || m === "postflight") && !values.get("--plan"))
    throw new Error(`${m} requires --plan`);
  if ((m === "audit" || m === "plan") && !values.get("--source-archive-plan-sha256"))
    throw new Error(`${m} requires --source-archive-plan-sha256 (the already-approved WordPress archive import's plan SHA-256 this hydration completes)`);
  if (m === "plan" && !values.get("--out")) throw new Error("plan requires --out");
  if (values.get("--only") && values.get("--only-ids")) throw new Error("--only and --only-ids are mutually exclusive");
  const correctionOnly = booleans.has("--correction-only");
  if (correctionOnly && m !== "audit" && m !== "plan") throw new Error("--correction-only is only valid for audit/plan");
  if (correctionOnly && !values.get("--allow-already-hydrated"))
    throw new Error("--correction-only requires --allow-already-hydrated");
  return {
    mode: m,
    plan: values.get("--plan") ?? null,
    confirmPlan,
    out: values.get("--out") ?? null,
    maxOperations,
    ledger: values.get("--ledger") ?? path.join(REPO_ROOT, ".content-wordpress-hydration", "apply-ledger.json"),
    sourceArchivePlanSha256: values.get("--source-archive-plan-sha256") ?? null,
    correctionOnly,
    report: values.get("--report") ?? null,
    only: values.get("--only") ?? null,
    onlyIds: values.get("--only-ids") ? values.get("--only-ids")!.split(",").map((s) => s.trim()).filter(Boolean) : null,
    allowAlreadyHydrated: (values.get("--allow-already-hydrated") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  };
}

async function readOnlyContext() {
  const targetIdentity = targetIdentityString(await verifyProductionTargetIdentity(REPO_ROOT));
  const db = await createProductionReadOnlyD1(REPO_ROOT, { timeoutMs: 60_000 });
  return { targetIdentity, db };
}

function loadPlan(planPath: string, confirmPlan: string | null): HydrationPlan {
  const bytes = readFileSync(planPath);
  const sha = confirmPlan ?? JSON.parse(readFileSync(`${planPath}.sha256`, "utf8").split(/\s+/)[0] ?? "");
  return readApprovedHydrationPlan(bytes, sha);
}

/** Chunked queries for all plan items, never one query per item AND never one
 * single giant IN-list — see fetchChunked's own doc comment in core.ts for
 * why an unchunked ~1,300-id IN-list is unsafe, not merely slow (it was
 * observed, in production, to return a wrong value for one specific row
 * consistently, even though a single-row query for that same id was always
 * correct). */
async function summarize(db: D1Database, plan: HydrationPlan) {
  const { fetchChunked, hashOf } = await import("./core.ts");
  if (plan.items.length === 0) return { counts: { hydrated: 0, pending: 0, drifted: 0, missing: 0 }, perItem: [] };
  const ids = plan.items.map((i) => i.contentId);
  const rowsResult = await fetchChunked<{ content_id: string; version: number; metadata_json: string; document_json: string }>(
    db, ids, 200,
    (idList) => `SELECT content_id, version, metadata_json, document_json FROM article_drafts WHERE content_id IN (${idList})`,
  );
  const byId = new Map(rowsResult.map((r) => [r.content_id, r]));
  const perItem = plan.items.map((item) => {
    const row = byId.get(item.contentId);
    if (!row) return { contentId: item.contentId, status: "missing" as const };
    const docHash = hashOf(JSON.parse(row.document_json)), metaHash = hashOf(JSON.parse(row.metadata_json));
    if (docHash === item.targetDocumentHash && metaHash === item.targetMetadataHash)
      return { contentId: item.contentId, status: "hydrated" as const };
    if (row.version === item.currentDraftVersion && docHash === item.currentDraftDocumentHash && metaHash === item.currentDraftMetadataHash)
      return { contentId: item.contentId, status: "pending" as const };
    return { contentId: item.contentId, status: "drifted" as const };
  });
  const counts = { hydrated: 0, pending: 0, drifted: 0, missing: 0 };
  for (const row of perItem) counts[row.status]++;
  return { counts, perItem };
}

type ItemStatus = { contentId: string; status: "hydrated" | "pending" | "drifted" | "missing" };

/**
 * Pure, directly-testable single-item scoping: given the full per-item
 * status list and a plan's own item ids, `only` (when set) is REQUIRED to
 * name exactly one of those ids — never silently ignored, never falling
 * back to "no filter" — and the returned list always has length ≤ 1. This
 * is what actually guarantees a `--only` canary apply can never touch a
 * second Release, independent of `--max-operations`.
 */
/**
 * Refuses to let `plan` mode silently overwrite an existing --out path.
 * Execution plans are immutable audit artifacts — a prior incident lost the
 * exact frozen target several historical applies were run against when a
 * plan got regenerated into the same filename (see this file's top comment).
 * No --force escape hatch by design: pick a new, uniquely-named path
 * instead. Pure and D1-independent so it's directly unit-testable.
 */
export function refuseIfPlanPathExists(outPath: string): void {
  if (!existsSync(outPath)) return;
  const existingSha256 = sha256(readFileSync(outPath));
  throw new Error(
    `refusing to overwrite existing plan at ${outPath} (existing SHA-256: ${existingSha256}) — execution plans are immutable; choose a new --out path`,
  );
}

export function scopeToOnly(perItem: readonly ItemStatus[], only: string | null, planItemIds: readonly string[]): ItemStatus[] {
  if (!only) return [...perItem];
  if (!planItemIds.includes(only)) throw new Error(`--only ${only} is not part of this plan`);
  const scoped = perItem.filter((r) => r.contentId === only);
  if (scoped.length === 0) throw new Error(`--only ${only} matched no item — refusing to guess`);
  if (scoped.length > 1) throw new Error(`--only ${only} matched more than one item — refusing to guess`);
  return scoped;
}

/**
 * Like scopeToOnly, generalized to an explicit named SET — e.g. a small,
 * hand-picked corrective re-hydration batch. Every named id is REQUIRED to
 * be part of the plan (a typo never silently drops an item from the batch);
 * the result contains exactly the named ids, in the plan's own order, never
 * more. `onlyIds` empty/null returns everything unfiltered, matching
 * scopeToOnly's own "no filter" convention.
 */
export function scopeToOnlyIds(perItem: readonly ItemStatus[], onlyIds: readonly string[] | null, planItemIds: readonly string[]): ItemStatus[] {
  if (!onlyIds || onlyIds.length === 0) return [...perItem];
  const unknown = onlyIds.filter((id) => !planItemIds.includes(id));
  if (unknown.length) throw new Error(`--only-ids named ids not part of this plan: ${unknown.join(", ")}`);
  const wanted = new Set(onlyIds);
  if (wanted.size !== onlyIds.length) throw new Error("--only-ids contains a duplicate id");
  return perItem.filter((r) => wanted.has(r.contentId));
}

async function main(argv: readonly string[]): Promise<number> {
  const args = parseArgs(argv);
  let report: unknown;
  let exitCode = 0;

  if (args.mode === "audit" || args.mode === "plan") {
    const { targetIdentity, db } = await readOnlyContext();
    const result = await deriveHydrationPlan({
      db, targetIdentity, sourceArchivePlanSha256: args.sourceArchivePlanSha256!,
      allowAlreadyHydrated: args.allowAlreadyHydrated, correctionOnly: args.correctionOnly,
    });
    if (args.mode === "plan") {
      refuseIfPlanPathExists(args.out!);
      writeFileSync(args.out!, result.bytes);
      writeFileSync(`${args.out}.sha256`, `${result.sha256}  ${path.basename(args.out!)}\n`);
    }
    report = {
      mode: args.mode,
      // Human-readable only — deliberately NOT part of the hashed plan bytes
      // (see core.ts's HydrationPlan doc comment), so it never affects planSha256.
      generatedAt: new Date().toISOString(),
      correctionOnly: args.correctionOnly,
      planSha256: result.sha256, eligibleItems: result.plan.items.length,
      skipped: result.skipped,
      coverDecisions: countBy(result.plan.items.map((i) => i.diagnostics.find((d) => d.code.startsWith("FEATURED"))?.code ?? "NONE")),
      inlineMediaDiagnostics: countBy(result.plan.items.flatMap((i) => i.diagnostics.filter((d) => d.code.startsWith("INLINE")).map((d) => d.code))),
    };
  } else if (args.mode === "dry-run" || args.mode === "verify" || args.mode === "postflight") {
    const { db } = await readOnlyContext();
    const plan = loadPlan(args.plan!, args.confirmPlan);
    const { counts: fullCounts, perItem: fullPerItem } = await summarize(db, plan);
    const planItemIds = plan.items.map((i) => i.contentId);
    const perItem = scopeToOnlyIds(scopeToOnly(fullPerItem, args.only, planItemIds), args.onlyIds, planItemIds);
    const counts = args.only || args.onlyIds
      ? perItem.reduce((c, r) => ({ ...c, [r.status]: c[r.status] + 1 }), { hydrated: 0, pending: 0, drifted: 0, missing: 0 })
      : fullCounts;
    report = args.mode === "postflight"
      ? { mode: "postflight", planSha256: args.confirmPlan ?? "(from .sha256 sidecar)", only: args.only, onlyIds: args.onlyIds, counts, totalItems: perItem.length }
      : args.mode === "verify"
        ? { mode: "verify", only: args.only, onlyIds: args.onlyIds, counts, perItem }
        : { mode: "dry-run", only: args.only, onlyIds: args.onlyIds, wouldApply: perItem.filter((r) => r.status === "pending").slice(0, args.maxOperations).map((r) => r.contentId), counts };
  } else {
    const { db: readDb } = await readOnlyContext();
    const plan = loadPlan(args.plan!, args.confirmPlan);
    const { perItem: fullPerItem } = await summarize(readDb, plan);
    const planItemIds = plan.items.map((i) => i.contentId);
    const scoped = scopeToOnlyIds(scopeToOnly(fullPerItem, args.only, planItemIds), args.onlyIds, planItemIds);
    const pending = scoped.filter((r) => r.status === "pending").map((r) => r.contentId);
    const drifted = scoped.filter((r) => r.status === "drifted");
    if ((args.only || args.onlyIds) && pending.length === 0 && drifted.length === 0) {
      report = { mode: "apply", status: "refused", reason: `--only/--only-ids selection is not in "pending" state`, current: scoped };
      writeReport(args.report, report);
      process.stdout.write(JSON.stringify(report, null, 2) + "\n");
      return 1;
    }
    if (drifted.length) {
      report = { mode: "apply", status: "refused", reason: "drift detected before apply", drifted };
      writeReport(args.report, report);
      process.stdout.write(JSON.stringify(report, null, 2) + "\n");
      return 1;
    }
    const writeDb = createWranglerD1({
      wranglerBinPath: path.join(REPO_ROOT, "node_modules", ".bin", "wrangler"),
      configPath: path.join(REPO_ROOT, PRODUCTION_D1_CONFIG_PATH), accountId: PRODUCTION_ACCOUNT_ID,
      databaseName: PRODUCTION_DATABASE_NAME, bucketName: "mm-editorial-production-media", timeoutMs: 120_000,
    });
    let ledger = loadLocalLedger(args.ledger, args.confirmPlan!);
    const results: { contentId: string; status: string; detail?: string }[] = [];
    const byId = new Map(plan.items.map((i) => [i.contentId, i]));
    let applied = 0;
    for (const contentId of pending) {
      if (applied >= args.maxOperations) break;
      const item = byId.get(contentId)!;
      const now = new Date().toISOString();
      const result = await hydrateOne(writeDb, item, now);
      ledger = appendLocalLedger(args.ledger, ledger, {
        contentId, sourceKey: item.sourceKey, status: result.status,
        detail: result.status === "drifted" ? result.detail : null, occurredAt: now,
      });
      results.push(result.status === "drifted" ? { contentId, status: result.status, detail: result.detail } : { contentId, status: result.status });
      if (result.status === "drifted") { exitCode = 1; break; } // stop-on-first-error
      applied++;
    }
    report = { mode: "apply", status: exitCode === 0 ? "ok" : "stopped", applied, results,
      resumeCommand: `node --experimental-strip-types tools/wordpress-hydration/apply-cli.ts ${argv.join(" ")}` };
  }

  const text = JSON.stringify(report, null, 2) + "\n";
  if (args.report) writeFileSync(args.report, text);
  process.stdout.write(text);
  return exitCode;
}

function countBy<T extends string>(values: T[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of values) out[v] = (out[v] ?? 0) + 1;
  return out;
}
function writeReport(reportPath: string | null, report: unknown) {
  if (reportPath) writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]))
  process.exitCode = await main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(`REFUSED: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  });
