/** Verifies the frozen WordPress source checkpoint (the recovered
 * `MM_Editorial_Recovered_Public_Checkpoint_*.tar`, extracted OUTSIDE the
 * repository) against the plan it must feed:
 *   1. every file listed in SOURCE_SNAPSHOT_MANIFEST.json matches its SHA-256;
 *   2. every post/page/category/tag payload re-hashes (sorted-key compact
 *      JSON, as the recovery builder wrote it) to its operation's
 *      source_fingerprint_sha256.
 * Returns the source keys whose payload is present AND verified. Anything
 * else is absent — never assumed. */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { ArchivePlan } from "./core.ts";

/** Operations whose apply needs the exact source payload. */
export const PAYLOAD_OPERATIONS: ReadonlySet<string> = new Set(["CREATE", "HISTORICAL_PAGE_IMPORT", "RECONCILE_EXACT"]);

const sha = (x: string | Uint8Array) => createHash("sha256").update(x).digest("hex");
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, val: unknown) =>
    val && typeof val === "object" && !Array.isArray(val)
      ? Object.fromEntries(Object.entries(val as Record<string, unknown>)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : val);

const SOURCES: readonly [file: string, keyPrefix: string][] = [
  ["source/wordpress-posts.json", "wordpress:post:"],
  ["source/wordpress-pages.json", "wordpress:page:"],
  ["source/wordpress-categories.json", "wordpress:category:"],
  ["source/wordpress-tags.json", "wordpress:tag:"],
];

export type SourcePayload = { id: number } & Record<string, unknown>;

/** Loads every post/page/term payload after checking each manifest-listed
 * source file's SHA-256. `root` is the directory that CONTAINS `migration/`
 * (tar paths are `migration/source/...`). */
export function loadSourcePayloads(root: string) {
  const migration = path.join(root, "migration");
  const manifestBytes = readFileSync(path.join(migration, "SOURCE_SNAPSHOT_MANIFEST.json"));
  const manifest = JSON.parse(manifestBytes.toString("utf8")) as { source_files: { path: string; sha256: string }[] };
  const fileErrors: string[] = [];
  for (const f of manifest.source_files) {
    const file = path.join(root, f.path);
    if (!existsSync(file)) fileErrors.push(`MISSING:${f.path}`);
    else if (sha(readFileSync(file)) !== f.sha256) fileErrors.push(`SHA_MISMATCH:${f.path}`);
  }
  const payloads = new Map<string, { payload: SourcePayload; fingerprint: string }>();
  for (const [file, prefix] of SOURCES) {
    const full = path.join(migration, file);
    if (!existsSync(full)) continue;
    for (const row of JSON.parse(readFileSync(full, "utf8")) as SourcePayload[])
      payloads.set(`${prefix}${row.id}`, { payload: row, fingerprint: sha(canonical(row)) });
  }
  return { manifestSha256: sha(manifestBytes), fileErrors, payloads };
}

export function verifySourcePayloads(root: string, plan: ArchivePlan) {
  const { fileErrors, payloads } = loadSourcePayloads(root);
  const verifiedSourceKeys: string[] = [];
  const unverified: string[] = [];
  for (const op of plan.operations) {
    if (!PAYLOAD_OPERATIONS.has(op.operation)) continue;
    if (payloads.get(op.source_key)?.fingerprint === op.source_fingerprint_sha256 && !fileErrors.length)
      verifiedSourceKeys.push(op.source_key);
    else unverified.push(op.source_key);
  }
  return { fileErrors, verifiedSourceKeys, unverified };
}

/** Recomputes the recovered source fingerprint exactly as the recovery
 * builder did (sorted-key compact JSON), from the frozen manifest and the
 * 1,938-row media ledger — independent of the plan's own claim. */
export function recomputeNewSourceFingerprint(migrationDir: string): string {
  const manifestBytes = readFileSync(path.join(migrationDir, "SOURCE_SNAPSHOT_MANIFEST.json"));
  const manifest = JSON.parse(manifestBytes.toString("utf8")) as { source_package_fingerprint_sha256: string };
  const ledger = (JSON.parse(readFileSync(path.join(migrationDir, "reports/MEDIA_RECOVERY_LEDGER.json"), "utf8")) as
    { results: Record<string, { identity: string; url: string; result: string; sha256?: string; byte_size?: number }> }).results;
  const rows = Object.values(ledger).sort((a, b) => (a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0))
    .map((x) => ({ identity: x.identity, url: x.url, status: x.result,
      sha256: x.result === "DOWNLOADED" ? x.sha256 ?? null : null,
      byte_size: x.result === "DOWNLOADED" ? x.byte_size ?? null : null }));
  return sha(canonical({ recovered_source_fingerprint: manifest.source_package_fingerprint_sha256,
    frozen_manifest_sha256: sha(manifestBytes), media_results: rows }));
}
