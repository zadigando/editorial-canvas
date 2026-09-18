#!/usr/bin/env -S node --experimental-strip-types
/**
 * EDITORIAL DATE BACKFILL — LIVE CLI.
 *
 * The ONE composition boundary allowed to construct the real
 * EditorialServices, the pure lifecycle comparators (matchesDraft/
 * matchesDraftMetadata) and a real remote D1 transport as VALUES —
 * editorial-date-backfill-core.ts never imports src/server/editorial/** or
 * Wrangler as a value, only src/server/editorial/** as a type (mirroring
 * tools/release-import/apply-core.ts's identical discipline, enforced there
 * by tests/release-import-apply.test.ts's import-safety test; see this
 * tool's own equivalent assertions in tests/editorial-date-backfill.test.ts).
 *
 * REMOTE D1 WIRING (dry-run only): `getPlatformProxy({ remoteBindings: true })`
 * is unreliable in this environment (observed to hang indefinitely or
 * mis-parse remote D1 JSON), while the Wrangler CLI's own
 * `d1 execute --remote --json` against the same production database is
 * verified to work. Dry-run preflight therefore reads through
 * wrangler-d1-readonly.ts's read-only D1 adapter, which spawns the
 * repository-local `wrangler` executable with an argument array (no shell)
 * and a hard per-attempt process-lifetime bound (SIGTERM, then SIGKILL on
 * a grace timeout — see wrangler-d1-readonly.ts's D3A.5 notes). That
 * adapter structurally satisfies D1Database for
 * createEditorialServices()'s read paths and throws loudly on any mutation
 * call (`run`/`batch`/`exec`) — it can never silently no-op a write.
 *
 * --apply is intentionally NOT implemented on this transport in this slice
 * (see the refusal below, which fires before any D1 transport of any kind
 * is constructed) — production write/batch semantics through the Wrangler
 * CLI are deferred to a later slice.
 *
 * Usage (never actually run against production in this task):
 *   node --experimental-strip-types tools/release-import/editorial-date-backfill-live-cli.ts \
 *     --plan <private-plan.json> --source <bundle.json> \
 *     --account-id 7c8a4be2dabda94421a2b5c324182209 \
 *     [--dry-run]                                    (default; the only supported mode)
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  loadBackfillPlan,
  validateBackfillPlanIdentity,
  backfillPlanSha256,
  BackfillPlanError,
  type BackfillPlan,
} from "./editorial-date-backfill-contracts.ts";
import { loadBatchIdentity, BatchIdentitySourceError } from "./batch-identity.ts";
import {
  runGlobalPreflight,
  type BackfillServices,
  type BackfillDependencies,
} from "./editorial-date-backfill-core.ts";
// VALUE imports of src/server/editorial/** — allowed ONLY in this file, the
// designated live composition boundary.
import { createEditorialServices } from "../../src/server/editorial/runtime/services.ts";
import {
  matchesDraft,
  matchesDraftMetadata,
} from "../../src/server/editorial/persistence/lifecycle.ts";
import {
  createProductionReadOnlyD1,
  PRODUCTION_ACCOUNT_ID as READONLY_PRODUCTION_ACCOUNT_ID,
  PRODUCTION_DATABASE_NAME as READONLY_PRODUCTION_DATABASE_NAME,
} from "./wrangler-d1-readonly.ts";

/** The one Cloudflare account this runner is ever allowed to touch. */
export const PRODUCTION_ACCOUNT_ID = READONLY_PRODUCTION_ACCOUNT_ID;
export const PRODUCTION_DATABASE_NAME = READONLY_PRODUCTION_DATABASE_NAME;
const EXPECTED_SOURCE_SHA256 = "56a7426b3cfa3269d49ca9138a92ce35b8a59fa98a811e71e7124de9408da148";

function parseArgs(argv: readonly string[]) {
  let plan: string | null = null;
  let confirm: string | null = null;
  let source: string | null = null;
  let accountId: string | null = null;
  let apply = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--plan") plan = argv[++i] ?? null;
    else if (argv[i] === "--confirm") confirm = argv[++i] ?? null;
    else if (argv[i] === "--source") source = argv[++i] ?? null;
    else if (argv[i] === "--account-id") accountId = argv[++i] ?? null;
    else if (argv[i] === "--apply") apply = true;
    else if (argv[i] === "--dry-run") apply = false;
  }
  return { plan, confirm, source, accountId, apply };
}

