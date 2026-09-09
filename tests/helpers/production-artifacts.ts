import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * `.output/public` is what Nitro/Cloudflare serves as static assets to the
 * browser — this is "the production client bundle" in the sense that
 * matters for a leak check: anything here is directly fetchable by anyone
 * who requests its URL, hashed filename or not. `.output/server` is the
 * opposite: Cloudflare Worker code that *runs* server-side and is never
 * itself served as a downloadable file, so text present only there (e.g.
 * inside an SSR chunk that composes a DEV-only page) is not a public
 * artifact leak — it's ordinary server source the client never receives.
 *
 * Deliberately walks the real directory tree instead of hardcoding a
 * chunk filename: Vite/Rollup's content hashes change on every build, so
 * a filename-based check would silently stop checking anything the
 * moment a hash changes.
 */
const CLIENT_ASSET_EXTENSIONS = new Set([".js", ".mjs", ".css", ".html"]);

function walk(dir: string, files: string[]): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) walk(full, files);
    else if (CLIENT_ASSET_EXTENSIONS.has(entry.slice(entry.lastIndexOf(".")))) files.push(full);
  }
  return files;
}

export type ProductionOutputDirs = { publicDir: string; serverDir: string };

/** Returns null (rather than throwing) when no build output exists yet — callers decide whether that's a skip or a failure. */
export function findProductionOutput(repoRoot: string): ProductionOutputDirs | null {
  const publicDir = join(repoRoot, ".output", "public");
  const serverDir = join(repoRoot, ".output", "server");
  try {
    statSync(publicDir);
  } catch {
    return null;
  }
  return { publicDir, serverDir };
}

/** Every matching-extension file under `dir` (recursively) that contains `needle`. */
export function findFilesContaining(dir: string, needle: string): string[] {
  return walk(dir, []).filter((file) => readFileSync(file, "utf8").includes(needle));
}

/** Every client-served (.js/.mjs/.css/.html) file under `.output/public` that contains `needle`. */
export function findClientFilesContaining(publicDir: string, needle: string): string[] {
  return findFilesContaining(publicDir, needle);
}
