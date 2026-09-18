#!/usr/bin/env -S node --experimental-strip-types
/**
 * EDITORIAL DATE BACKFILL — LIVE CLI.
 *
 * The ONE composition boundary allowed to construct the real
 * EditorialServices, the pure lifecycle comparators (matchesDraft/
 * matchesDraftMetadata) and a real remote D1 binding as VALUES —
 * editorial-date-backfill-core.ts never imports src/server/editorial/** or
 * Wrangler as a value, only src/server/editorial/** as a type (mirroring
 * tools/release-import/apply-core.ts's identical discipline, enforced there
 * by tests/release-import-apply.test.ts's import-safety test; see this
 * tool's own equivalent assertions in tests/editorial-date-backfill.test.ts).
 *
 * REMOTE D1 WIRING mirrors tools/release-import/apply-live-cli.ts exactly:
 * a throwaway Wrangler config carrying ONLY the approved EDITORIAL_DB
 * binding (never R2 — this tool needs no media writes), fed to
 * `getPlatformProxy({ remoteBindings: true })`, which opens a direct remote
 * D1 session using the caller's own `wrangler` credentials. This never
 * deploys a Worker and never calls a deployed Worker's HTTP API.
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
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { resolve } from "node:path";
import { getPlatformProxy } from "wrangler";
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
// VALUE imports of src/server/editorial/** and Wrangler — allowed ONLY in
// this file, the designated live composition boundary.
import { createEditorialServices } from "../../src/server/editorial/runtime/services.ts";
import {
  matchesDraft,
  matchesDraftMetadata,
} from "../../src/server/editorial/persistence/lifecycle.ts";
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";
import type { EditorialActor } from "../../src/server/editorial/auth/index.ts";

/** The one Cloudflare account this runner is ever allowed to touch. */
export const PRODUCTION_ACCOUNT_ID = "7c8a4be2dabda94421a2b5c324182209";
export const PRODUCTION_DATABASE_NAME = "mm-editorial-production";
export const PRODUCTION_DATABASE_ID = "2b7740a3-4e23-478c-bedb-e59b66ee186e";
const EDITORIAL_DB_BINDING = "EDITORIAL_DB";
const EXPECTED_SOURCE_SHA256 = "56a7426b3cfa3269d49ca9138a92ce35b8a59fa98a811e71e7124de9408da148";
const ARCHIVE_POSTFLIGHT_PAGE_SIZE = 50;

/**
 * Builds the minimal Wrangler config object this runner writes to a
 * throwaway temp file for `getPlatformProxy({ configPath })` to read —
 * carries ONLY the one required remote D1 binding, deliberately no R2 (this
 * tool performs no media writes), never touching the real production
 * `wrangler.json`. Exported for the test suite to assert its shape without
 * spawning a child process. Mirrors apply-live-cli.ts's
 * buildLiveWranglerConfig exactly, minus the R2 bucket.
 */
export function buildBackfillWranglerConfig(accountId: string) {
  return {
    name: "mm-editorial-date-backfill-live",
    compatibility_date: "2026-09-13",
    account_id: accountId,
    d1_databases: [
      {
        binding: EDITORIAL_DB_BINDING,
        database_name: PRODUCTION_DATABASE_NAME,
        database_id: PRODUCTION_DATABASE_ID,
        remote: true,
      },
    ],
  };
}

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
 * Access identity. Matches tools/release-import/apply-live-cli.ts's
 * identical liveImportActor() pattern for services.lifecycle.publish's
 * actor argument. */
function backfillActor(): EditorialActor {
  return {
    id: "editorial-date-backfill:live-apply",
    issuer: "live-apply",
    subject: "editorial-date-backfill",
    email: "editorial-date-backfill@local.invalid",
  } as unknown as EditorialActor;
}

function sha256File(filePath: string): string {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

const USAGE =
  "Usage: editorial-date-backfill-live-cli.ts --plan <path> --source <bundle.json> " +
  "--account-id <id> [--confirm <sha256>] [--apply]";

// Only run when executed directly (`node editorial-date-backfill-live-cli.ts ...`)
// — never as a side effect of another module (e.g. the test suite) importing
// this file to inspect buildBackfillWranglerConfig/PRODUCTION_ACCOUNT_ID.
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
  console.log(`Mode: ${apply ? "APPLY" : "DRY-RUN (default, read-only)"}`);
  console.log(`Plan SHA-256: ${recomputedPlanSha}`);
  console.log(`Source bundle SHA-256: verified (${EXPECTED_SOURCE_SHA256})`);
  console.log(`Account: ${accountId}`);
  console.log(`Database: ${PRODUCTION_DATABASE_NAME} (${PRODUCTION_DATABASE_ID})`);
  console.log("");

  const tempConfigDir = mkdtempSync(path.join(tmpdir(), "mm-editorial-date-backfill-live-"));
  const tempConfigPath = path.join(tempConfigDir, "wrangler.json");
  writeFileSync(tempConfigPath, JSON.stringify(buildBackfillWranglerConfig(accountId), null, 2));

  let dispose: (() => Promise<void>) | null = null;
  try {
    // ONLY a D1 binding is requested here — no R2, no migrations, no Worker
    // deploy. remoteBindings: true opens a direct remote D1 session under
    // the operator's own `wrangler` credentials.
    const proxy = await getPlatformProxy<{ EDITORIAL_DB: D1Database }>({
      configPath: tempConfigPath,
      remoteBindings: true,
      persist: false,
    });
    dispose = proxy.dispose;
    const db = proxy.env.EDITORIAL_DB;

    const services: BackfillServices = createEditorialServices(db);
    const deps: BackfillDependencies = { services, matchesDraft, matchesDraftMetadata };
    const actor = backfillActor();

    if (!apply) {
      // Dry-run: read-only. Only runGlobalPreflight's own read paths run
      // (drafts.get, urls.get, publication.getPublished, revisions.get) —
      // this function returns here, before runBackfillApply (the only
      // caller of services.drafts.save / services.lifecycle.publish) is
      // ever reached.
      const preflight = await runGlobalPreflight(deps, plan);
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

    const canonicalPaths = new Map(
      result.globalPreflight.assessments.map((assessment) => [
        assessment.sequence,
        assessment.canonicalPath,
      ]),
    );
    const postflight = await runFinalPostflight(deps, plan, ARCHIVE_POSTFLIGHT_PAGE_SIZE, {
      expectedTotal: result.releaseCountBaseline ?? undefined,
      canonicalPaths,
    });
    for (const item of postflight.items)
      if (!item.ok)
        console.error(`Postflight FAILED for sequence ${item.sequence}: ${item.reason}`);
    if (!postflight.archiveCheck.ok)
      console.error(`Public archive postflight FAILED: ${postflight.archiveCheck.reason}`);
    if (!postflight.ok) {
      process.exitCode = 1;
      return;
    }
    console.log("Postflight verified: 23/23 applied, public archive and baselines consistent.");
  } catch (error) {
    console.error(error instanceof Error ? error.stack : String(error));
    process.exitCode = 1;
  } finally {
    if (dispose) await dispose();
    rmSync(tempConfigDir, { recursive: true, force: true });
  }
}

if (isMainModule) await main();
