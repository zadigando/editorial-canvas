/**
 * PRODUCTION-ONLY target guards for the Phase 2A Organization importer.
 * There is deliberately no override for any of these values — no CLI
 * database-name/bucket flag, no staging variant. The local client refuses to
 * contact anything until the tracked wrangler.jsonc next to this file names
 * exactly these bindings, and the Worker URL names exactly this Worker.
 */
import { readFileSync } from "node:fs";

export const IMPORT_WORKER_NAME = "mm-editorial-organization-import-once";
/** The real application Worker — this importer must never be it. */
export const FORBIDDEN_WORKER_NAME = "mm-editorial";
export const PRODUCTION_ACCOUNT_ID = "7c8a4be2dabda94421a2b5c324182209";
export const PRODUCTION_D1_DATABASE_NAME = "mm-editorial-production";
export const PRODUCTION_D1_DATABASE_ID = "2b7740a3-4e23-478c-bedb-e59b66ee186e";
export const PRODUCTION_R2_BUCKET_NAME = "mm-editorial-production-media";

export const WRANGLER_CONFIG_URL = new URL("./wrangler.jsonc", import.meta.url);

export type ImportWorkerConfig = {
  name?: unknown;
  main?: unknown;
  account_id?: unknown;
  workers_dev?: unknown;
  routes?: unknown;
  route?: unknown;
  triggers?: unknown;
  migrations?: unknown;
  vars?: unknown;
  env?: unknown;
  kv_namespaces?: unknown;
  d1_databases?: { binding?: unknown; database_name?: unknown; database_id?: unknown }[];
  r2_buckets?: { binding?: unknown; bucket_name?: unknown }[];
};

/** Same minimal JSONC handling the release-import one-shot tests use: line
 * comments and trailing commas only (the tracked file uses nothing else). */
export function parseJsonc(raw: string): unknown {
  const stripped = raw.replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1");
  return JSON.parse(stripped);
}

/** Returns every reason the config is not EXACTLY the approved production
 * shape — an empty array means it is. */
export function productionConfigProblems(config: ImportWorkerConfig): string[] {
  const problems: string[] = [];
  if (config.name !== IMPORT_WORKER_NAME)
    problems.push(
      `Worker name must be "${IMPORT_WORKER_NAME}" (got ${JSON.stringify(config.name)}).`,
    );
  if (config.name === FORBIDDEN_WORKER_NAME)
    problems.push(`Refusing: "${FORBIDDEN_WORKER_NAME}" is the real application Worker.`);
  if (config.main !== "worker.ts") problems.push(`main must be "worker.ts".`);
  if (config.account_id !== PRODUCTION_ACCOUNT_ID)
    problems.push(`account_id must be ${PRODUCTION_ACCOUNT_ID}.`);
  if (config.workers_dev !== true) problems.push("workers_dev must be true (no custom domain).");
  for (const key of ["routes", "route", "triggers", "migrations", "vars", "env", "kv_namespaces"])
    if (config[key as keyof ImportWorkerConfig] !== undefined)
      problems.push(`"${key}" must not be configured on the temporary Worker.`);
  const d1 = config.d1_databases;
  if (
    !Array.isArray(d1) ||
    d1.length !== 1 ||
    d1[0]?.binding !== "EDITORIAL_DB" ||
    d1[0]?.database_name !== PRODUCTION_D1_DATABASE_NAME ||
    d1[0]?.database_id !== PRODUCTION_D1_DATABASE_ID
  )
    problems.push(
      `d1_databases must be exactly [EDITORIAL_DB -> ${PRODUCTION_D1_DATABASE_NAME} (${PRODUCTION_D1_DATABASE_ID})].`,
    );
  const r2 = config.r2_buckets;
  if (
    !Array.isArray(r2) ||
    r2.length !== 1 ||
    r2[0]?.binding !== "EDITORIAL_MEDIA" ||
    r2[0]?.bucket_name !== PRODUCTION_R2_BUCKET_NAME
  )
    problems.push(`r2_buckets must be exactly [EDITORIAL_MEDIA -> ${PRODUCTION_R2_BUCKET_NAME}].`);
  return problems;
}

export function readTrackedWorkerConfig(url: URL = WRANGLER_CONFIG_URL): ImportWorkerConfig {
  return parseJsonc(readFileSync(url, "utf8")) as ImportWorkerConfig;
}

/** The operator must point the client at THIS temporary Worker's
 * workers.dev hostname over HTTPS — never the real `mm-editorial` Worker,
 * a custom domain, or a path/query/credential-bearing URL. */
export function workerUrlProblem(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "Worker URL is not a valid URL.";
  }
  if (url.protocol !== "https:") return "Worker URL must use https.";
  if (url.username || url.password) return "Worker URL must not carry credentials.";
  if ((url.pathname !== "/" && url.pathname !== "") || url.search || url.hash)
    return "Worker URL must be the bare origin (no path, query or fragment).";
  const labels = url.hostname.split(".");
  if (
    labels.length !== 4 ||
    labels[0] !== IMPORT_WORKER_NAME ||
    !labels[1] ||
    labels[2] !== "workers" ||
    labels[3] !== "dev"
  )
    return `Worker URL host must be ${IMPORT_WORKER_NAME}.<subdomain>.workers.dev.`;
  return null;
}
