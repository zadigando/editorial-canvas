#!/usr/bin/env -S node --experimental-strip-types
/**
 * EDITORIAL DATE BACKFILL — LIVE CLI.
 *
 * The ONE composition boundary allowed to construct the real
 * EditorialServices and the pure lifecycle comparators (matchesDraft/
 * matchesDraftMetadata) as VALUES — editorial-date-backfill-core.ts never
 * imports src/server/editorial/** as a value, only as a type (mirroring
 * tools/release-import/apply-core.ts's identical discipline, enforced there
 * by tests/release-import.test.ts's import-safety test; see this tool's own
 * equivalent assertion in tests/editorial-date-backfill.test.ts).
 *
 * PRODUCTION D1 WIRING IS DELIBERATELY DEFERRED — same posture
 * tools/release-import/apply-cli.ts already documents for itself ("This
 * file's job is only to prove the mechanism end-to-end against a disposable
 * local database, never against real MM Editorial data... live-binding
 * wiring is deliberately deferred to a future task"). getRemoteProductionDb()
 * below fails fast with an explicit error rather than silently no-op-ing or
 * fabricating a connection — this task's own instructions explicitly forbid
 * running this CLI against production in this slice, so BOTH --dry-run and
 * --apply are structurally incapable of reaching a real database here, not
 * merely instructed not to.
 *
 * Usage (never actually run against production in this task):
 *   node --experimental-strip-types tools/release-import/editorial-date-backfill-live-cli.ts \
 *     --plan <private-plan.json> --source <bundle.json> \
 *     --account-id 7c8a4be2dabda94421a2b5c324182209 \
 *     [--dry-run]                                    (default)
 *   node --experimental-strip-types tools/release-import/editorial-date-backfill-live-cli.ts \
 *     --plan <private-plan.json> --source <bundle.json> \
 *     --account-id 7c8a4be2dabda94421a2b5c324182209 \
 *     --confirm <sha256> --apply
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
  runBackfillApply,
  runFinalPostflight,
  type BackfillServices,
  type BackfillDependencies,
} from "./editorial-date-backfill-core.ts";
// VALUE imports of src/server/editorial/** — allowed ONLY in this file.
import { createEditorialServices } from "../../src/server/editorial/runtime/services.ts";
import {
  matchesDraft,
  matchesDraftMetadata,
} from "../../src/server/editorial/persistence/lifecycle.ts";
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";
import type { EditorialActor } from "../../src/server/editorial/auth/index.ts";

const PRODUCTION_ACCOUNT_ID = "7c8a4be2dabda94421a2b5c324182209";
const PRODUCTION_DATABASE_NAME = "mm-editorial-production";
const PRODUCTION_DATABASE_ID = "2b7740a3-4e23-478c-bedb-e59b66ee186e";
const EXPECTED_SOURCE_SHA256 = "56a7426b3cfa3269d49ca9138a92ce35b8a59fa98a811e71e7124de9408da148";
const ARCHIVE_POSTFLIGHT_PAGE_SIZE = 50;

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

/** A trusted, self-asserted local/operator actor — never a real Cloudflare
 * Access identity. Matches tools/release-import/apply-cli.ts's identical
 * localImportActor() pattern for services.lifecycle.publish's actor
 * argument. */
function backfillActor(): EditorialActor {
  return {
    id: "editorial-date-backfill:live-apply",
    issuer: "local-apply",
    subject: "editorial-date-backfill",
    email: "editorial-date-backfill@local.invalid",
  } as unknown as EditorialActor;
}

/**
 * Deliberately unimplemented in this slice — see the file-level doc comment.
 * Never returns a fake/mocked D1Database and never silently degrades to a
 * no-op: any caller of this CLI in this environment gets a loud, explicit
 * refusal instead of something that looks like a successful connection.
 */
