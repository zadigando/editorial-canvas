import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";
import { applyMigrations, loadMigrationsFromDisk, splitSqlStatements } from "../src/server/editorial/db/migrate.ts";
import { withLocalMedia } from "./helpers/local-media.ts";

const migrationsDir = new URL("../src/server/editorial/db/migrations", import.meta.url).pathname;
const ARCHIVE = "0012_wordpress_public_archive.sql";
const NOW = "2026-09-24T21:00:00.000Z";
const H = "c".repeat(64);

// Byte hashes of 0001-0011 exactly as committed at 5ce9a655 (and as applied
// to production mm-editorial-production, d1_migrations 1-11).
const FROZEN: Record<string, string> = {
  "0001_init.sql": "19160ec3ac431222230da4d6b17583ca8adb5ea4acd35b116caa12d6643d99c4",
  "0002_media_foundation.sql": "75464ab57f734ad13bd6d4ba287ad773b3c1598185a583092efede8918da73c6",
  "0003_media_review_confirmations.sql": "a8060eab7b00c0a54f08bcd9137b0fce45aac6489b2b9d8543d3110557f2f721",
  "0004_organizations.sql": "7919357e82b49f86366b2be6041d1b98c5ffd858dbd56eb83652e2dafeceb7d5",
  "0005_cases.sql": "69005cf8013db14a127a72f705d61af87f5048880c1976cf080af899bb0c3e8f",
  "0006_home_case_curation.sql": "6ee8ada3027180b356c42beea00d392ef9945c2e1e9ee3285d97c306a5de4fe0",
  "0007_trash_lifecycle.sql": "1f769c5cb5723fbbc591e4f9e4c403f4c24eaf00b2e6986e73fde4415d84ddbd",
  "0008_permanent_delete.sql": "fa87b2594d53c514462c8e39121a9c8809960b50db3ad27de409f31ed54e0d17",
  "0009_events.sql": "01857d986b387b6aea7c2fc053075b1160dd89a370e5f1ac73057aee81655d14",
  "0010_organization_body.sql": "1b4db4454e8cb0de05e3bfacfa003073314b4328847e738100ce044ade4dd4d1",
  "0011_article_editorial_date.sql": "92d3d5d6f6f97957683280bb4c99677c8282222dbef0b191796c8d612eff244d",
};
const NEW_TABLES = ["wordpress_archive_assets", "wordpress_archive_checkpoint", "wordpress_archive_document_terms",
  "wordpress_archive_documents", "wordpress_archive_gate", "wordpress_archive_ledger", "wordpress_archive_terms",
  "wordpress_archive_url_sources", "wordpress_historical_pages"];

type MasterRow = { type: string; name: string; tbl_name: string; sql: string | null };
async function master(db: D1Database): Promise<MasterRow[]> {
  return (await db.prepare(`SELECT type, name, tbl_name, sql FROM sqlite_master
    WHERE substr(name, 1, 7) <> 'sqlite_' AND substr(name, 1, 4) <> '_cf_'
      AND name NOT IN ('_migrations', 'd1_migrations')
    ORDER BY type, name`).all<MasterRow>()).results;
}
async function allRows(db: D1Database, tables: string[]) {
  const out: Record<string, unknown[]> = {};
  for (const t of tables) out[t] = (await db.prepare(`SELECT * FROM "${t}" ORDER BY rowid`).all()).results;
  return out;
}
/** Representative existing content across every entity family 0001-0011 models. */
async function seedExistingContent(db: D1Database) {
  const run = (sql: string, ...values: unknown[]) => db.prepare(sql).bind(...values).run();
  await run("INSERT INTO articles (content_id,kind,created_at) VALUES ('art-1','release',?)", NOW);
  await run(`INSERT INTO article_drafts (content_id,version,kind,metadata_json,document_json,created_at,updated_at)
    VALUES ('art-1',3,'release','{}','{}',?,?)`, NOW, NOW);
  await run(`INSERT INTO article_revisions (revision_id,content_id,article_json,document_json,trace_json,binding_json,
    normalization_status,metadata_fingerprint,body_fingerprint,created_at) VALUES ('rev-1','art-1','{}','{}','{}','{}','complete',?,?,?)`, H, H, NOW);
  await run("INSERT INTO canonical_urls (canonical_path,content_id,is_primary,reserved_at) VALUES ('/releases/existente','art-1',1,?)", NOW);
  await run(`INSERT INTO article_publication_head (content_id,revision_id,assembly_id,published_at,editorial_date)
    VALUES ('art-1','rev-1','asm',?,'2026-09-01')`, NOW);
  await run("INSERT INTO organizations (content_id,created_at) VALUES ('org-1',?)", NOW);
  await run(`INSERT INTO organization_drafts (content_id,version,metadata_json,created_at,updated_at)
    VALUES ('org-1',2,'{}',?,?)`, NOW, NOW);
  await run("INSERT INTO organization_canonical_urls (canonical_path,content_id,is_primary,reserved_at) VALUES ('/clientes/org',  'org-1',1,?)", NOW);
  await run("INSERT INTO cases (content_id,created_at) VALUES ('case-1',?)", NOW);
  await run(`INSERT INTO case_drafts (content_id,version,metadata_json,document_json,created_at,updated_at)
    VALUES ('case-1',1,'{}','{}',?,?)`, NOW, NOW);
  await run("INSERT INTO case_canonical_urls (canonical_path,content_id,is_primary,reserved_at) VALUES ('/cases/caso','case-1',1,?)", NOW);
  await run("INSERT INTO events (content_id,created_at) VALUES ('evt-1',?)", NOW);
  await run(`INSERT INTO event_drafts (content_id,version,metadata_json,document_json,created_at,updated_at)
    VALUES ('evt-1',1,'{}','{}',?,?)`, NOW, NOW);
  await run(`INSERT INTO media_assets (media_id,object_key,content_hash,mime_type,byte_size,width,height,uploaded_by,created_at)
    VALUES ('native-image:x','native/x',?,'image/png',10,1,1,'editor',?)`, H, NOW);
}

