/** Establishes the production target identity READ-ONLY: the two local
 * Wrangler configs must agree with each other, and Cloudflare itself (d1
 * info, r2 bucket info, deployments list — all read-only) must confirm the
 * D1 UUID, the R2 bucket and the Worker on the pinned account. Any
 * disagreement throws; the plan's own target string is never trusted. */
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  execFileProcessRunner, PRODUCTION_ACCOUNT_ID, PRODUCTION_D1_CONFIG_PATH,
  type ProcessRunner,
} from "../release-import/wrangler-d1-readonly.ts";

export const PRODUCTION_WORKER_CONFIG_PATH = ".wrangler/production.jsonc";

type D1Binding = { binding: string; database_name: string; database_id: string };
type WorkerConfig = { name: string; d1_databases?: D1Binding[];
  r2_buckets?: { binding: string; bucket_name: string }[] };

const readJsonc = (file: string): unknown =>
  JSON.parse(readFileSync(file, "utf8").replace(/^\s*\/\/.*$/gm, ""));

export type TargetIdentity = { accountId: string; d1Name: string; d1Uuid: string; d1Binding: string;
  r2Bucket: string; r2Binding: string; worker: string; workerActiveVersion: string | null };

export function targetIdentityString(t: TargetIdentity): string {
  return `cloudflare-account=${t.accountId};d1=${t.d1Name}/${t.d1Uuid};d1-binding=${t.d1Binding};` +
    `r2=${t.r2Bucket};r2-binding=${t.r2Binding};worker=${t.worker}`;
}

export async function verifyProductionTargetIdentity(repoRoot: string,
  runner: ProcessRunner = execFileProcessRunner): Promise<TargetIdentity> {
  const worker = readJsonc(path.join(repoRoot, PRODUCTION_WORKER_CONFIG_PATH)) as WorkerConfig;
  const d1Only = readJsonc(path.join(repoRoot, PRODUCTION_D1_CONFIG_PATH)) as WorkerConfig;
  const [db] = worker.d1_databases ?? [];
  const [dbOnly] = d1Only.d1_databases ?? [];
  const [bucket] = worker.r2_buckets ?? [];
  if (!db || !dbOnly || !bucket || worker.d1_databases!.length !== 1 || worker.r2_buckets!.length !== 1)
    throw new Error("Production configs must declare exactly one D1 and one R2 binding");
  if (db.database_id !== dbOnly.database_id || db.database_name !== dbOnly.database_name ||
      db.binding !== dbOnly.binding)
    throw new Error("production.jsonc and production-d1.jsonc disagree on the D1 target");
  const wrangler = path.join(repoRoot, "node_modules", ".bin", "wrangler");
  const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: PRODUCTION_ACCOUNT_ID };
  const run = async (args: string[]) =>
    JSON.parse((await runner(wrangler, args, { timeoutMs: 60_000, env })).stdout) as unknown;
  const info = await run(["d1", "info", db.database_name, "--json",
    "--config", path.join(repoRoot, PRODUCTION_D1_CONFIG_PATH)]) as
    { uuid?: string; name?: string; read_replication?: { mode?: string } };
  if (info.uuid !== db.database_id || info.name !== db.database_name)
    throw new Error("Cloudflare D1 identity differs from the configured database");
  // Ledger read-back after each write must see that write.
  if (info.read_replication?.mode !== "disabled")
    throw new Error("D1 read replication must be disabled for read-after-write verification");
  const r2 = await run(["r2", "bucket", "info", bucket.bucket_name, "--json"]) as { name?: string };
  if (r2.name !== bucket.bucket_name) throw new Error("Cloudflare R2 bucket identity differs");
  const deployments = await run(["deployments", "list", "--name", worker.name, "--json"]) as
    { versions?: { version_id?: string }[] }[];
  if (!Array.isArray(deployments) || !deployments.length) throw new Error(`Worker ${worker.name} not found`);
  return { accountId: PRODUCTION_ACCOUNT_ID, d1Name: db.database_name, d1Uuid: db.database_id,
    d1Binding: db.binding, r2Bucket: bucket.bucket_name, r2Binding: bucket.binding, worker: worker.name,
    workerActiveVersion: deployments.at(-1)?.versions?.[0]?.version_id ?? null };
}
