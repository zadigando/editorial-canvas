import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { D1Database, D1PreparedStatement } from "../src/server/editorial/db/d1-types.ts";
import type { R2Bucket } from "../src/server/editorial/db/r2-types.ts";
import { withLocalMedia } from "./helpers/local-media.ts";
import { assertReadOnlySql, type ProcessRunner } from "../tools/release-import/wrangler-d1-readonly.ts";
import { applyOne } from "../tools/wordpress-public-archive/apply-one.ts";
import {
  createArchiveMediaSource, dryRunArchiveApply, executionQueue, installArchiveGate, runArchiveApply,
  summarizeArchive, validateMaxOperations, withStatementLimits,
} from "../tools/wordpress-public-archive/apply-driver.ts";
import { parseArgs } from "../tools/wordpress-public-archive/apply-cli.ts";
import { PLAN_SCHEMA, sha256, type ArchiveOperation, type ArchivePlan } from "../tools/wordpress-public-archive/core.ts";
import { readDestinationSnapshot } from "../tools/wordpress-public-archive/destination-snapshot.ts";
import { verifyProductionTargetIdentity } from "../tools/wordpress-public-archive/target-identity.ts";

const NOW = "2026-09-25T10:00:00.000Z";
const ACCOUNT = "7c8a4be2dabda94421a2b5c324182209";
const D1_UUID = "2b7740a3-4e23-478c-bedb-e59b66ee186e";
const TARGET = `cloudflare-account=${ACCOUNT};d1=mm-editorial-production/${D1_UUID};d1-binding=EDITORIAL_DB;` +
  "r2=mm-editorial-production-media;r2-binding=EDITORIAL_MEDIA;worker=mm-editorial";
const SRC = "d".repeat(64), NEW_SRC = "e".repeat(64);
const MIGRATIONS = ["0001_init.sql", "0002_media_foundation.sql", "0003_media_review_confirmations.sql",
  "0004_organizations.sql", "0005_cases.sql", "0006_home_case_curation.sql", "0007_trash_lifecycle.sql",
  "0008_permanent_delete.sql", "0009_events.sql", "0010_organization_body.sql",
  "0011_article_editorial_date.sql", "0012_wordpress_public_archive.sql"];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL4/gAAAABJRU5ErkJggg==", "base64");
const JS = Buffer.from("alert('historical');");

const canonical = (value: unknown): string => JSON.stringify(value, (_k, v: unknown) => v && typeof v === "object" && !Array.isArray(v)
  ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v);
function op(key: string, action: string, payload: unknown, other: Record<string, unknown> = {}): ArchiveOperation {
  const fp = sha256(canonical(payload));
  return { operation_id: sha256(`${key}\n${action}\n${fp}`), source_key: key, operation: action, source_fingerprint_sha256: fp, ...other };
}
const post = (id: number, slug: string, categories: number[], tags: number[]) => ({ id, type: "post", slug,
  link: `https://mmeditorial.com.br/${slug}/`, date: "2015-05-13T08:00:00", date_gmt: "2015-05-13T11:00:00",
  modified_gmt: "2016-03-17T11:00:00", title: { rendered: `Post ${id}` }, excerpt: { rendered: "" },
  content: { rendered: `<p>Histórico ${id}</p><script>x()</script>` }, categories, tags, author: 2, featured_media: 0 });
const category = { id: 76, name: "Cliente", slug: "cliente", link: "https://mmeditorial.com.br/category/cliente/", count: 2 };
const tag = { id: 5, name: "Antiga", slug: "antiga", link: "https://mmeditorial.com.br/tag/antiga/", count: 1 };
const page = { id: 41, type: "page", slug: "historia", link: "https://mmeditorial.com.br/historia/",
  date_gmt: "2017-03-01T12:00:00", modified_gmt: "2020-02-01T12:00:00", content: { rendered: "<table><tr><td>Arquivo</td></tr></table>" } };
const postA = post(31, "historico-a", [76], [5]);
const postB = post(32, "legacy-release", [76], []);

