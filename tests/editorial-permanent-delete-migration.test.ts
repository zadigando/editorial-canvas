import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Miniflare } from "miniflare";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";
import { applyMigrations, loadMigrationsFromDisk } from "../src/server/editorial/db/migrate.ts";
import { saveArticleDraft } from "../src/server/editorial/persistence/article-drafts.ts";
import { saveCaseDraft } from "../src/server/editorial/persistence/cases.ts";
import { auditDraftRelationshipIntegrity } from "../src/server/editorial/persistence/permanent-delete.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";

const migrationsDir = new URL("../src/server/editorial/db/migrations", import.meta.url).pathname;
const document = JSON.stringify({ version: 2, blocks: [] });
const now = "2026-09-12T10:00:00Z";

const immutableMigrationHashes = {
  "0001_init.sql": "19160ec3ac431222230da4d6b17583ca8adb5ea4acd35b116caa12d6643d99c4",
  "0002_media_foundation.sql": "75464ab57f734ad13bd6d4ba287ad773b3c1598185a583092efede8918da73c6",
  "0003_media_review_confirmations.sql":
    "a8060eab7b00c0a54f08bcd9137b0fce45aac6489b2b9d8543d3110557f2f721",
  "0004_organizations.sql": "7919357e82b49f86366b2be6041d1b98c5ffd858dbd56eb83652e2dafeceb7d5",
  "0005_cases.sql": "69005cf8013db14a127a72f705d61af87f5048880c1976cf080af899bb0c3e8f",
  "0006_home_case_curation.sql": "6ee8ada3027180b356c42beea00d392ef9945c2e1e9ee3285d97c306a5de4fe0",
  "0007_trash_lifecycle.sql": "1f769c5cb5723fbbc591e4f9e4c403f4c24eaf00b2e6986e73fde4415d84ddbd",
} as const;

async function withMigrationDatabase<T>(operation: (db: D1Database) => Promise<T>) {
  const persistDir = mkdtempSync(path.join(tmpdir(), "mm-permanent-delete-migration-"));
  const mf = new Miniflare({
    modules: true,
    cf: false,
    script: "export default { async fetch() { return new Response('ok'); } }",
    d1Databases: { DB: "mm-permanent-delete-migration" },
    d1Persist: persistDir,
  });
  try {
    return await operation((await mf.getD1Database("DB")) as unknown as D1Database);
  } finally {
    await mf.dispose();
    rmSync(persistDir, { recursive: true, force: true });
  }
}

const articleMetadata = (caseIds: string[] = [], organizationIds: string[] = []) =>
  JSON.stringify({
    title: "Article",
    organizationRefs: organizationIds.map((organizationId) => ({
      organizationId,
      role: "mentioned",
    })),
    caseIds,
    eventIds: [],
    taxonomyRefs: [],
  });

const caseMetadata = (organizationIds: string[] = []) =>
  JSON.stringify({
    title: "Case",
    slug: "case",
    organizationRefs: organizationIds.map((organizationId, index) => ({
      organizationId,
      role: index === 0 ? "operation-client" : "mentioned",
    })),
  });

const organizationMetadata = (name = "Organization") =>
  JSON.stringify({ name, slug: "organization", mmRelationship: { status: "unclassified" } });

async function insertOrganization(db: D1Database, id: string, trashed = false) {
  await db.batch([
    db.prepare("INSERT INTO organizations (content_id, created_at) VALUES (?, ?)").bind(id, now),
    db
      .prepare(
        `INSERT INTO organization_drafts
         (content_id, version, metadata_json, created_at, updated_at, trashed_at, trashed_by)
         VALUES (?, 1, ?, ?, ?, ?, ?)`,
      )
      .bind(id, organizationMetadata(id), now, now, trashed ? now : null, trashed ? "actor" : null),
  ]);
}

