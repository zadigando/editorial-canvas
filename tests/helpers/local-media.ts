import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Miniflare } from "miniflare";
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";
import type { R2Bucket } from "../../src/server/editorial/db/r2-types.ts";
import { applyMigrations, loadMigrationsFromDisk } from "../../src/server/editorial/db/migrate.ts";

export type LocalMediaContext = {
  db: D1Database;
  bucket: R2Bucket;
  close(): Promise<void>;
};

const migrationsDir = new URL("../../src/server/editorial/db/migrations", import.meta.url).pathname;

/**
 * Real local D1 + R2 together — both Cloudflare's own local emulation (the
 * same engine `wrangler dev`/`wrangler d1`/`wrangler r2` use), run fully
 * offline — no login, no remote resource. Mirrors tests/helpers/local-d1.ts's
 * own rationale/shape exactly, extended with an R2 bucket for Slice 4A.
 * Ephemeral: a fresh, isolated pair per call, deleted on close().
 */
export async function withLocalMedia(
  options: { migrationFilter?: (filename: string) => boolean } = {},
): Promise<LocalMediaContext> {
  const persistDir = mkdtempSync(path.join(tmpdir(), "mm-editorial-media-"));
  const mf = new Miniflare({
    modules: true,
    cf: false,
    script: "export default { async fetch() { return new Response('local-media-harness'); } }",
    d1Databases: { DB: "mm-editorial-media-local" },
    d1Persist: persistDir,
    r2Buckets: { MEDIA: "mm-editorial-media-local" },
    r2Persist: persistDir,
  });
  const db = (await mf.getD1Database("DB")) as unknown as D1Database;
  const bucket = (await mf.getR2Bucket("MEDIA")) as unknown as R2Bucket;
  await applyMigrations(db, loadMigrationsFromDisk(migrationsDir)
    .filter((m) => options.migrationFilter?.(m.filename) ?? true));
  return {
    db,
    bucket,
    close: async () => {
      await mf.dispose();
      rmSync(persistDir, { recursive: true, force: true });
    },
  };
}