function operations() {
  const asset = (key: string, file: string, bytes: Buffer, mime: string, action: string) => op(key, action,
    { identity: key, sha256: sha256(bytes) }, { phase: "MEDIA", wordpress_attachment_id: null, variant_role: "direct",
      url: `https://mmeditorial.com.br/wp-content/uploads/${file}`, filename: file, path: `migration/media/${file}`,
      sha256: sha256(bytes), byte_size: bytes.length, width: mime === "image/png" ? 1 : null, height: mime === "image/png" ? 1 : null, mime_type: mime });
  const doc = { referenced_media_urls: [], referenced_asset_source_keys: [], failed_asset_source_keys: [], unresolved_media_urls: [],
    source_access_pending_featured_media_id: null, extracted_at: NOW };
  return {
    media: asset("wordpress:direct:png", "x.png", PNG, "image/png", "MEDIA_UPLOAD"),
    js: asset("wordpress:direct:js", "old.js", JS, "application/javascript", "ASSET_ARCHIVE"),
    missing: op("wordpress:media:13091", "SOURCE_MISSING", { id: 13091 }, { phase: "MEDIA", path: "migration/media/x.png", sha256: sha256(PNG), byte_size: PNG.length }),
    cat: op("wordpress:category:76", "CREATE", category, { phase: "TAXONOMY", entity: "taxonomy", taxonomy: "category", wordpress_term_id: 76 }),
    tag: op("wordpress:tag:5", "CREATE", tag, { phase: "TAXONOMY", entity: "taxonomy", taxonomy: "post_tag", wordpress_term_id: 5 }),
    create: op("wordpress:post:31", "CREATE", postA, { phase: "DOCUMENT", entity: "release", target_id: "wp-post:31",
      revision_id: "wp-revision:31:abc", target_path: "/releases/historico-a", plain_title: "Post 31", ...doc }),
    reconcile: op("wordpress:post:32", "RECONCILE_EXACT", postB, { phase: "DOCUMENT", entity: "release",
      target_id: "release-import:current", target_path: "/releases/legacy-release", expected_head_revision_id: "rev-current",
      expected_draft_version: 3, source_url: postB.link, slug: postB.slug, ...doc }),
    likely: op("wordpress:post:33", "REVIEW_LIKELY", { id: 33 }, { phase: "DOCUMENT", review_recommendation: "SAME_CONTENT" }),
    folio: op("wordpress:portfolio:https://mmeditorial.com.br/portfolio_page/kart/", "REVIEW_AMBIGUOUS", { u: 1 }, { phase: "PORTFOLIO" }),
    page: op("wordpress:page:41", "HISTORICAL_PAGE_IMPORT", page, { phase: "HISTORICAL", target_id: "wp-page:41",
      target_path: "/arquivo/wordpress/pagina/41", title: "História", ...doc }),
    author: op("wordpress:author:2", "NO_OP", { id: 2 }, { phase: "PROVENANCE" }),
    pending: op("wordpress:media:nonpublic-declared-gap", "SOURCE_ACCESS_PENDING", { count: 153 }, { phase: "ACCESS" }),
  };
}
type Ops = ReturnType<typeof operations>;
function buildPlan(destination: string, ops: Ops, schema = PLAN_SCHEMA, order?: ArchiveOperation[]) {
  const plan: ArchivePlan = { schema, source_snapshot_manifest_sha256: SRC, new_source_fingerprint_sha256: NEW_SRC,
    destination_snapshot_sha256: destination, target_identity: TARGET,
    operations: order ?? [ops.media, ops.js, ops.missing, ops.cat, ops.tag, ops.create, ops.reconcile, ops.likely,
      ops.folio, ops.page, ops.author, ops.pending] };
  const bytes = Buffer.from(JSON.stringify(plan, null, 2) + "\n");
  return { plan, bytes, sha: sha256(bytes) };
}