test("0001-0011 are byte-identical to the applied production chain; 0012 only creates new objects", () => {
  for (const [file, hash] of Object.entries(FROZEN))
    assert.equal(createHash("sha256").update(readFileSync(path.join(migrationsDir, file))).digest("hex"), hash, file);
  const statements = splitSqlStatements(readFileSync(path.join(migrationsDir, ARCHIVE), "utf8"))
    .map((s) => s.replace(/^\s*--.*$/gm, "").trim()).filter(Boolean);
  assert.ok(statements.length > 20);
  for (const s of statements)
    assert.match(s, /^CREATE (TABLE|INDEX|UNIQUE INDEX|TRIGGER) IF NOT EXISTS /, s.slice(0, 80));
  // Trigger bodies never write: they only RAISE.
  for (const s of statements.filter((x) => x.startsWith("CREATE TRIGGER"))) {
    const body = s.slice(s.search(/\bBEGIN\b/));
    assert.doesNotMatch(body, /\b(INSERT|UPDATE|DELETE|REPLACE|ALTER|DROP)\b/, s.slice(0, 80));
  }
  // Exactly one trigger lands on a pre-existing table, and it is scoped to importer identities.
  const onExisting = statements.filter((s) => s.startsWith("CREATE TRIGGER") &&
    !NEW_TABLES.some((t) => new RegExp(`\\bON ${t}\\b`).test(s)));
  assert.equal(onExisting.length, 1);
  assert.match(onExisting[0]!, /BEFORE INSERT ON canonical_urls\s+WHEN NEW\.content_id LIKE 'wp-post:%'/);
  assert.ok(statements.every((s) => !/\bmedia_assets\b/.test(s)));
});

