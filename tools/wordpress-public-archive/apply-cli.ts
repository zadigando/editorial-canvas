/** Operator CLI for the WordPress public archive import (production).
 *
 *   dry-run      ZERO-WRITE: every precondition + the exact operations an
 *                apply with the same --max-operations would execute.
 *   install-gate Writes the plan gate + zeroed phase checkpoints (separately
 *                authorized step; requires migration 0012 already applied).
 *   apply        Bounded apply: at most --max-operations, one applyOne each.
 *                Rerun the identical command to resume.
 *   postflight   ZERO-WRITE completeness report.
 *
 * Required: --plan --confirm-plan <full 64-hex plan SHA-256> --migration-dir
 * --checkpoint-root --media-dir; apply also requires --max-operations.
 * Confirmation is argv-only: no prompt, no environment variable, no prefix.
 *
 * Production wiring: identity from target-identity.ts (Cloudflare read-only
 * info calls); reads through the guarded read-only D1 transport; writes and
 * R2 through the same Wrangler transports the organization-portfolio apply
 * used against this database, wrapped in D1 statement-size limits. */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createProductionReadOnlyD1, PRODUCTION_ACCOUNT_ID, PRODUCTION_D1_CONFIG_PATH, PRODUCTION_DATABASE_NAME,
} from "../release-import/wrangler-d1-readonly.ts";
import { createWranglerD1, createWranglerR2 } from "../organization-portfolio-2026-09-24/wrangler-transport.ts";
import {
  createArchiveMediaSource, dryRunArchiveApply, installArchiveGate, runArchiveApply, summarizeArchive,
  validateMaxOperations, withStatementLimits, type DriverInputs,
} from "./apply-driver.ts";
import { readApprovedPlan } from "./core.ts";
import { loadSourcePayloads, recomputeNewSourceFingerprint } from "./source-payloads.ts";
import { PRODUCTION_WORKER_CONFIG_PATH, targetIdentityString, verifyProductionTargetIdentity } from "./target-identity.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MODES = ["dry-run", "install-gate", "apply", "postflight"] as const;
type Mode = (typeof MODES)[number];
const FLAGS = ["--plan", "--confirm-plan", "--migration-dir", "--checkpoint-root", "--media-dir", "--max-operations", "--report",
  "--legacy-destination-baseline"] as const;

export type CliArgs = { mode: Mode; plan: string; confirmPlan: string; migrationDir: string;
  checkpointRoot: string; mediaDir: string; maxOperations: number; report: string | null;
  /** Path to a frozen `DestinationSnapshot` JSON artifact, supplied only when
   * the approved plan's `destination_snapshot_sha256` predates the current
   * (Case-table-excluding) snapshot algorithm — see destination-snapshot.ts's
   * `verifyLegacyDestinationBaseline` for exactly what this must satisfy. */
  legacyDestinationBaseline: string | null };

export function parseArgs(argv: readonly string[]): CliArgs {
  const [mode, ...rest] = argv;
  if (!MODES.includes(mode as Mode)) throw new Error(`usage: apply-cli.ts <${MODES.join("|")}> …`);
  const values = new Map<string, string>();
  for (let i = 0; i < rest.length; i += 2) {
    const flag = rest[i]!, value = rest[i + 1];
    if (!FLAGS.includes(flag as (typeof FLAGS)[number])) throw new Error(`Unknown flag ${flag}`);
    if (value === undefined || value.startsWith("--")) throw new Error(`${flag} requires a value`);
    if (values.has(flag)) throw new Error(`${flag} given twice`);
    values.set(flag, value);
  }
  const need = (flag: string) => { const v = values.get(flag); if (!v) throw new Error(`${flag} is required`); return v; };
  const confirmPlan = need("--confirm-plan");
  if (!/^[a-f0-9]{64}$/.test(confirmPlan)) throw new Error("--confirm-plan must be the full 64-hex plan SHA-256 (no prefix)");
  const rawMax = values.get("--max-operations");
  if (mode === "apply" && rawMax === undefined) throw new Error("apply requires an explicit --max-operations");
  return { mode: mode as Mode, plan: need("--plan"), confirmPlan, migrationDir: need("--migration-dir"),
    checkpointRoot: need("--checkpoint-root"), mediaDir: need("--media-dir"),
    maxOperations: validateMaxOperations(rawMax === undefined ? 10 : Number(rawMax)), report: values.get("--report") ?? null,
    legacyDestinationBaseline: values.get("--legacy-destination-baseline") ?? null };
}

