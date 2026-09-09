import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Miniflare } from "miniflare";
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";
import {
  applyMigrations,
  loadMigrationsFromDisk,
  type MigrationRunResult,
} from "../../src/server/editorial/db/migrate.ts";

/**
 * Real local D1, not a fake. `miniflare` is Cloudflare's own local D1
 * emulator (the same engine `wrangler dev`/`wrangler d1` use under the
 * hood), run fully offline — no login, no remote resource, no invented
 * production database ID (`d1Databases` below is a purely local binding
 * name/ID pair meaningful only inside this Miniflare instance).
 *
 * `miniflare` is a devDependency used ONLY from this file (tests/**) and
 * from tools/editorial-db/migrate-local.ts (a standalone CLI script, never
 * part of the Vite/Nitro build graph) — never from src/**, so it can never
 * reach the production Cloudflare Worker bundle. src/server/editorial/**
 * is written against the plain D1Database shape in db/d1-types.ts and does
 * not know or care that miniflare exists.
 *
 * Persistence: `d1Persist` points at a real directory on disk, so data
 * genuinely survives closing and recreating this context — required for
 * the restart-persistence tests. `withPersistedLocalD1` (fixed, named
 * directory under a repo-local, gitignored path) is for tests that must
 * prove exactly that; `withEphemeralLocalD1` (fresh temp directory per
 * call, deleted on close) is for tests that only need isolation from each
 * other, not restart proof.
 */
export type LocalD1Context = {
  db: D1Database;
  migrations: MigrationRunResult;
  close(): Promise<void>;
};

const migrationsDir = new URL("../../src/server/editorial/db/migrations", import.meta.url).pathname;

async function open(persistDir: string): Promise<Omit<LocalD1Context, "migrations">> {
  const mf = new Miniflare({
    modules: true,
    // Disable Miniflare's optional remote cf.json lookup: tests are offline.
    cf: false,
    script: "export default { async fetch() { return new Response('local-d1-harness'); } }",
    d1Databases: { DB: "mm-editorial-local" },
    d1Persist: persistDir,
  });
  const db = (await mf.getD1Database("DB")) as unknown as D1Database;
  return { db, close: () => mf.dispose() };
}

/** Fresh, isolated, ephemeral database — deleted on close(). No cross-test leakage. */
export async function withEphemeralLocalD1(): Promise<LocalD1Context> {
  const persistDir = mkdtempSync(path.join(tmpdir(), "mm-editorial-d1-"));
  const { db, close } = await open(persistDir);
  const migrations = await applyMigrations(db, loadMigrationsFromDisk(migrationsDir));
  return {
    db,
    migrations,
    close: async () => {
      await close();
      rmSync(persistDir, { recursive: true, force: true });
    },
  };
}

/**
 * Opens (or reopens) a database at a caller-chosen, stable directory —
 * for proving data survives closing and recreating the persistence
 * context. Callers are responsible for deleting `persistDir` themselves
 * once done (typically in test setup, not teardown, so a failed run's
 * database is left inspectable rather than silently deleted).
 */
export async function withPersistedLocalD1(persistDir: string): Promise<LocalD1Context> {
  mkdirSync(persistDir, { recursive: true });
  const { db, close } = await open(persistDir);
  const migrations = await applyMigrations(db, loadMigrationsFromDisk(migrationsDir));
  return { db, migrations, close };
}
