#!/usr/bin/env -S node --experimental-strip-types
/**
 * Applies (or re-applies, safely) the versioned SQL migrations in
 * src/server/editorial/db/migrations/ against a local, persisted D1
 * database — real Cloudflare D1 semantics via `miniflare`, fully offline.
 * No login, no remote resource, no invented production database ID.
 *
 * Usage:
 *   node --experimental-strip-types tools/editorial-db/migrate-local.ts
 *   npm run db:migrate:local
 *
 * The database lives at .wrangler/mm-editorial-d1-local/ (already
 * gitignored via the repo's existing `.wrangler/` entry) so it survives
 * across separate invocations of this script and across `npm run dev`,
 * matching how `wrangler dev`'s own local D1 persistence works.
 *
 * See src/server/editorial/README.md for the full local D1 setup.
 */
import path from "node:path";
import { Miniflare } from "miniflare";
import { applyMigrations, loadMigrationsFromDisk } from "../../src/server/editorial/db/migrate.ts";

const repoRoot = new URL("../../", import.meta.url).pathname;
const persistDir = path.join(repoRoot, ".wrangler", "mm-editorial-d1-local");
const migrationsDir = path.join(repoRoot, "src/server/editorial/db/migrations");

const mf = new Miniflare({
  modules: true,
  script: "export default { async fetch() { return new Response('mm-editorial-db migrate'); } }",
  d1Databases: { DB: "mm-editorial-local" },
  d1Persist: persistDir,
});
try {
  const db = await mf.getD1Database("DB");
  const result = await applyMigrations(
    // The real D1Database and this file's D1Database are structurally
    // identical (see db/d1-types.ts) — no cast-worthy shape mismatch here,
    // just the usual local-binding-vs-hand-written-interface distinction.
    db as unknown as Parameters<typeof applyMigrations>[0],
    loadMigrationsFromDisk(migrationsDir),
  );
  if (result.applied.length) console.log("Applied:", result.applied.join(", "));
  else console.log("No pending migrations.");
  if (result.skipped.length) console.log("Already applied:", result.skipped.join(", "));
  console.log(`Database: ${persistDir}`);
} finally {
  await mf.dispose();
}