test("upgrading a populated 0001-0011 database preserves every row and object and equals a fresh 0012 schema", async () => {
  const upgraded = await withLocalMedia({ migrationFilter: (f) => f < ARCHIVE });
  const fresh = await withLocalMedia({ migrationFilter: (f) => f <= ARCHIVE });
  try {
    await seedExistingContent(upgraded.db);
    const beforeMaster = await master(upgraded.db);
    const existingTables = beforeMaster.filter((r) => r.type === "table").map((r) => r.name);
    const beforeRows = await allRows(upgraded.db, existingTables);
    const archive = loadMigrationsFromDisk(migrationsDir).filter((m) => m.filename === ARCHIVE);
    assert.deepEqual((await applyMigrations(upgraded.db, archive)).applied, [ARCHIVE]);
    const afterMaster = await master(upgraded.db);
    // Every pre-existing object is byte-for-byte the same definition.
    for (const row of beforeMaster)
      assert.deepEqual(afterMaster.find((r) => r.type === row.type && r.name === row.name), row, row.name);
    assert.deepEqual(await allRows(upgraded.db, existingTables), beforeRows);
    const added = afterMaster.filter((r) => !beforeMaster.some((b) => b.name === r.name));
    assert.deepEqual(added.filter((r) => r.type === "table").map((r) => r.name).sort(), NEW_TABLES);
    // Upgrade path and fresh install converge on the identical schema.
    assert.deepEqual(afterMaster, await master(fresh.db));
    // Applied once: the runner skips it, and even raw re-execution is a no-op.
    assert.deepEqual((await applyMigrations(upgraded.db, archive)).skipped, [ARCHIVE]);
    for (const s of splitSqlStatements(archive[0]!.sql)) await upgraded.db.prepare(s).run();
    assert.deepEqual(await master(upgraded.db), afterMaster);
    assert.deepEqual((await upgraded.db.prepare("PRAGMA foreign_key_check").all()).results, []);
    assert.equal((await upgraded.db.prepare("PRAGMA quick_check").first<{ quick_check: string }>())?.quick_check, "ok");
    // Native writes to the table carrying the new trigger are unaffected…
    await upgraded.db.prepare("INSERT INTO articles (content_id,kind,created_at) VALUES ('art-2','editorial',?)").bind(NOW).run();
    await upgraded.db.prepare("INSERT INTO canonical_urls (canonical_path,content_id,is_primary,reserved_at) VALUES ('/cases/caso','art-2',1,?)").bind(NOW).run();
    // …while an importer identity cannot take a path another entity owns.
    await upgraded.db.prepare("INSERT INTO articles (content_id,kind,created_at) VALUES ('wp-post:1','release',?)").bind(NOW).run();
    await assert.rejects(() => upgraded.db.prepare("INSERT INTO canonical_urls (canonical_path,content_id,is_primary,reserved_at) VALUES ('/clientes/org','wp-post:1',1,?)")
      .bind(NOW).run(), /conflicts with an existing canonical URL/);
  } finally { await upgraded.close(); await fresh.close(); }
});

test("0012 constraints: immutable archive rows, enforced JS quarantine, pinned append-only ledger", async () => {
  const ctx = await withLocalMedia();
  const run = (sql: string, ...values: unknown[]) => ctx.db.prepare(sql).bind(...values).run();
  try {
    const asset = (key: string, mime: string, disposition: string, objectKey = `wordpress-public-archive/sha256/${H}`) =>
      run(`INSERT INTO wordpress_archive_assets (asset_key,variant_role,source_url,original_filename,sha256,object_key,
        byte_size,mime_type,disposition,metadata_json,imported_at) VALUES (?,'direct','u','f',?,?,1,?,?,'{}',?)`,
        key, H, objectKey, mime, disposition, NOW);
    await asset("a1", "image/png", "renderable");
    await assert.rejects(() => asset("a2", "application/javascript", "quarantined"), /CHECK/);
    await assert.rejects(() => asset("a3", "application/pdf", "renderable"), /CHECK/);
    await assert.rejects(() => asset("a4", "image/png", "renderable", "native/elsewhere"), /CHECK/);
    await asset("a5", "application/octet-stream", "quarantined");
    await assert.rejects(() => run("UPDATE wordpress_archive_assets SET mime_type='image/gif' WHERE asset_key='a1'"), /immutable/);
    await assert.rejects(() => run("DELETE FROM wordpress_archive_assets"), /cannot be deleted/);
    await run(`INSERT INTO wordpress_archive_terms (taxonomy,wordpress_term_id,name,slug,source_url,source_count,
      source_fingerprint_sha256,metadata_json) VALUES ('category',1,'n','s','u',0,?,'{}')`, H);
    await assert.rejects(() => run("UPDATE wordpress_archive_terms SET name='x'"), /immutable/);
    await assert.rejects(() => run(`INSERT INTO wordpress_archive_documents (source_key,source_type,source_url,original_slug,
      extracted_at,source_fingerprint_sha256,snapshot_fingerprint_sha256,raw_rest_json,rendered_html,target_kind,imported_at)
      VALUES ('k','post','u','s',?,?,?,'{}','','historical-page',?)`, NOW, H, H, NOW), /CHECK/);
    const ledger = (op: string, position: number, result = "staged") => run(`INSERT INTO wordpress_archive_ledger
      (operation_id,source_key,plan_sha256,source_fingerprint_sha256,target_identity,phase,plan_position,result,
       result_fingerprint_sha256,occurred_at) VALUES (?,?,?,?,'target','MEDIA',?,?,?,?)`,
      op, op, H, H, position, result, H, NOW);
    await ledger("1".repeat(64), 0);
    await assert.rejects(() => ledger("2".repeat(64), 0), /UNIQUE/);
    await assert.rejects(() => ledger("3".repeat(64), 1, "published"), /CHECK/);
    await assert.rejects(() => run("UPDATE wordpress_archive_ledger SET result='reconciled'"), /append-only/);
    await assert.rejects(() => run("DELETE FROM wordpress_archive_ledger"), /append-only/);
  } finally { await ctx.close(); }
});