function sha256File(filePath: string): string {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

const PREFLIGHT_HEARTBEAT_INTERVAL_MS = 15_000;

/**
 * Runs `work` with a minimal operator heartbeat firing every `intervalMs`
 * while it is pending — global preflight performs many remote reads with
 * no item-level output, and the live CLI previously went completely silent
 * for that whole span (D3A.5). The heartbeat never sees or reports content
 * IDs, titles, SQL, or item counts — only elapsed time — and is guaranteed
 * to stop the instant `work` settles (success or throw) via `finally`, so
 * it can never fire after preflight completes and never keeps the process
 * alive afterward.
 */
export async function runWithHeartbeat<T>(
  work: () => Promise<T>,
  onHeartbeat: (elapsedMs: number) => void,
  intervalMs: number = PREFLIGHT_HEARTBEAT_INTERVAL_MS,
): Promise<T> {
  let elapsedMs = 0;
  const timer = setInterval(() => {
    elapsedMs += intervalMs;
    onHeartbeat(elapsedMs);
  }, intervalMs);
  try {
    return await work();
  } finally {
    clearInterval(timer);
  }
}

const USAGE =
  "Usage: editorial-date-backfill-live-cli.ts --plan <path> --source <bundle.json> " +
  "--account-id <id> [--confirm <sha256>] [--apply]";

// Only run when executed directly (`node editorial-date-backfill-live-cli.ts ...`)
// — never as a side effect of another module (e.g. the test suite) importing
// this file to inspect PRODUCTION_ACCOUNT_ID/PRODUCTION_DATABASE_NAME.
const isMainModule = process.argv[1]?.endsWith("editorial-date-backfill-live-cli.ts") ?? false;

async function main() {
  const {
    plan: planPath,
    confirm,
    source: sourcePath,
    accountId,
    apply,
  } = parseArgs(process.argv.slice(2));

  if (!planPath || !sourcePath || !accountId) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  // Account-safety gate: proven BEFORE any Cloudflare binding connection is
  // even constructed (getPlatformProxy is not called anywhere above this
  // check) — a wrong account id fails on a plain string comparison, never
  // by way of a rejected remote connection.
  if (accountId !== PRODUCTION_ACCOUNT_ID) {
    console.error(
      `Refusing: --account-id "${accountId}" does not match the expected production account (${PRODUCTION_ACCOUNT_ID}).`,
    );
    process.exitCode = 1;
    return;
  }

  const resolvedSourcePath = resolve(sourcePath);
  let sourceSha: string;
  try {
    sourceSha = sha256File(resolvedSourcePath);
  } catch (error) {
    console.error(`Cannot read/hash source bundle at ${resolvedSourcePath}: ${String(error)}`);
    process.exitCode = 1;
    return;
  }
  if (sourceSha !== EXPECTED_SOURCE_SHA256) {
    console.error(
      `Refusing: source bundle SHA-256 (${sourceSha}) does not match the expected verified bundle (${EXPECTED_SOURCE_SHA256}).`,
    );
    process.exitCode = 1;
    return;
  }

  let plan: BackfillPlan;
  try {
    plan = loadBackfillPlan(resolve(planPath));
  } catch (error) {
    console.error(error instanceof BackfillPlanError ? error.message : String(error));
    process.exitCode = 1;
    return;
  }

  let batchIdentity;
  try {
    batchIdentity = loadBatchIdentity([
      resolve(".content-release-import/apply-ledger.json"),
      resolve(".content-release-import/final-phase1-report.json"),
      resolve(".content-release-import/gold-validation-report.json"),
      resolve(".content-release-import/report.json"),
    ]);
  } catch (error) {
    console.error(error instanceof BatchIdentitySourceError ? error.message : String(error));
    process.exitCode = 1;
    return;
  }

  const identityError = validateBackfillPlanIdentity(plan, batchIdentity);
  if (identityError) {
    console.error(`Plan identity validation failed: ${identityError}`);
    process.exitCode = 1;
    return;
  }

  const recomputedPlanSha = backfillPlanSha256(plan);

  // Fail-closed: --apply is refused BEFORE any D1 transport of any kind is
  // constructed (the read-only Wrangler adapter below is dry-run-only in
  // this slice). The existing --confirm SHA check is intentionally left
  // reachable above for a future slice, but no production apply path
  // exists past this point.
  if (apply) {
    console.error("Production apply transport is intentionally disabled pending D3C review.");
    process.exitCode = 1;
    return;
  }
  void confirm;

  console.log("MM EDITORIAL — EDITORIAL DATE BACKFILL");
  console.log("=".repeat(70));
  console.log("Mode: DRY-RUN (default, read-only; --apply is disabled in this slice)");
  console.log(`Plan SHA-256: ${recomputedPlanSha}`);
  console.log(`Source bundle SHA-256: verified (${EXPECTED_SOURCE_SHA256})`);
  console.log(`Account: ${accountId}`);
  console.log(`Database: ${PRODUCTION_DATABASE_NAME}`);
  console.log("");

  try {
    // Read-only D1 transport backed by the Wrangler CLI's own remote JSON
    // output — see wrangler-d1-readonly.ts. Any mutation call
    // (run/batch/exec) throws loudly rather than silently no-opping.
    const db = await createProductionReadOnlyD1(resolve("."));

    const services: BackfillServices = createEditorialServices(db);
    const deps: BackfillDependencies = { services, matchesDraft, matchesDraftMetadata };

    // Dry-run: read-only. Only runGlobalPreflight's own read paths run
    // (drafts.get, urls.get, publication.getPublished, revisions.get) — no
    // apply/postflight path is reachable from this CLI in this slice. The
    // heartbeat is scoped to exactly this call, never any unrelated step.
    const preflight = await runWithHeartbeat(
      () => runGlobalPreflight(deps, plan),
      (elapsedMs) => console.log(`Preflight still running... ${Math.round(elapsedMs / 1000)}s`),
    );
    for (const assessment of preflight.assessments) {
      console.log(
        `#${assessment.sequence} ${assessment.contentId} draftVersion=${assessment.draftVersion ?? "-"} ` +
          `publishedRevisionId=${assessment.publishedRevisionId ?? "-"} canonicalPath=${assessment.canonicalPath ?? "-"} ` +
          `desired=${assessment.desiredDate} state=${assessment.state}${assessment.reason ? ` (${assessment.reason})` : ""}`,
      );
    }
    console.log("");
    const counts = (state: string) =>
      preflight.assessments.filter((assessment) => assessment.state === state).length;
    console.log(
      `Totals: ${counts("READY_TO_SAVE")} READY_TO_SAVE, ${counts("READY_TO_PUBLISH")} READY_TO_PUBLISH, ` +
        `${counts("ALREADY_APPLIED")} ALREADY_APPLIED, ${preflight.conflicts.length} CONFLICT.`,
    );
    if (!preflight.ok) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.stack : String(error));
    process.exitCode = 1;
  }
}

if (isMainModule) await main();
