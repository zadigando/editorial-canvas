/**
 * LOCAL logo preflight — runs before the client contacts production at all.
 * Reads each approved CREATE logo from the repository and proves (via the
 * shared verifyLogoBytes(): real byte sniffing, intrinsic dimensions, size,
 * SHA-256, canonical native media ID) that it is exactly the approved
 * asset. Any mismatch aborts the whole run before a single request is sent.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { CREATE_ROWS, type CreateRow } from "./manifest.ts";
import { verifyLogoBytes, type VerifiedLogo } from "./protocol.ts";

export const REPO_ROOT = path.resolve(new URL("../..", import.meta.url).pathname);

export type LocalAssetCheck =
  { ok: true; logos: Map<string, VerifiedLogo> } | { ok: false; problems: string[] };

export async function checkLocalAssets(
  repoRoot: string = REPO_ROOT,
  rows: readonly CreateRow[] = CREATE_ROWS,
): Promise<LocalAssetCheck> {
  const problems: string[] = [];
  const logos = new Map<string, VerifiedLogo>();
  for (const row of rows) {
    const absolute = path.resolve(repoRoot, row.logo.sourcePath);
    if (!absolute.startsWith(repoRoot + path.sep)) {
      problems.push(`${row.sourceBrandId}: logo path escapes the repository.`);
      continue;
    }
    if (!existsSync(absolute) || !statSync(absolute).isFile()) {
      problems.push(`${row.sourceBrandId}: ${row.logo.sourcePath} does not exist.`);
      continue;
    }
    const result = await verifyLogoBytes(row, new Uint8Array(readFileSync(absolute)));
    if (!result.ok) problems.push(result.reason);
    else logos.set(row.sourceBrandId, result.logo);
  }
  return problems.length ? { ok: false, problems } : { ok: true, logos };
}
