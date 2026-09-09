import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { D1Database } from "./d1-types.ts";

export type MigrationFile = { filename: string; sql: string };

/**
 * Loads `.sql` files from a migrations directory in lexical filename order
 * (hence the `NNNN_name.sql` convention). Filesystem access only — never
 * called from the actual server/request path, only from local dev/test
 * tooling that already runs under Node (see tools/editorial-db/migrate-local.ts
 * and tests/helpers/local-d1.ts).
 */
export function loadMigrationsFromDisk(dir: string): MigrationFile[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((filename) => ({ filename, sql: readFileSync(path.join(dir, filename), "utf8") }));
}

/**
 * Splits a `.sql` file into individual statements. A naive split on `;`
 * breaks on trigger bodies (`BEGIN ... END;`), which legitimately contain
 * their own internal semicolons — D1's own `exec()` has exactly this
 * limitation (confirmed against the real local D1 emulation: it fails with
 * "incomplete input" on multi-statement text once a trigger is involved).
 * This tracks BEGIN/END nesting so a trigger body is kept as one statement
 * and applied via individual prepare().run() calls instead of exec().
 */
export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = "";
  let depth = 0;
  for (const rawLine of sql.split("\n")) {
    const withoutComment = rawLine.replace(/--.*$/, "");
    if (!withoutComment.trim() && !current.trim()) continue;
    current += (current ? "\n" : "") + rawLine;
    const begins = withoutComment.match(/\bBEGIN\b/gi)?.length ?? 0;
    const ends = withoutComment.match(/\bEND\b/gi)?.length ?? 0;
    depth += begins - ends;
    if (depth <= 0 && /;\s*$/.test(withoutComment.trimEnd())) {
      const trimmed = current.trim();
      if (trimmed) statements.push(trimmed);
      current = "";
      depth = 0;
    }
  }
  const trailing = current.trim();
  if (trailing) statements.push(trailing);
  return statements;
}

export type MigrationRunResult = { applied: string[]; skipped: string[] };

/**
 * Applies pending migrations, in order, tracked by filename in `_migrations`
 * — safe to run repeatedly (already-applied files are skipped). Filesystem-
 * agnostic: takes already-loaded SQL text, not a directory, so the same
 * function works against any D1Database-shaped binding regardless of how
 * its caller obtained the migration text (disk in dev/tests today; a bundled
 * asset would work identically without changing this function).
 */
export async function applyMigrations(
  db: D1Database,
  migrations: MigrationFile[],
): Promise<MigrationRunResult> {
  await db.exec(
    "CREATE TABLE IF NOT EXISTS _migrations (filename TEXT PRIMARY KEY, applied_at TEXT NOT NULL)",
  );
  const already = new Set(
    (await db.prepare("SELECT filename FROM _migrations").all<{ filename: string }>()).results.map(
      (row) => row.filename,
    ),
  );
  const applied: string[] = [];
  const skipped: string[] = [];
  for (const migration of migrations) {
    if (already.has(migration.filename)) {
      skipped.push(migration.filename);
      continue;
    }
    for (const statement of splitSqlStatements(migration.sql)) {
      await db.prepare(statement).run();
    }
    await db
      .prepare("INSERT INTO _migrations (filename, applied_at) VALUES (?, ?)")
      .bind(migration.filename, new Date().toISOString())
      .run();
    applied.push(migration.filename);
  }
  return { applied, skipped };
}