async function main(argv: readonly string[]): Promise<number> {
  const args = parseArgs(argv);
  const planBytes = readFileSync(args.plan);
  const source = loadSourcePayloads(args.checkpointRoot);
  if (source.fileErrors.length) throw new Error(`Source checkpoint failed verification: ${source.fileErrors.slice(0, 5).join(", ")}`);
  const exportManifest = JSON.parse(readFileSync(path.join(args.migrationDir, "MEDIA_RECOVERY_EXPORT_MANIFEST.json"), "utf8")) as
    { parts: { filename: string; sha256: string }[] };
  const readDb = await createProductionReadOnlyD1(REPO_ROOT, { timeoutMs: 60_000 });
  const inputs: DriverInputs = {
    planBytes, confirmPlanSha256: args.confirmPlan,
    verifyTargetIdentity: async () => targetIdentityString(await verifyProductionTargetIdentity(REPO_ROOT)),
    readDb, sourceManifestSha256: source.manifestSha256,
    newSourceFingerprintSha256: recomputeNewSourceFingerprint(args.migrationDir),
    sourcePayload: (key) => source.payloads.get(key),
    assetBytes: createArchiveMediaSource(args.mediaDir, exportManifest),
    expectedMigrations: readdirSync(path.join(REPO_ROOT, "src/server/editorial/db/migrations")).filter((f) => f.endsWith(".sql")).sort(),
    maxOperations: args.maxOperations,
    ...(args.legacyDestinationBaseline
      ? { legacyDestinationBaselineBytes: readFileSync(args.legacyDestinationBaseline) } : {}),
  };
  const target = (configPath: string) => ({ wranglerBinPath: path.join(REPO_ROOT, "node_modules", ".bin", "wrangler"),
    configPath: path.join(REPO_ROOT, configPath), accountId: PRODUCTION_ACCOUNT_ID, databaseName: PRODUCTION_DATABASE_NAME,
    bucketName: "mm-editorial-production-media", timeoutMs: 120_000 });
  let report: unknown;
  let exitCode = 0;
  if (args.mode === "dry-run") {
    report = await dryRunArchiveApply(inputs);
    exitCode = (report as { wouldExecute: boolean }).wouldExecute ? 0 : 1;
  } else if (args.mode === "postflight") {
    const plan = readApprovedPlan(planBytes, args.confirmPlan);
    report = { mode: "postflight", summary: await summarizeArchive(readDb, plan, args.confirmPlan, inputs.sourcePayload) };
  } else if (args.mode === "install-gate") {
    report = await installArchiveGate({ ...inputs, writeDb: withStatementLimits(createWranglerD1(target(PRODUCTION_D1_CONFIG_PATH))),
      now: () => new Date().toISOString() });
    exitCode = (report as { status: string }).status === "ok" ? 0 : 1;
  } else {
    report = await runArchiveApply({ ...inputs,
      writeDb: withStatementLimits(createWranglerD1(target(PRODUCTION_D1_CONFIG_PATH))),
      r2: createWranglerR2(target(PRODUCTION_WORKER_CONFIG_PATH)),
      assetBytes: inputs.assetBytes!, now: () => new Date().toISOString(),
      resumeCommand: `node --experimental-strip-types tools/wordpress-public-archive/apply-cli.ts ${argv.join(" ")}` });
    const status = (report as { status: string }).status;
    exitCode = status === "ok" ? 0 : status === "stopped" ? 2 : 1;
  }
  const text = JSON.stringify(report, null, 2) + "\n";
  if (args.report) writeFileSync(args.report, text);
  process.stdout.write(text);
  return exitCode;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]))
  process.exitCode = await main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(`REFUSED: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  });