/** Minimal ustar writer, for media parts that live outside the repository. */
function tarOf(members: [string, Buffer][]): Buffer {
  const blocks: Buffer[] = [];
  for (const [name, body] of members) {
    const h = Buffer.alloc(512);
    h.write(name, 0); h.write("0000644\0", 100); h.write("0000000\0", 108); h.write("0000000\0", 116);
    h.write(body.length.toString(8).padStart(11, "0") + "\0", 124); h.write("00000000000\0", 136); h.write("0", 156);
    h.write("ustar\0", 257); h.write("00", 263); h.fill(" ", 148, 156);
    let sum = 0; for (const b of h) sum += b; h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
    blocks.push(h, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  return Buffer.concat([...blocks, Buffer.alloc(1024)]);
}
function mediaFixture() {
  const dir = mkdtempSync(path.join(tmpdir(), "mm-archive-media-"));
  const tar = tarOf([["migration/media/x.png", PNG], ["migration/media/old.js", JS]]);
  writeFileSync(path.join(dir, "part-001.tar"), tar);
  return { dir, manifest: { parts: [{ filename: "part-001.tar", sha256: sha256(tar) }] } };
}

function readOnly(db: D1Database): D1Database {
  return { prepare: (sql) => { assertReadOnlySql(sql); return db.prepare(sql); },
    batch: async () => { throw new Error("read-only handle: batch attempted"); },
    exec: async () => { throw new Error("read-only handle: exec attempted"); } };
}

async function setup(options: { d1Migrations?: string[] } = {}) {
  const ctx = await withLocalMedia();
  await ctx.db.exec("DROP TABLE _migrations");
  await ctx.db.exec("CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TEXT)");
  for (const name of options.d1Migrations ?? MIGRATIONS)
    await ctx.db.prepare("INSERT INTO d1_migrations (name, applied_at) VALUES (?, ?)").bind(name, NOW).run();
  // The approved CMS Release the exact match must never modify.
  const run = (sql: string, ...v: unknown[]) => ctx.db.prepare(sql).bind(...v).run();
  await run("INSERT INTO articles (content_id,kind,created_at) VALUES ('release-import:current','release',?)", NOW);
  await run(`INSERT INTO article_drafts (content_id,version,kind,metadata_json,document_json,created_at,updated_at)
    VALUES ('release-import:current',3,'release','{"title":"Richer CMS title"}','{"version":2,"blocks":[]}',?,?)`, NOW, NOW);
  await run(`INSERT INTO article_revisions (revision_id,content_id,article_json,document_json,trace_json,binding_json,
    normalization_status,metadata_fingerprint,body_fingerprint,created_at)
    VALUES ('rev-current','release-import:current','{"title":"Richer CMS title"}','{}','{}','{}','complete',?,?,?)`, SRC, SRC, NOW);
  await run("INSERT INTO canonical_urls (canonical_path,content_id,is_primary,reserved_at) VALUES ('/releases/legacy-release','release-import:current',1,?)", NOW);
  await run(`INSERT INTO article_publication_head (content_id,revision_id,assembly_id,published_at,editorial_date)
    VALUES ('release-import:current','rev-current','asm',?,'2026-09-01')`, NOW);
  const writes = { batches: 0 };
  const writeDb: D1Database = { prepare: (sql) => ctx.db.prepare(sql), exec: (sql) => ctx.db.exec(sql),
    batch: async <T>(s: D1PreparedStatement[]) => { writes.batches++; return ctx.db.batch<T>(s); } };
  const readDb = readOnly(ctx.db);
  const ops = operations();
  const { plan, bytes, sha } = buildPlan((await readDestinationSnapshot(readDb)).sha256, ops);
  const media = mediaFixture();
  const assetBytes = createArchiveMediaSource(media.dir, media.manifest);
  const payloads = new Map([[ops.cat, category], [ops.tag, tag], [ops.create, postA], [ops.reconcile, postB], [ops.page, page]]
    .map(([o, p]) => [(o as ArchiveOperation).source_key, { payload: p, fingerprint: sha256(canonical(p)) }] as const));
  const inputs = (over: Record<string, unknown> = {}) => ({ planBytes: bytes as Uint8Array, confirmPlanSha256: sha,
    verifyTargetIdentity: async () => TARGET, readDb, sourceManifestSha256: SRC, newSourceFingerprintSha256: NEW_SRC,
    sourcePayload: (k: string) => payloads.get(k), assetBytes, expectedMigrations: MIGRATIONS, maxOperations: 50, ...over });
  const applyInputs = (over: Record<string, unknown> = {}) => ({ ...inputs(over), writeDb, r2: ctx.bucket as R2Bucket,
    assetBytes, now: () => NOW, resumeCommand: "apply-cli.ts apply …same flags…", ...over });
  const count = async (table: string, where = "1=1") =>
    (await ctx.db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).first<{ n: number }>())?.n ?? -1;
  const installGate = () => installArchiveGate({ ...inputs(), writeDb, now: () => NOW });
  return { ctx, ops, plan, bytes, sha, readDb, writeDb, writes, inputs, applyInputs, count, installGate, payloads,
    close: async () => { await ctx.close(); rmSync(media.dir, { recursive: true, force: true }); } };
}
const ids = (xs: { operationId?: string; operation_id?: string }[]) => xs.map((x) => x.operationId ?? x.operation_id);

test("refuses before any write: token, v1 plan, account, D1, R2, source, destination drift", async () => {
  const s = await setup();
  try {
    assert.equal((await s.installGate()).status, "ok");
    const gateBatches = s.writes.batches;
    const refused = async (over: Record<string, unknown>, code: string) => {
      const result = await runArchiveApply(s.applyInputs(over));
      assert.equal(result.status, "refused", code);
      assert.ok(result.checks.some((c) => c.code === code && !c.ok), `${code} should fail`);
    };
    await refused({ confirmPlanSha256: s.sha.slice(0, 12) }, "CONFIRM_PLAN_TOKEN");
    await refused({ confirmPlanSha256: "f".repeat(64) }, "CONFIRM_PLAN_TOKEN");
    const v1 = buildPlan(s.plan.destination_snapshot_sha256, s.ops, "mm-editorial.wordpress-applicable-plan.v1");
    await refused({ planBytes: v1.bytes, confirmPlanSha256: v1.sha }, "PLAN_SCHEMA_V2");
    await refused({ verifyTargetIdentity: async () => TARGET.replace(ACCOUNT, "d0be6c4455b87e640f5f13b35e10d5fb") }, "TARGET_IDENTITY");
    await refused({ verifyTargetIdentity: async () => TARGET.replace(D1_UUID, "00000000-0000-0000-0000-000000000000") }, "TARGET_IDENTITY");
    await refused({ verifyTargetIdentity: async () => TARGET.replace("r2=mm-editorial-production-media", "r2=mm-editorial-staging-media") }, "TARGET_IDENTITY");
    await refused({ verifyTargetIdentity: async () => { throw new Error("wrangler not logged in"); } }, "TARGET_IDENTITY");
    await refused({ sourceManifestSha256: "0".repeat(64) }, "SOURCE_MANIFEST");
    await refused({ newSourceFingerprintSha256: "0".repeat(64) }, "SOURCE_FINGERPRINT");
    await s.ctx.db.prepare("UPDATE article_drafts SET version = 4 WHERE content_id = 'release-import:current'").run();
    await refused({}, "DESTINATION_BASELINE");
    assert.equal(s.writes.batches, gateBatches);
    assert.equal(await s.count("wordpress_archive_ledger"), 0);
    assert.equal(await s.ctx.bucket.head(`wordpress-public-archive/sha256/${sha256(PNG)}`), null);
  } finally { await s.close(); }
});

test("migration 0012 absent: dry-run reports it, gate install and apply refuse", async () => {
  const s = await setup({ d1Migrations: MIGRATIONS.slice(0, 11) });
  try {
    const dry = await dryRunArchiveApply(s.inputs({ maxOperations: 2 }));
    assert.equal(dry.wouldExecute, false);
    assert.ok(dry.checks.some((c) => c.code === "MIGRATION_0012" && !c.ok));
    assert.equal(dry.selected.length, 2); // the same selection an apply would start with
    assert.equal((await s.installGate()).status, "refused");
    assert.equal((await runArchiveApply(s.applyInputs())).status, "refused");
    assert.equal(s.writes.batches, 0);
  } finally { await s.close(); }
});

test("target identity is verified against Cloudflare with the pinned account", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "mm-identity-"));
  try {
    mkdirSync(path.join(root, ".wrangler"));
    const d1 = { binding: "EDITORIAL_DB", database_name: "mm-editorial-production", database_id: D1_UUID };
    const write = (d1Id = D1_UUID) => {
      writeFileSync(path.join(root, ".wrangler/production.jsonc"), `// local\n${JSON.stringify({ name: "mm-editorial",
        d1_databases: [d1], r2_buckets: [{ binding: "EDITORIAL_MEDIA", bucket_name: "mm-editorial-production-media" }] })}`);
      writeFileSync(path.join(root, ".wrangler/production-d1.jsonc"), JSON.stringify({ d1_databases: [{ ...d1, database_id: d1Id }] }));
    };
    const runner = (over: { uuid?: string; replication?: string; bucket?: string; deployments?: unknown[] } = {}): ProcessRunner =>
      async (_cmd, args, { env }) => {
        assert.equal(env["CLOUDFLARE_ACCOUNT_ID"], ACCOUNT);
        const kind = `${args[0]} ${args[1]}`;
        const out = kind === "d1 info" ? { uuid: over.uuid ?? D1_UUID, name: "mm-editorial-production", read_replication: { mode: over.replication ?? "disabled" } }
          : kind === "r2 bucket" ? { name: over.bucket ?? "mm-editorial-production-media" }
          : over.deployments ?? [{ versions: [{ version_id: "v1" }] }];
        return { stdout: JSON.stringify(out), stderr: "" };
      };
    write();
    const ok = await verifyProductionTargetIdentity(root, runner());
    assert.equal(ok.d1Uuid, D1_UUID); assert.equal(ok.accountId, ACCOUNT); assert.equal(ok.workerActiveVersion, "v1");
    await assert.rejects(() => verifyProductionTargetIdentity(root, runner({ uuid: "other" })), /D1 identity/);
    await assert.rejects(() => verifyProductionTargetIdentity(root, runner({ replication: "auto" })), /read replication/);
    await assert.rejects(() => verifyProductionTargetIdentity(root, runner({ bucket: "mm-editorial-staging-media" })), /R2/);
    await assert.rejects(() => verifyProductionTargetIdentity(root, runner({ deployments: [] })), /Worker/);
    write("11111111-1111-1111-1111-111111111111");
    await assert.rejects(() => verifyProductionTargetIdentity(root, runner()), /disagree/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("bounded, phase-ordered selection: dry-run is zero-write and lists exactly what apply runs", async () => {
  const s = await setup();
  try {
    const o = s.ops;
    assert.deepEqual(ids(executionQueue(s.plan)), ids([o.media, o.js, o.cat, o.tag, o.create, o.reconcile, o.page]));
    assert.throws(() => executionQueue(buildPlan(s.plan.destination_snapshot_sha256, o, PLAN_SCHEMA,
      [o.cat, o.media, o.tag, o.create, o.reconcile, o.page]).plan), /not monotonic/);
    for (const bad of [0, 501, 1.5]) assert.throws(() => validateMaxOperations(bad));
    await s.installGate();
    const before = s.writes.batches;
    const dry = await dryRunArchiveApply(s.inputs({ maxOperations: 3 }));
    assert.equal(dry.wouldExecute, true);
    assert.deepEqual(ids(dry.selected), ids([o.media, o.js, o.cat]));
    assert.equal(s.writes.batches, before);
    const applied = await runArchiveApply(s.applyInputs({ maxOperations: 3 }));
    assert.equal(applied.status, "ok");
    assert.deepEqual(applied.completedThisRun, ids(dry.selected));
    assert.equal(s.writes.batches - before, 3); // exactly one atomic unit per operation
    const one = await runArchiveApply(s.applyInputs({ maxOperations: 1 }));
    assert.deepEqual(one.completedThisRun, [o.tag.operation_id]);
  } finally { await s.close(); }
});

test("partial failure stops with a resume point; rerun resumes, stays idempotent, and guards existing content", async () => {
  const s = await setup();
  try {
    await s.installGate();
    const o = s.ops;
    let puts = 0;
    const flaky: R2Bucket = { get: (k) => s.ctx.bucket.get(k), head: (k) => s.ctx.bucket.head(k),
      put: async (k, v, opt) => { if (++puts === 2) throw new Error("network reset"); return s.ctx.bucket.put(k, v, opt); } };
    const stopped = await runArchiveApply(s.applyInputs({ r2: flaky, maxOperations: 5 }));
    assert.equal(stopped.status, "stopped");
    if (stopped.status !== "stopped") return;
    assert.equal(stopped.lastSuccessful?.operationId, o.media.operation_id);
    assert.equal(stopped.failure.operationId, o.js.operation_id);
    assert.equal(stopped.failure.phase, "MEDIA");
    assert.match(stopped.failure.error, /network reset/);
    assert.deepEqual(stopped.checkpoint.find((c) => c.phase === "MEDIA"), { phase: "MEDIA", next_index: 1, version: 2 });
    assert.ok(stopped.resumeCommand.length > 0);
    assert.equal(stopped.summary.executableCompleted, 1);

    const resumed = await runArchiveApply(s.applyInputs({ maxOperations: 2 }));
    assert.deepEqual(resumed.completedThisRun, ids([o.js, o.cat]));
    assert.equal(await s.count("wordpress_archive_assets"), 2);
    assert.equal(await s.count("wordpress_archive_ledger"), 3);
    // A completed deterministic unit is never re-sent; the importer itself also no-ops it.
    assert.equal((await applyOne({ db: s.writeDb, r2: s.ctx.bucket, plan: s.plan, rawPlan: s.bytes, approvedPlanSha256: s.sha,
      sourceSnapshotSha256: SRC, currentDestinationSnapshotSha256: s.plan.destination_snapshot_sha256, targetIdentity: TARGET,
      operation: o.media, assetBytes: PNG, expectedCheckpointIndex: 0, expectedCheckpointVersion: 1, now: NOW })).status, "already-applied");

    // Existing CMS content edited between runs: refuse before any write.
    await s.ctx.db.prepare("UPDATE article_drafts SET version = 4 WHERE content_id = 'release-import:current'").run();
    const drift = await runArchiveApply(s.applyInputs());
    assert.equal(drift.status, "refused");
    await s.ctx.db.prepare("UPDATE article_drafts SET version = 3 WHERE content_id = 'release-import:current'").run();

    // Edited mid-run, right before its reconcile: stop BEFORE touching it.
    const midRun = await runArchiveApply(s.applyInputs({ onBeforeOperation: async (next: ArchiveOperation) => {
      if (next.operation_id === o.reconcile.operation_id)
        await s.ctx.db.prepare("UPDATE article_drafts SET version = 4 WHERE content_id = 'release-import:current'").run();
    } }));
    assert.equal(midRun.status, "stopped");
    if (midRun.status !== "stopped") return;
    assert.deepEqual(midRun.completedThisRun, ids([o.tag, o.create]));
    assert.equal(midRun.failure.operationId, o.reconcile.operation_id);
    assert.match(midRun.failure.error, /EXISTING_CONTENT_CHANGED/);
    assert.equal(await s.count("wordpress_archive_documents", "source_key = 'wordpress:post:32'"), 0);

    await s.ctx.db.prepare("UPDATE article_drafts SET version = 3 WHERE content_id = 'release-import:current'").run();
    const finish = await runArchiveApply(s.applyInputs());
    assert.equal(finish.status, "ok");
    assert.deepEqual(finish.completedThisRun, ids([o.reconcile, o.page]));
    const again = await runArchiveApply(s.applyInputs());
    assert.equal(again.status, "ok");
    assert.deepEqual(again.completedThisRun, []);
    assert.equal(await s.count("wordpress_archive_ledger"), 7);
  } finally { await s.close(); }
});

test("held, source-gap and NO_OP operations never execute; a source gap cannot become an upload", async () => {
  const s = await setup();
  try {
    await s.installGate();
    const o = s.ops;
    const queued = new Set(ids(executionQueue(s.plan)));
    for (const x of [o.missing, o.likely, o.folio, o.author, o.pending]) assert.equal(queued.has(x.operation_id), false);
    const direct = (operation: ArchiveOperation, extra: Record<string, unknown> = {}) => applyOne({ db: s.writeDb, r2: s.ctx.bucket,
      plan: s.plan, rawPlan: s.bytes, approvedPlanSha256: s.sha, sourceSnapshotSha256: SRC,
      currentDestinationSnapshotSha256: s.plan.destination_snapshot_sha256, targetIdentity: TARGET, operation,
      expectedCheckpointIndex: 0, expectedCheckpointVersion: 1, now: NOW, ...extra });
    // Even handed real, matching bytes, the SOURCE_MISSING record is not an upload.
    await assert.rejects(() => direct(o.missing, { assetBytes: PNG }), /human review or separate phase/);
    await assert.rejects(() => direct(o.likely, { sourcePayload: { id: 33 } }), /human review or separate phase/);
    await assert.rejects(() => direct(o.author), /human review or separate phase/);
    assert.equal(await s.count("wordpress_archive_ledger"), 0);
    assert.equal(await s.ctx.bucket.head(`wordpress-public-archive/sha256/${sha256(PNG)}`), null);
  } finally { await s.close(); }
});

test("media bytes are verified before upload: member hash, part SHA, truncation, missing member", async () => {
  const s = await setup();
  const dir = mkdtempSync(path.join(tmpdir(), "mm-media-bad-"));
  try {
    await s.installGate();
    const tampered = { ...s.ops.media, sha256: sha256(Buffer.from("other")) };
    const good = mediaFixture();
    assert.throws(() => createArchiveMediaSource(good.dir, good.manifest)(tampered), /MEDIA_HASH_MISMATCH/);
    assert.throws(() => createArchiveMediaSource(good.dir, good.manifest)({ ...s.ops.media, path: "migration/media/none.png" }), /MEDIA_MEMBER_MISSING/);
    assert.throws(() => createArchiveMediaSource(good.dir, { parts: [{ filename: "part-001.tar", sha256: "0".repeat(64) }] })(s.ops.media), /MEDIA_PART_SHA_MISMATCH/);
    const tar = tarOf([["migration/media/x.png", PNG]]);
    writeFileSync(path.join(dir, "cut.tar"), tar.subarray(0, 600));
    assert.throws(() => createArchiveMediaSource(dir, { parts: [{ filename: "cut.tar", sha256: sha256(tar) }] }), /MEDIA_PART_TRUNCATED/);
    rmSync(good.dir, { recursive: true, force: true });
    const before = s.writes.batches;
    const refused = await runArchiveApply(s.applyInputs({ assetBytes: (x: ArchiveOperation) => {
      if (x.operation_id === s.ops.media.operation_id) throw new Error("MEDIA_HASH_MISMATCH"); return PNG; } }));
    assert.equal(refused.status, "refused");
    assert.ok(refused.checks.some((c) => c.code === "SELECTION_INPUTS_VERIFIED" && !c.ok));
    assert.equal(s.writes.batches, before);
  } finally { rmSync(dir, { recursive: true, force: true }); await s.close(); }
});

test("full run: exact reconcile is provenance-only, nothing is published, postflight proves completion", async () => {
  const s = await setup();
  try {
    await s.installGate();
    const cms = async () => ({
      draft: await s.ctx.db.prepare("SELECT * FROM article_drafts WHERE content_id = 'release-import:current'").first(),
      revisions: (await s.ctx.db.prepare("SELECT * FROM article_revisions WHERE content_id = 'release-import:current'").all()).results,
      url: (await s.ctx.db.prepare("SELECT * FROM canonical_urls WHERE content_id = 'release-import:current'").all()).results,
      head: await s.ctx.db.prepare("SELECT * FROM article_publication_head WHERE content_id = 'release-import:current'").first(),
    });
    const before = await cms();
    const partial = await runArchiveApply(s.applyInputs({ maxOperations: 2 }));
    assert.equal(partial.status, "ok");
    if (partial.status !== "ok") return;
    assert.equal(partial.summary.fullyComplete, false);
    assert.equal(partial.summary.finalCounts, null);
    assert.equal(partial.summary.remainingExecutable, 5);

    const full = await runArchiveApply(s.applyInputs());
    assert.equal(full.status, "ok");
    if (full.status !== "ok") return;
    assert.deepEqual({ ...full.summary, ledgerErrors: full.summary.ledgerErrors.length }, {
      executableTotal: 7, executableCompleted: 7, remainingExecutable: 0, heldForReview: 2, preservedSourceGaps: 2,
      noOp: 1, ledgerErrors: 0, publicationSideEffects: 0, finalCounts: { ok: true, mismatches: [] }, fullyComplete: true });
    // The approved CMS Release: body, title, date, path and publication state untouched.
    assert.deepEqual(await cms(), before);
    assert.equal(await s.count("articles"), 2);
    assert.equal(await s.count("article_publication_head"), 1);
    assert.equal(await s.count("publication_events"), 0);
    assert.equal((await s.ctx.db.prepare("SELECT target_id FROM wordpress_archive_url_sources WHERE legacy_url = ?")
      .bind(postB.link).first<{ target_id: string }>())?.target_id, "release-import:current");
    assert.equal((await s.ctx.db.prepare("SELECT disposition FROM wordpress_archive_assets WHERE asset_key = 'wordpress:direct:js'")
      .first<{ disposition: string }>())?.disposition, "quarantined");
    assert.equal((await s.ctx.db.prepare("SELECT publication_state FROM wordpress_historical_pages").first<{ publication_state: string }>())
      ?.publication_state, "staged");
    // Importer-owned rows are outside the baseline: it still matches after the import.
    assert.equal((await readDestinationSnapshot(s.readDb)).sha256, s.plan.destination_snapshot_sha256);
    const post = await summarizeArchive(s.readDb, s.plan, s.sha, (k) => s.payloads.get(k));
    assert.equal(post.fullyComplete, true);
  } finally { await s.close(); }
});

test("statement limits are enforced before anything is sent", async () => {
  let forwarded = 0;
  const inner: D1Database = { prepare: () => { throw new Error("unused"); }, exec: async () => ({ count: 0, duration: 0 }),
    batch: async () => { forwarded++; return []; } };
  const guarded = withStatementLimits(inner, 150_000);
  const statement = (value: string) => ({ sql: "INSERT INTO t (v) VALUES (?)", values: [value] }) as unknown as D1PreparedStatement;
  await guarded.batch([statement("ok")]);
  await assert.rejects(() => guarded.batch([statement("x".repeat(100_001))]), /STATEMENT_TOO_LARGE/);
  await assert.rejects(() => guarded.batch([statement("x".repeat(80_000)), statement("y".repeat(80_000))]), /COMMAND_TOO_LARGE/);
  await assert.rejects(() => guarded.batch([{} as D1PreparedStatement]), /cannot be measured/);
  assert.equal(forwarded, 1);
});

test("CLI confirmation is the full plan SHA on argv only; apply needs an explicit bound", () => {
  const sha = "c5654a2298c6925ac899dce446905a8f2b0c3361165fd01c9b74a1323a3dc609";
  const base = ["--plan", "p.json", "--migration-dir", "m", "--checkpoint-root", "c", "--media-dir", "t"];
  assert.equal(parseArgs(["dry-run", ...base, "--confirm-plan", sha]).maxOperations, 10);
  assert.equal(parseArgs(["apply", ...base, "--confirm-plan", sha, "--max-operations", "5"]).maxOperations, 5);
  assert.throws(() => parseArgs(["apply", ...base, "--confirm-plan", sha.slice(0, 16), "--max-operations", "5"]), /full 64-hex/);
  assert.throws(() => parseArgs(["apply", ...base, "--confirm-plan", sha]), /explicit --max-operations/);
  assert.throws(() => parseArgs(["apply", ...base, "--confirm-plan", sha, "--max-operations", "0"]), /between 1 and/);
  assert.throws(() => parseArgs(["apply", ...base, "--confirm-plan", sha, "--yes", "1"]), /Unknown flag/);
  assert.throws(() => parseArgs(["apply", ...base, "--confirm-plan", sha, "--confirm-plan", sha]), /given twice/);
  process.env["CONFIRM_PLAN"] = sha;
  try { assert.throws(() => parseArgs(["apply", ...base, "--max-operations", "5"]), /--confirm-plan is required/); }
  finally { delete process.env["CONFIRM_PLAN"]; }
  assert.throws(() => parseArgs(["publish", ...base]), /usage/);
});

test("tampered checkpoint or an unverified partial unit refuses before any further write", async () => {
  const s = await setup();
  try {
    await s.installGate();
    const o = s.ops;
    // Checkpoint moved without a matching ledger entry.
    await s.ctx.db.prepare("UPDATE wordpress_archive_checkpoint SET next_index = 1, version = 2 WHERE phase = 'MEDIA'").run();
    const skewed = await runArchiveApply(s.applyInputs());
    assert.equal(skewed.status, "refused");
    assert.ok(skewed.checks.some((c) => c.code === "LEDGER_CHECKPOINT_CONSISTENT" && !c.ok));
    // A committed ledger entry whose data never landed (e.g. a non-atomic or
    // interrupted unit): the last completed operation is re-verified first.
    await s.ctx.db.prepare(`INSERT INTO wordpress_archive_ledger (operation_id, source_key, plan_sha256,
      source_fingerprint_sha256, target_identity, phase, plan_position, result, result_fingerprint_sha256, occurred_at)
      VALUES (?, ?, ?, ?, ?, 'MEDIA', 0, 'staged', ?, ?)`).bind(o.media.operation_id, o.media.source_key, s.sha,
      o.media.source_fingerprint_sha256, TARGET, sha256(`${o.media.operation_id}\n${o.media.source_fingerprint_sha256}\n`), NOW).run();
    const before = s.writes.batches;
    const partial = await runArchiveApply(s.applyInputs());
    assert.equal(partial.status, "refused");
    assert.ok(partial.checks.some((c) => c.code === "LAST_COMPLETED_VERIFIED" && !c.ok && /asset: expected 1, found 0/.test(c.detail)));
    assert.equal(s.writes.batches, before);
  } finally { await s.close(); }
});

test("a general-purpose (non-Portfolio) SUPPLEMENT plan can continue the gate from a prior completed plan and apply exactly one additional held item", async () => {
  const s = await setup();
  try {
    await s.installGate();
    const full = await runArchiveApply(s.applyInputs());
    assert.equal(full.status, "ok");
    if (full.status !== "ok") return;
    assert.equal(full.summary.fullyComplete, true);

    // A second, unrelated published CMS Release the new item's exact-match resolves against.
    const run = (sql: string, ...v: unknown[]) => s.ctx.db.prepare(sql).bind(...v).run();
    await run("INSERT INTO articles (content_id,kind,created_at) VALUES ('release-import:second','release',?)", NOW);
    await run(`INSERT INTO article_drafts (content_id,version,kind,metadata_json,document_json,created_at,updated_at)
      VALUES ('release-import:second',1,'release','{"title":"Second CMS title"}','{"version":2,"blocks":[]}',?,?)`, NOW, NOW);
    await run(`INSERT INTO article_revisions (revision_id,content_id,article_json,document_json,trace_json,binding_json,
      normalization_status,metadata_fingerprint,body_fingerprint,created_at)
      VALUES ('rev-second','release-import:second','{}','{}','{}','{}','complete',?,?,?)`, SRC, SRC, NOW);
    await run("INSERT INTO canonical_urls (canonical_path,content_id,is_primary,reserved_at) VALUES ('/releases/second-release','release-import:second',1,?)", NOW);
    await run(`INSERT INTO article_publication_head (content_id,revision_id,assembly_id,published_at,editorial_date)
      VALUES ('release-import:second','rev-second','asm',?,'2026-09-01')`, NOW);

    const postC = post(34, "held-item-resolved", [], []);
    const resolve = op("wordpress:post:34", "RECONCILE_EXACT", postC, { phase: "DOCUMENT", entity: "release",
      target_id: "release-import:second", target_path: "/releases/second-release", expected_head_revision_id: "rev-second",
      expected_draft_version: 1, source_url: postC.link, slug: postC.slug,
      referenced_media_urls: [], referenced_asset_source_keys: [], failed_asset_source_keys: [],
      unresolved_media_urls: [], source_access_pending_featured_media_id: null, extracted_at: NOW });
    const supplementPlan: ArchivePlan = { schema: PLAN_SCHEMA, plan_kind: "SUPPLEMENT",
      supersedes_plan_sha256: s.sha, superseded_phase_counts: { MEDIA: 2, TAXONOMY: 2, DOCUMENT: 2, HISTORICAL: 1 },
      source_snapshot_manifest_sha256: SRC, new_source_fingerprint_sha256: NEW_SRC,
      destination_snapshot_sha256: (await readDestinationSnapshot(s.readDb)).sha256,
      target_identity: TARGET, operations: [resolve] };
    const supplementBytes = Buffer.from(JSON.stringify(supplementPlan, null, 2) + "\n");
    const supplementSha = sha256(supplementBytes);
    const supplementInputs = (over: Record<string, unknown> = {}) => ({ planBytes: supplementBytes as Uint8Array,
      confirmPlanSha256: supplementSha, verifyTargetIdentity: async () => TARGET, readDb: s.readDb,
      sourceManifestSha256: SRC, newSourceFingerprintSha256: NEW_SRC,
      sourcePayload: (k: string) => (k === resolve.source_key ? { payload: postC, fingerprint: resolve.source_fingerprint_sha256 } : undefined),
      expectedMigrations: MIGRATIONS, maxOperations: 10, ...over });

    const gateResult = await installArchiveGate({ ...supplementInputs(), writeDb: s.writeDb, now: () => NOW });
    assert.equal(gateResult.status, "ok");

    const dry = await dryRunArchiveApply(supplementInputs());
    assert.equal(dry.wouldExecute, true);
    assert.equal(dry.selected.length, 1);
    assert.equal(dry.selected[0]?.sourceKey, "wordpress:post:34");

    const applied = await runArchiveApply({ ...supplementInputs(), writeDb: s.writeDb, r2: s.ctx.bucket as R2Bucket,
      assetBytes: () => { throw new Error("unexpected media request"); }, now: () => NOW, resumeCommand: "supplement apply" });
    assert.equal(applied.status, "ok");
    if (applied.status !== "ok") return;
    assert.equal(applied.completedThisRun.length, 1);
    assert.equal(applied.summary.publicationSideEffects, 0);

    const ledgerRow = await s.ctx.db.prepare(
      "SELECT plan_position, result, target_id FROM wordpress_archive_ledger WHERE plan_sha256 = ?",
    ).bind(supplementSha).first<{ plan_position: number; result: string; target_id: string }>();
    assert.deepEqual(ledgerRow, { plan_position: 0, result: "reconciled", target_id: "release-import:second" });

    // The second Release itself remains completely untouched.
    assert.equal(await s.count("article_revisions", "content_id = 'release-import:second'"), 1);
    assert.equal(await s.count("article_publication_head", "content_id = 'release-import:second'"), 1);
    const draft = await s.ctx.db.prepare("SELECT version FROM article_drafts WHERE content_id = 'release-import:second'")
      .first<{ version: number }>();
    assert.equal(draft?.version, 1);

    // The prior (base) plan's own ledger/checkpoint remain exactly as they were.
    assert.equal(await s.count("wordpress_archive_ledger", `plan_sha256 = '${s.sha}'`), 7);
  } finally { await s.close(); }
});
