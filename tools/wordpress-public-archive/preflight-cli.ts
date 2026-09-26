/** Zero-write production preflight CLI. Every production access is either a
 * guarded SELECT through the read-only D1 transport (which rejects anything
 * else before it reaches Wrangler) or a read-only Cloudflare info call.
 *
 *   snapshot  <snapshot-out.json> <identity-out.json>
 *   preflight <plan.json> <plan-sha256> <migration-dir> <media-verification.json> <report-out.json>
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createProductionReadOnlyD1 } from "../release-import/wrangler-d1-readonly.ts";
import { sha256, type ArchivePlan } from "./core.ts";
import { canonicalJson } from "./derive-plan.ts";
import { readDestinationSnapshot } from "./destination-snapshot.ts";
import { runArchivePreflight } from "./preflight.ts";
import { recomputeNewSourceFingerprint, verifySourcePayloads } from "./source-payloads.ts";
import { targetIdentityString, verifyProductionTargetIdentity } from "./target-identity.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const [mode, ...args] = process.argv.slice(2);
if (mode === "snapshot") {
  const [snapshotOut, identityOut] = args;
  if (!snapshotOut || !identityOut) throw new Error("usage: snapshot <snapshot-out.json> <identity-out.json>");
  const identity = await verifyProductionTargetIdentity(repoRoot);
  const db = await createProductionReadOnlyD1(repoRoot, { timeoutMs: 60_000 });
  const snapshot = await readDestinationSnapshot(db);
  writeFileSync(snapshotOut, canonicalJson(snapshot, 1) + "\n");
  writeFileSync(identityOut, canonicalJson({ ...identity, identity: targetIdentityString(identity) }, 2) + "\n");
  process.stdout.write(canonicalJson({ destinationSnapshotSha256: snapshot.sha256,
    targetIdentity: targetIdentityString(identity) }, 1) + "\n");
} else if (mode === "preflight") {
  const [planPath, planSha, migrationDir, mediaPath, out, checkpointRoot] = args;
  if (!planPath || !planSha || !migrationDir || !mediaPath || !out)
    throw new Error("usage: preflight <plan.json> <plan-sha256> <migration-dir> <media-verification.json> <report-out.json> [<extracted-checkpoint-root>]");
  const rawPlan = readFileSync(planPath);
  const plan = JSON.parse(rawPlan.toString("utf8")) as ArchivePlan;
  const media = JSON.parse(readFileSync(mediaPath, "utf8")) as { verifiedAssetKeys: string[] };
  const sources = checkpointRoot ? verifySourcePayloads(checkpointRoot, plan) : null;
  const identity = targetIdentityString(await verifyProductionTargetIdentity(repoRoot));
  const db = await createProductionReadOnlyD1(repoRoot, { timeoutMs: 60_000 });
  const report = await runArchivePreflight({ plan, rawPlan, approvedPlanSha256: planSha,
    sourceSnapshotSha256: sha256(readFileSync(path.join(migrationDir, "SOURCE_SNAPSHOT_MANIFEST.json"))),
    newSourceFingerprintSha256: recomputeNewSourceFingerprint(migrationDir),
    verifiedTargetIdentity: identity, recoveredAssetKeys: new Set(media.verifiedAssetKeys),
    ...(sources ? { verifiedSourceKeys: new Set(sources.verifiedSourceKeys) } : {}),
    expectedMigrations: readdirSync(path.join(repoRoot, "src/server/editorial/db/migrations"))
      .filter((f) => f.endsWith(".sql")).sort(),
    db });
  writeFileSync(out, JSON.stringify(report, null, 2) + "\n");
  const tally = (xs: { code: string }[]) => xs.reduce<Record<string, number>>((a, x) => ((a[x.code] = (a[x.code] ?? 0) + 1), a), {});
  process.stdout.write(canonicalJson({ ok: report.ok, schemaState: report.schemaState,
    sourceCheckpoint: sources ? { fileErrors: sources.fileErrors.length, verified: sources.verifiedSourceKeys.length,
      unverified: sources.unverified.length } : "NOT_SUPPLIED",
    destinationSnapshotSha256: report.destinationSnapshotSha256, blockers: tally(report.blockers),
    holds: tally(report.holds), findings: tally(report.findings), applyPrerequisites: report.applyPrerequisites }, 1) + "\n");
} else throw new Error("usage: preflight-cli.ts snapshot|preflight …");