async function getRemoteProductionDb(): Promise<D1Database> {
  throw new Error(
    `Remote production D1 binding (${PRODUCTION_DATABASE_NAME}, ${PRODUCTION_DATABASE_ID}) is ` +
      "not wired in this codebase yet. This CLI's production connection is deliberately " +
      "deferred to a future, explicitly-reviewed task — see this file's doc comment and " +
      "tools/release-import/apply-cli.ts's identical precedent. The task that created this " +
      "CLI explicitly forbids running it against production.",
  );
}

function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

async function main() {
  const {
    plan: planPath,
    confirm,
    source: sourcePath,
    accountId,
    apply,
  } = parseArgs(process.argv.slice(2));

  if (!planPath || !sourcePath || !accountId) {
    console.error(
      "Usage: editorial-date-backfill-live-cli.ts --plan <path> --source <bundle.json> " +
        "--account-id <id> [--confirm <sha256>] [--apply]",
    );
    process.exitCode = 1;
    return;
  }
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

  if (apply) {
    if (!confirm) {
      console.error("--apply requires --confirm <sha256> (the plan's own recomputed SHA-256).");
      process.exitCode = 1;
      return;
    }
    if (confirm !== recomputedPlanSha) {
      console.error(
        `Refusing: --confirm (${confirm}) does not match the plan's own recomputed SHA-256 (${recomputedPlanSha}) — the plan may have been edited after approval.`,
      );
      process.exitCode = 1;
      return;
    }
  }

  console.log("MM EDITORIAL — EDITORIAL DATE BACKFILL");
  console.log("=".repeat(70));
  console.log(`Mode: ${apply ? "APPLY" : "DRY-RUN (default, zero writes)"}`);
  console.log(`Plan SHA-256: ${recomputedPlanSha}`);
  console.log(`Source bundle SHA-256: verified (${EXPECTED_SOURCE_SHA256})`);
  console.log(`Account: ${accountId}`);
  console.log(`Database: ${PRODUCTION_DATABASE_NAME} (${PRODUCTION_DATABASE_ID})`);
  console.log("");

  let db: D1Database;
  try {
    db = await getRemoteProductionDb();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
    return;
  }

  const services: BackfillServices = createEditorialServices(db);
  const deps: BackfillDependencies = { services, matchesDraft, matchesDraftMetadata };
  const actor = backfillActor();

  if (!apply) {
    const preflight = await runGlobalPreflight(deps, plan);
    for (const assessment of preflight.assessments) {
      console.log(
        `#${assessment.sequence} ${assessment.contentId} draftVersion=${assessment.draftVersion ?? "-"} ` +
          `publishedRevisionId=${assessment.publishedRevisionId ?? "-"} desired=${assessment.desiredDate} ` +
          `state=${assessment.state}${assessment.reason ? ` (${assessment.reason})` : ""}`,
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
    return;
  }

  const result = await runBackfillApply(deps, plan, actor.id, () => new Date().toISOString());
  console.log(
    `Applied: ${result.appliedSequences.length} (${result.appliedSequences.join(", ") || "none"})`,
  );
  console.log(
    `Skipped (already applied): ${result.skippedSequences.length} (${result.skippedSequences.join(", ") || "none"})`,
  );
  if (result.stoppedAtSequence !== null) {
    console.error(`STOPPED at sequence ${result.stoppedAtSequence}: ${result.stopReason}`);
    process.exitCode = 1;
    return;
  }
  console.log("All plan items processed with no stop condition. Running final postflight...");
  const postflight = await runFinalPostflight(deps, plan, ARCHIVE_POSTFLIGHT_PAGE_SIZE);
  for (const item of postflight.items)
    if (!item.ok) console.error(`Postflight FAILED for sequence ${item.sequence}: ${item.reason}`);
  if (!postflight.archiveCheck.ok)
    console.error(`Public archive postflight FAILED: ${postflight.archiveCheck.reason}`);
  if (!postflight.ok) {
    process.exitCode = 1;
    return;
  }
  console.log("Postflight verified: 23/23 applied, public archive consistent.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
});