async function insertCase(
  db: D1Database,
  id: string,
  organizationIds: string[] = [],
  trashed = false,
) {
  await db.batch([
    db.prepare("INSERT INTO cases (content_id, created_at) VALUES (?, ?)").bind(id, now),
    db
      .prepare(
        `INSERT INTO case_drafts
         (content_id, version, metadata_json, document_json, created_at, updated_at,
          trashed_at, trashed_by)
         VALUES (?, 1, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        caseMetadata(organizationIds),
        document,
        now,
        now,
        trashed ? now : null,
        trashed ? "actor" : null,
      ),
  ]);
}

async function insertArticle(
  db: D1Database,
  id: string,
  caseIds: string[] = [],
  organizationIds: string[] = [],
) {
  await db.batch([
    db
      .prepare("INSERT INTO articles (content_id, kind, created_at) VALUES (?, 'release', ?)")
      .bind(id, now),
    db
      .prepare(
        `INSERT INTO article_drafts
         (content_id, version, kind, metadata_json, document_json, created_at, updated_at)
         VALUES (?, 1, 'release', ?, ?, ?, ?)`,
      )
      .bind(id, articleMetadata(caseIds, organizationIds), document, now, now),
  ]);
}

test("0001-0007 remain byte-identical and a fresh database applies migration 0008", async () => {
  for (const [filename, expected] of Object.entries(immutableMigrationHashes)) {
    const bytes = readFileSync(path.join(migrationsDir, filename));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), expected, filename);
  }
  const local = await withEphemeralLocalD1();
  try {
    // 0009_events.sql now exists on top of this migration (see
    // tests/editorial-events-migration.test.ts for its own dedicated
    // byte-identity/upgrade coverage) — a fresh database applies it too, so
    // it is now the LAST applied migration; 0008 itself is still genuinely
    // applied along the way.
    assert.ok(local.migrations.applied.includes("0008_permanent_delete.sql"));
    assert.equal(local.migrations.applied.at(-1), "0009_events.sql");
    const foreignKeyErrors = await local.db.prepare("PRAGMA foreign_key_check").all();
    assert.deepEqual(foreignKeyErrors.results, []);
  } finally {
    await local.close();
  }
});

test("populated 0007 upgrade preserves audit identity, canonical reservations, indexes and valid relationships", async () => {
  await withMigrationDatabase(async (db) => {
    const all = loadMigrationsFromDisk(migrationsDir);
    const through0007 = all.filter((item) => item.filename <= "0007_trash_lifecycle.sql");
    await applyMigrations(db, through0007);

    await insertOrganization(db, "org-active");
    await insertOrganization(db, "org-trashed", true);
    await insertCase(db, "case-valid", ["org-active", "org-trashed"]);
    await insertArticle(db, "article-valid", ["case-valid"], ["org-active", "org-trashed"]);
    await db.batch([
      db
        .prepare(
          `INSERT INTO editorial_lifecycle_events
           (id, entity_type, content_id, operation, actor, occurred_at)
           VALUES (41, 'article', 'old-audit', 'trash', 'old-actor', ?)`,
        )
        .bind(now),
      db
        .prepare(
          `INSERT INTO editorial_lifecycle_events
           (id, entity_type, content_id, operation, actor, occurred_at)
           VALUES (42, 'article', 'old-audit', 'restore', 'old-actor', ?)`,
        )
        .bind(now),
      db
        .prepare("INSERT INTO canonical_urls VALUES ('/releases/primary', 'article-valid', 1, ?)")
        .bind(now),
      db
        .prepare("INSERT INTO canonical_urls VALUES ('/legacy/article', 'article-valid', 0, ?)")
        .bind(now),
      db
        .prepare("INSERT INTO case_canonical_urls VALUES ('/cases/primary', 'case-valid', 1, ?)")
        .bind(now),
      db
        .prepare("INSERT INTO case_canonical_urls VALUES ('/legacy/case', 'case-valid', 0, ?)")
        .bind(now),
      db
        .prepare(
          "INSERT INTO organization_canonical_urls VALUES ('/clientes/primary', 'org-active', 1, ?)",
        )
        .bind(now),
      db
        .prepare(
          "INSERT INTO organization_canonical_urls VALUES ('/legacy/org', 'org-active', 0, ?)",
        )
        .bind(now),
    ]);

    const beforeCanonical = await db
      .prepare(
        `SELECT 'article' AS type, canonical_path, content_id, is_primary, reserved_at
         FROM canonical_urls UNION ALL
         SELECT 'case', canonical_path, content_id, is_primary, reserved_at
         FROM case_canonical_urls UNION ALL
         SELECT 'organization', canonical_path, content_id, is_primary, reserved_at
         FROM organization_canonical_urls
         ORDER BY type, canonical_path`,
      )
      .all();

    const upgrade = await applyMigrations(db, all);
    // 0009_events.sql now exists on top of 0008 — this upgrade from 0007
    // applies both in order.
    assert.deepEqual(upgrade.applied, ["0008_permanent_delete.sql", "0009_events.sql"]);

    const oldEvents = await db
      .prepare(
        `SELECT id, attempt_id, entity_type, content_id, operation, entity_label, actor, occurred_at
         FROM editorial_lifecycle_events WHERE id IN (41, 42) ORDER BY id`,
      )
      .all();
    assert.deepEqual(oldEvents.results, [
      {
        id: 41,
        attempt_id: null,
        entity_type: "article",
        content_id: "old-audit",
        operation: "trash",
        entity_label: null,
        actor: "old-actor",
        occurred_at: now,
      },
      {
        id: 42,
        attempt_id: null,
        entity_type: "article",
        content_id: "old-audit",
        operation: "restore",
        entity_label: null,
        actor: "old-actor",
        occurred_at: now,
      },
    ]);

    await db
      .prepare(
        `INSERT INTO editorial_lifecycle_events
         (attempt_id, entity_type, content_id, operation, entity_label, actor, occurred_at)
         VALUES ('next-attempt', 'case', 'deleted-case', 'permanent-delete', 'Deleted', 'actor', ?)`,
      )
      .bind(now)
      .run();
    const nextId = await db
      .prepare("SELECT id FROM editorial_lifecycle_events WHERE attempt_id = 'next-attempt'")
      .first<{ id: number }>();
    assert.ok((nextId?.id ?? 0) > 42);

    await db
      .prepare(
        `INSERT INTO editorial_lifecycle_events
         (entity_type, content_id, operation, actor, occurred_at)
         VALUES ('case', 'still-trashable', 'trash', 'actor', ?)`,
      )
      .bind(now)
      .run();
    assert.rejects(
      () =>
        db
          .prepare(
            `INSERT INTO editorial_lifecycle_events
             (entity_type, content_id, operation, actor, occurred_at)
             VALUES ('case', 'invalid', 'unknown', 'actor', ?)`,
          )
          .bind(now)
          .run(),
      /CHECK constraint failed/,
    );
    await assert.rejects(
      () =>
        db
          .prepare(
            `INSERT INTO editorial_lifecycle_events
             (attempt_id, entity_type, content_id, operation, actor, occurred_at)
             VALUES ('missing-label', 'article', 'invalid', 'permanent-delete', 'actor', ?)`,
          )
          .bind(now)
          .run(),
      /CHECK constraint failed/,
    );
    await assert.rejects(
      () =>
        db
          .prepare(
            `INSERT INTO editorial_lifecycle_events
             (attempt_id, entity_type, content_id, operation, actor, occurred_at)
             VALUES ('invalid-trash-attempt', 'article', 'invalid', 'trash', 'actor', ?)`,
          )
          .bind(now)
          .run(),
      /CHECK constraint failed/,
    );

    const afterCanonical = await db
      .prepare(
        `SELECT 'article' AS type, canonical_path, content_id, is_primary, reserved_at
         FROM canonical_urls UNION ALL
         SELECT 'case', canonical_path, content_id, is_primary, reserved_at
         FROM case_canonical_urls UNION ALL
         SELECT 'organization', canonical_path, content_id, is_primary, reserved_at
         FROM organization_canonical_urls
         ORDER BY type, canonical_path`,
      )
      .all();
    assert.deepEqual(afterCanonical.results, beforeCanonical.results);

    for (const [table, formerParent] of [
      ["canonical_urls", "articles"],
      ["case_canonical_urls", "cases"],
      ["organization_canonical_urls", "organizations"],
    ] as const) {
      const foreignKeys = await db.prepare(`PRAGMA foreign_key_list('${table}')`).all<{
        table: string;
      }>();
      assert.ok(!foreignKeys.results.some((row) => row.table === formerParent));
    }

    const schemaObjects = await db
      .prepare(
        `SELECT type, name, sql FROM sqlite_master
         WHERE name IN (
           'canonical_urls_by_content', 'case_primary_url_by_content',
           'organization_primary_url_by_content', 'editorial_lifecycle_attempt',
           'editorial_permanent_delete_identity',
           'canonical_urls_require_article_on_insert',
           'canonical_urls_require_article_on_owner_update',
           'case_canonical_urls_require_case_on_insert',
           'case_canonical_urls_require_case_on_owner_update',
           'organization_canonical_urls_require_organization_on_insert',
           'organization_canonical_urls_require_organization_on_owner_update',
           'articles_reject_permanently_deleted_identity',
           'cases_reject_permanently_deleted_identity',
           'organizations_reject_permanently_deleted_identity',
           'article_drafts_require_relationship_roots_on_insert',
           'article_drafts_require_relationship_roots_on_metadata_update',
           'case_drafts_require_organization_roots_on_insert',
           'case_drafts_require_organization_roots_on_metadata_update'
         ) ORDER BY name`,
      )
      .all<{ type: string; name: string; sql: string }>();
    assert.equal(schemaObjects.results.length, 18);
    const definitions = new Map(schemaObjects.results.map((row) => [row.name, row.sql]));
    assert.match(
      definitions.get("canonical_urls_require_article_on_owner_update") ?? "",
      /BEFORE UPDATE OF content_id ON canonical_urls/,
    );
    assert.match(
      definitions.get("articles_reject_permanently_deleted_identity") ?? "",
      /entity_type = 'article'/,
    );
    assert.match(
      definitions.get("cases_reject_permanently_deleted_identity") ?? "",
      /entity_type = 'case'/,
    );
    assert.match(
      definitions.get("organizations_reject_permanently_deleted_identity") ?? "",
      /entity_type = 'organization'/,
    );

    assert.deepEqual(await auditDraftRelationshipIntegrity(db), {
      valid: true,
      issues: [],
      total: 0,
      limit: 100,
    });

    assert.equal(
      (
        await saveArticleDraft(db, {
          contentId: "article-valid",
          expectedVersion: 1,
          metadata: JSON.parse(articleMetadata(["case-valid"], ["org-active", "org-trashed"])),
          document: JSON.parse(document),
          now,
        })
      ).ok,
      true,
    );
    assert.equal(
      (
        await saveCaseDraft(db, {
          contentId: "case-valid",
          expectedVersion: 1,
          metadata: JSON.parse(caseMetadata(["org-active", "org-trashed"])),
          document: JSON.parse(document),
          confirmations: [],
          now,
        })
      ).ok,
      true,
    );

    const foreignKeyErrors = await db.prepare("PRAGMA foreign_key_check").all();
    assert.deepEqual(foreignKeyErrors.results, []);
  });
});

test("canonical and relationship triggers reject missing roots on insert and update", async () => {
  const local = await withEphemeralLocalD1();
  try {
    await assert.rejects(
      () =>
        local.db
          .prepare("INSERT INTO canonical_urls VALUES ('/releases/missing', 'missing', 1, ?)")
          .bind(now)
          .run(),
      /canonical Article owner does not exist/,
    );
    await insertArticle(local.db, "canonical-owner");
    await local.db
      .prepare("INSERT INTO canonical_urls VALUES ('/releases/owner', 'canonical-owner', 1, ?)")
      .bind(now)
      .run();
    await assert.rejects(
      () =>
        local.db
          .prepare(
            "UPDATE canonical_urls SET content_id = 'missing' WHERE canonical_path = '/releases/owner'",
          )
          .run(),
      /canonical Article owner does not exist/,
    );

    for (const [table, type, message] of [
      ["case_canonical_urls", "case", /canonical Case owner does not exist/],
      [
        "organization_canonical_urls",
        "organization",
        /canonical Organization owner does not exist/,
      ],
    ] as const) {
      await assert.rejects(
        () =>
          local.db
            .prepare(`INSERT INTO ${table} VALUES (?, 'missing', 1, ?)`)
            .bind(`/${table}/missing`, now)
            .run(),
        message,
      );
      const owner = `${type}-canonical-owner`;
      if (type === "case") await insertCase(local.db, owner);
      else await insertOrganization(local.db, owner);
      const canonicalPath = `/${type}/canonical-owner`;
      await local.db
        .prepare(`INSERT INTO ${table} VALUES (?, ?, 1, ?)`)
        .bind(canonicalPath, owner, now)
        .run();
      await assert.rejects(
        () =>
          local.db
            .prepare(`UPDATE ${table} SET content_id = 'missing' WHERE canonical_path = ?`)
            .bind(canonicalPath)
            .run(),
        message,
      );
    }

    await assert.rejects(
      () => insertArticle(local.db, "article-missing-case", ["missing-case"]),
      /Article relationship root does not exist/,
    );
    assert.equal(
      await local.db
        .prepare("SELECT COUNT(*) FROM articles WHERE content_id = 'article-missing-case'")
        .first<number>("COUNT(*)"),
      0,
    );
    await assert.rejects(
      () => insertArticle(local.db, "article-missing-org", [], ["missing-org"]),
      /Article relationship root does not exist/,
    );
    await assert.rejects(
      () => insertCase(local.db, "case-missing-org", ["missing-org"]),
      /Case Organization root does not exist/,
    );
    await assert.rejects(
      () =>
        local.db
          .prepare(
            "UPDATE article_drafts SET metadata_json = ? WHERE content_id = 'canonical-owner'",
          )
          .bind(
            JSON.stringify({
              title: "Invalid shape",
              organizationRefs: [{}],
              caseIds: [],
              eventIds: [],
              taxonomyRefs: [],
            }),
          )
          .run(),
      /Article relationship root does not exist/,
    );
  } finally {
    await local.close();
  }
});

test("pre-0008 dangling JSON relationships are detectable without repair and rejected on the next metadata write", async () => {
  await withMigrationDatabase(async (db) => {
    const all = loadMigrationsFromDisk(migrationsDir);
    await applyMigrations(
      db,
      all.filter((item) => item.filename <= "0007_trash_lifecycle.sql"),
    );
    await insertArticle(db, "dangling-article", ["missing-case"], ["missing-article-org"]);
    await insertCase(db, "dangling-case", ["missing-case-org"]);
    await applyMigrations(db, all);

    const audit = await auditDraftRelationshipIntegrity(db);
    assert.equal(audit.valid, false);
    assert.equal(audit.total, 3);
    assert.deepEqual(
      audit.issues.map((issue) => [
        issue.sourceEntityType,
        issue.sourceContentId,
        issue.targetEntityType,
        issue.targetContentId,
      ]),
      [
        ["article", "dangling-article", "case", "missing-case"],
        ["article", "dangling-article", "organization", "missing-article-org"],
        ["case", "dangling-case", "organization", "missing-case-org"],
      ],
    );
    await assert.rejects(
      () =>
        db
          .prepare(
            "UPDATE article_drafts SET metadata_json = metadata_json WHERE content_id = 'dangling-article'",
          )
          .run(),
      /Article relationship root does not exist/,
    );
    await assert.rejects(
      () =>
        db
          .prepare(
            "UPDATE case_drafts SET metadata_json = metadata_json WHERE content_id = 'dangling-case'",
          )
          .run(),
      /Case Organization root does not exist/,
    );
  });
});

test("root resurrection is entity-scoped and relationship guards allow trashed existing roots", async () => {
  const local = await withEphemeralLocalD1();
  try {
    await local.db
      .prepare(
        `INSERT INTO editorial_lifecycle_events
         (attempt_id, entity_type, content_id, operation, entity_label, actor, occurred_at)
         VALUES ('article-tombstone', 'article', 'shared-id', 'permanent-delete',
           'Deleted Article', 'actor', ?)`,
      )
      .bind(now)
      .run();
    await assert.rejects(
      () =>
        local.db
          .prepare(
            "INSERT INTO articles (content_id, kind, created_at) VALUES ('shared-id', 'release', ?)",
          )
          .bind(now)
          .run(),
      /Article identity was permanently deleted/,
    );
    await insertCase(local.db, "shared-id");
    await insertOrganization(local.db, "trashed-reference", true);
    await insertCase(local.db, "case-with-trashed-org", ["trashed-reference"]);
    await insertArticle(
      local.db,
      "article-with-trashed-roots",
      ["shared-id"],
      ["trashed-reference"],
    );
    assert.equal((await auditDraftRelationshipIntegrity(local.db)).valid, true);
  } finally {
    await local.close();
  }
});
