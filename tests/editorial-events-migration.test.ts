import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Miniflare } from "miniflare";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";
import { applyMigrations, loadMigrationsFromDisk } from "../src/server/editorial/db/migrate.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";

const migrationsDir = new URL("../src/server/editorial/db/migrations", import.meta.url).pathname;
const document = JSON.stringify({ version: 2, blocks: [] });
const now = "2026-09-14T10:00:00Z";

/**
 * Migrations 0001-0008 are locked — this pins every byte of them (extending
 * the same hash list tests/editorial-permanent-delete-migration.test.ts
 * already carries for 0001-0007, adding 0008) so a future change to this
 * repository can never silently rewrite an already-applied migration.
 * 0009_events.sql itself is intentionally NOT pinned here — it is the file
 * this slice adds, not yet a historical/locked migration.
 */
const immutableMigrationHashes = {
  "0001_init.sql": "19160ec3ac431222230da4d6b17583ca8adb5ea4acd35b116caa12d6643d99c4",
  "0002_media_foundation.sql": "75464ab57f734ad13bd6d4ba287ad773b3c1598185a583092efede8918da73c6",
  "0003_media_review_confirmations.sql":
    "a8060eab7b00c0a54f08bcd9137b0fce45aac6489b2b9d8543d3110557f2f721",
  "0004_organizations.sql": "7919357e82b49f86366b2be6041d1b98c5ffd858dbd56eb83652e2dafeceb7d5",
  "0005_cases.sql": "69005cf8013db14a127a72f705d61af87f5048880c1976cf080af899bb0c3e8f",
  "0006_home_case_curation.sql": "6ee8ada3027180b356c42beea00d392ef9945c2e1e9ee3285d97c306a5de4fe0",
  "0007_trash_lifecycle.sql": "1f769c5cb5723fbbc591e4f9e4c403f4c24eaf00b2e6986e73fde4415d84ddbd",
  "0008_permanent_delete.sql": "fa87b2594d53c514462c8e39121a9c8809960b50db3ad27de409f31ed54e0d17",
} as const;

async function withMigrationDatabase<T>(operation: (db: D1Database) => Promise<T>) {
  const persistDir = mkdtempSync(path.join(tmpdir(), "mm-events-migration-"));
  const mf = new Miniflare({
    modules: true,
    cf: false,
    script: "export default { async fetch() { return new Response('ok'); } }",
    d1Databases: { DB: "mm-events-migration" },
    d1Persist: persistDir,
  });
  try {
    return await operation((await mf.getD1Database("DB")) as unknown as D1Database);
  } finally {
    await mf.dispose();
    rmSync(persistDir, { recursive: true, force: true });
  }
}

const organizationMetadata = (name = "Organization") =>
  JSON.stringify({ name, slug: "organization", mmRelationship: { status: "unclassified" } });

const eventMetadata = (organizationIds: string[] = []) =>
  JSON.stringify({
    title: "Event",
    slug: "event",
    occurrence: { precision: "year", start: "2026" },
    organizationRefs: organizationIds.map((organizationId, index) => ({
      organizationId,
      role: index === 0 ? "operation-client" : "mentioned",
    })),
  });

const caseMetadata = (organizationIds: string[] = [], eventIds?: string[]) =>
  JSON.stringify({
    title: "Case",
    slug: "case",
    organizationRefs: organizationIds.map((organizationId, index) => ({
      organizationId,
      role: index === 0 ? "operation-client" : "mentioned",
    })),
    ...(eventIds ? { eventIds } : {}),
  });

const articleMetadata = (
  caseIds: string[] = [],
  organizationIds: string[] = [],
  eventIds: string[] = [],
) =>
  JSON.stringify({
    title: "Article",
    organizationRefs: organizationIds.map((organizationId) => ({
      organizationId,
      role: "mentioned",
    })),
    caseIds,
    eventIds,
    taxonomyRefs: [],
  });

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

async function insertEvent(db: D1Database, id: string, organizationIds: string[] = []) {
  await db.batch([
    db.prepare("INSERT INTO events (content_id, created_at) VALUES (?, ?)").bind(id, now),
    db
      .prepare(
        `INSERT INTO event_drafts
         (content_id, version, metadata_json, document_json, created_at, updated_at)
         VALUES (?, 1, ?, ?, ?, ?)`,
      )
      .bind(id, eventMetadata(organizationIds), document, now, now),
  ]);
}

async function insertCase(db: D1Database, id: string, organizationIds: string[] = []) {
  await db.batch([
    db.prepare("INSERT INTO cases (content_id, created_at) VALUES (?, ?)").bind(id, now),
    db
      .prepare(
        `INSERT INTO case_drafts
         (content_id, version, metadata_json, document_json, created_at, updated_at)
         VALUES (?, 1, ?, ?, ?, ?)`,
      )
      .bind(id, caseMetadata(organizationIds), document, now, now),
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

test("0001-0008 remain byte-identical and a fresh database applies migration 0009", async () => {
  for (const [filename, expected] of Object.entries(immutableMigrationHashes)) {
    const bytes = readFileSync(path.join(migrationsDir, filename));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), expected, filename);
  }
  const local = await withEphemeralLocalD1();
  try {
    assert.equal(local.migrations.applied.at(-1), "0009_events.sql");
    const foreignKeyErrors = await local.db.prepare("PRAGMA foreign_key_check").all();
    assert.deepEqual(foreignKeyErrors.results, []);
  } finally {
    await local.close();
  }
});

test("populated 0008 database upgrades to 0009 with zero row loss on editorial_lifecycle_events and unchanged canonical reservations", async () => {
  await withMigrationDatabase(async (db) => {
    const all = loadMigrationsFromDisk(migrationsDir);
    const through0008 = all.filter((item) => item.filename <= "0008_permanent_delete.sql");
    await applyMigrations(db, through0008);

    await insertOrganization(db, "org-active");
    await insertOrganization(db, "org-trashed", true);
    await insertCase(db, "case-valid", ["org-active", "org-trashed"]);
    await insertArticle(db, "article-valid", ["case-valid"], ["org-active", "org-trashed"]);
    await db.batch([
      db
        .prepare(
          `INSERT INTO editorial_lifecycle_events
           (id, entity_type, content_id, operation, actor, occurred_at)
           VALUES (51, 'article', 'old-audit', 'trash', 'old-actor', ?)`,
        )
        .bind(now),
      db
        .prepare(
          `INSERT INTO editorial_lifecycle_events
           (id, entity_type, content_id, operation, actor, occurred_at)
           VALUES (52, 'article', 'old-audit', 'restore', 'old-actor', ?)`,
        )
        .bind(now),
      db
        .prepare(
          `INSERT INTO editorial_lifecycle_events
           (attempt_id, entity_type, content_id, operation, entity_label, actor, occurred_at)
           VALUES ('old-delete-attempt', 'organization', 'old-deleted-org', 'permanent-delete',
             'Velha Organização', 'old-actor', ?)`,
        )
        .bind(now),
      db
        .prepare("INSERT INTO canonical_urls VALUES ('/releases/primary', 'article-valid', 1, ?)")
        .bind(now),
      db
        .prepare("INSERT INTO case_canonical_urls VALUES ('/cases/primary', 'case-valid', 1, ?)")
        .bind(now),
      db
        .prepare(
          "INSERT INTO organization_canonical_urls VALUES ('/clientes/primary', 'org-active', 1, ?)",
        )
        .bind(now),
    ]);

    const beforeEvents = await db
      .prepare(
        `SELECT id, attempt_id, entity_type, content_id, operation, entity_label, actor, occurred_at
         FROM editorial_lifecycle_events ORDER BY id`,
      )
      .all();
    const beforeCanonical = await db
      .prepare(
        `SELECT 'article' AS type, canonical_path, content_id, is_primary, reserved_at
         FROM canonical_urls UNION ALL
         SELECT 'case', canonical_path, content_id, is_primary, reserved_at FROM case_canonical_urls
         UNION ALL
         SELECT 'organization', canonical_path, content_id, is_primary, reserved_at
         FROM organization_canonical_urls ORDER BY type, canonical_path`,
      )
      .all();

    const upgrade = await applyMigrations(db, all);
    assert.deepEqual(upgrade.applied, ["0009_events.sql"]);

    const afterEvents = await db
      .prepare(
        `SELECT id, attempt_id, entity_type, content_id, operation, entity_label, actor, occurred_at
         FROM editorial_lifecycle_events ORDER BY id`,
      )
      .all();
    assert.deepEqual(afterEvents.results, beforeEvents.results);
    assert.equal(afterEvents.results.length, 3);

    const afterCanonical = await db
      .prepare(
        `SELECT 'article' AS type, canonical_path, content_id, is_primary, reserved_at
         FROM canonical_urls UNION ALL
         SELECT 'case', canonical_path, content_id, is_primary, reserved_at FROM case_canonical_urls
         UNION ALL
         SELECT 'organization', canonical_path, content_id, is_primary, reserved_at
         FROM organization_canonical_urls ORDER BY type, canonical_path`,
      )
      .all();
    assert.deepEqual(afterCanonical.results, beforeCanonical.results);

    // Recreated indexes still enforce their original uniqueness semantics.
    await assert.rejects(
      () =>
        db
          .prepare(
            `INSERT INTO editorial_lifecycle_events
             (attempt_id, entity_type, content_id, operation, entity_label, actor, occurred_at)
             VALUES ('old-delete-attempt', 'case', 'other', 'permanent-delete', 'Outro', 'actor', ?)`,
          )
          .bind(now)
          .run(),
      /UNIQUE constraint failed/,
    );
    await assert.rejects(
      () =>
        db
          .prepare(
            `INSERT INTO editorial_lifecycle_events
             (attempt_id, entity_type, content_id, operation, entity_label, actor, occurred_at)
             VALUES ('new-attempt', 'organization', 'old-deleted-org', 'permanent-delete',
               'Velha Organização outra vez', 'actor', ?)`,
          )
          .bind(now)
          .run(),
      /UNIQUE constraint failed/,
    );

    // The widened CHECK now admits 'event', without weakening any existing value.
    await db
      .prepare(
        `INSERT INTO editorial_lifecycle_events (entity_type, content_id, operation, actor, occurred_at)
         VALUES ('event', 'new-event', 'trash', 'actor', ?)`,
      )
      .bind(now)
      .run();
    await assert.rejects(
      () =>
        db
          .prepare(
            `INSERT INTO editorial_lifecycle_events (entity_type, content_id, operation, actor, occurred_at)
             VALUES ('bogus', 'x', 'trash', 'actor', ?)`,
          )
          .bind(now)
          .run(),
      /CHECK constraint failed/,
    );

    const expectedEventObjects = [
      "events",
      "event_drafts",
      "event_revisions",
      "event_canonical_urls",
      "event_publication_head",
      "event_publication_events",
      "event_media_review_confirmations",
    ];
    const tables = await db
      .prepare(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (${expectedEventObjects
          .map(() => "?")
          .join(", ")})`,
      )
      .bind(...expectedEventObjects)
      .all<{ name: string }>();
    assert.deepEqual(
      tables.results.map((row) => row.name).sort(),
      [...expectedEventObjects].sort(),
    );
  });
});

test("event_canonical_urls admission triggers require the Event root to exist, same as the other three canonical tables", async () => {
  const local = await withEphemeralLocalD1();
  try {
    await assert.rejects(
      () =>
        local.db
          .prepare(
            "INSERT INTO event_canonical_urls (canonical_path, content_id, is_primary, reserved_at) VALUES ('/eventos/ghost', 'ghost', 1, ?)",
          )
          .bind(now)
          .run(),
      /canonical Event owner does not exist/,
    );
    await insertEvent(local.db, "real-event");
    await local.db
      .prepare(
        "INSERT INTO event_canonical_urls (canonical_path, content_id, is_primary, reserved_at) VALUES ('/eventos/real-event', 'real-event', 1, ?)",
      )
      .bind(now)
      .run();
    await insertEvent(local.db, "other-event");
    await assert.rejects(
      () =>
        local.db
          .prepare(
            "UPDATE event_canonical_urls SET content_id = 'ghost-two' WHERE canonical_path = '/eventos/real-event'",
          )
          .run(),
      /canonical Event owner does not exist/,
    );
    await local.db
      .prepare(
        "UPDATE event_canonical_urls SET content_id = 'other-event' WHERE canonical_path = '/eventos/real-event'",
      )
      .run();
  } finally {
    await local.close();
  }
});

test("events_reject_permanently_deleted_identity blocks recreating a permanently deleted Event identity", async () => {
  const local = await withEphemeralLocalD1();
  try {
    await local.db
      .prepare(
        `INSERT INTO editorial_lifecycle_events
         (attempt_id, entity_type, content_id, operation, entity_label, actor, occurred_at)
         VALUES ('deleted-attempt', 'event', 'deleted-event', 'permanent-delete', 'Evento excluído', 'actor', ?)`,
      )
      .bind(now)
      .run();
    await assert.rejects(
      () =>
        local.db
          .prepare("INSERT INTO events (content_id, created_at) VALUES ('deleted-event', ?)")
          .bind(now)
          .run(),
      /Event identity was permanently deleted/,
    );
    // A never-deleted identity is unaffected.
    await local.db
      .prepare("INSERT INTO events (content_id, created_at) VALUES ('fresh-event', ?)")
      .bind(now)
      .run();
  } finally {
    await local.close();
  }
});

test("event_revisions rows are immutable", async () => {
  const local = await withEphemeralLocalD1();
  try {
    await insertEvent(local.db, "immutable-event");
    await local.db
      .prepare(
        `INSERT INTO event_revisions
         (revision_id, content_id, event_json, document_json, organization_snapshots_json,
          content_fingerprint, created_at)
         VALUES ('rev-1', 'immutable-event', '{}', '{}', '[]', 'fp', ?)`,
      )
      .bind(now)
      .run();
    await assert.rejects(
      () =>
        local.db
          .prepare(
            "UPDATE event_revisions SET content_fingerprint = 'changed' WHERE revision_id = 'rev-1'",
          )
          .run(),
      /event_revisions rows are immutable/,
    );
  } finally {
    await local.close();
  }
});

test("event_drafts_require_organization_roots triggers admit only real, resolvable Organization roots", async () => {
  const local = await withEphemeralLocalD1();
  try {
    await local.db
      .prepare("INSERT INTO events (content_id, created_at) VALUES ('org-guarded-event', ?)")
      .bind(now)
      .run();
    await assert.rejects(
      () =>
        local.db
          .prepare(
            `INSERT INTO event_drafts
             (content_id, version, metadata_json, document_json, created_at, updated_at)
             VALUES ('org-guarded-event', 1, ?, ?, ?, ?)`,
          )
          .bind(eventMetadata(["ghost-org"]), document, now, now)
          .run(),
      /Event Organization root does not exist/,
    );
    await insertOrganization(local.db, "real-org");
    await local.db
      .prepare(
        `INSERT INTO event_drafts
         (content_id, version, metadata_json, document_json, created_at, updated_at)
         VALUES ('org-guarded-event', 1, ?, ?, ?, ?)`,
      )
      .bind(eventMetadata(["real-org"]), document, now, now)
      .run();
    await assert.rejects(
      () =>
        local.db
          .prepare(
            "UPDATE event_drafts SET metadata_json = ? WHERE content_id = 'org-guarded-event'",
          )
          .bind(eventMetadata(["ghost-org-2"]))
          .run(),
      /Event Organization root does not exist/,
    );
  } finally {
    await local.close();
  }
});

test("article_drafts relationship-root triggers admit $.eventIds without weakening caseIds/organizationRefs checks", async () => {
  const local = await withEphemeralLocalD1();
  try {
    await assert.rejects(
      () =>
        local.db
          .prepare(
            `INSERT INTO article_drafts
             (content_id, version, kind, metadata_json, document_json, created_at, updated_at)
             VALUES ('article-ghost-event', 1, 'release', ?, ?, ?, ?)`,
          )
          .bind(articleMetadata([], [], ["ghost-event"]), document, now, now)
          .run(),
      /Article relationship root does not exist/,
    );
    await assert.rejects(
      () =>
        local.db
          .prepare(
            `INSERT INTO article_drafts
             (content_id, version, kind, metadata_json, document_json, created_at, updated_at)
             VALUES ('article-ghost-case', 1, 'release', ?, ?, ?, ?)`,
          )
          .bind(articleMetadata(["ghost-case"], [], []), document, now, now)
          .run(),
      /Article relationship root does not exist/,
    );
    await insertEvent(local.db, "real-event-for-article");
    await local.db
      .prepare(
        `INSERT INTO articles (content_id, kind, created_at) VALUES ('article-real-event', 'release', ?)`,
      )
      .bind(now)
      .run();
    await local.db
      .prepare(
        `INSERT INTO article_drafts
         (content_id, version, kind, metadata_json, document_json, created_at, updated_at)
         VALUES ('article-real-event', 1, 'release', ?, ?, ?, ?)`,
      )
      .bind(articleMetadata([], [], ["real-event-for-article"]), document, now, now)
      .run();
    await assert.rejects(
      () =>
        local.db
          .prepare(
            "UPDATE article_drafts SET metadata_json = ? WHERE content_id = 'article-real-event'",
          )
          .bind(articleMetadata([], [], ["ghost-event-2"]))
          .run(),
      /Article relationship root does not exist/,
    );
  } finally {
    await local.close();
  }
});

test("case_drafts Organization-root trigger admits $.eventIds and tolerates metadata with no eventIds key at all", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const root = (id: string) =>
      local.db
        .prepare("INSERT INTO cases (content_id, created_at) VALUES (?, ?)")
        .bind(id, now)
        .run();

    // Case draft metadata never having an eventIds key (today's real shape,
    // pre-Slice-B) must remain a valid, unblocked save — json_each() on a
    // missing JSON path yields zero rows, not an error.
    await root("case-no-event-key");
    await local.db
      .prepare(
        `INSERT INTO case_drafts
         (content_id, version, metadata_json, document_json, created_at, updated_at)
         VALUES ('case-no-event-key', 1, ?, ?, ?, ?)`,
      )
      .bind(
        JSON.stringify({ title: "Case", slug: "case", organizationRefs: [] }),
        document,
        now,
        now,
      )
      .run();

    await root("case-ghost-event");
    await assert.rejects(
      () =>
        local.db
          .prepare(
            `INSERT INTO case_drafts
             (content_id, version, metadata_json, document_json, created_at, updated_at)
             VALUES ('case-ghost-event', 1, ?, ?, ?, ?)`,
          )
          .bind(caseMetadata([], ["ghost-event"]), document, now, now)
          .run(),
      /Case Organization root does not exist/,
    );
    await insertEvent(local.db, "real-event-for-case");
    await root("case-real-event");
    await local.db
      .prepare(
        `INSERT INTO case_drafts
         (content_id, version, metadata_json, document_json, created_at, updated_at)
         VALUES ('case-real-event', 1, ?, ?, ?, ?)`,
      )
      .bind(caseMetadata([], ["real-event-for-case"]), document, now, now)
      .run();
    await assert.rejects(
      () =>
        local.db
          .prepare("UPDATE case_drafts SET metadata_json = ? WHERE content_id = 'case-real-event'")
          .bind(caseMetadata([], ["ghost-event-2"]))
          .run(),
      /Case Organization root does not exist/,
    );
    // Existing organizationRefs check remains fully enforced.
    await root("case-ghost-org");
    await assert.rejects(
      () =>
        local.db
          .prepare(
            `INSERT INTO case_drafts
             (content_id, version, metadata_json, document_json, created_at, updated_at)
             VALUES ('case-ghost-org', 1, ?, ?, ?, ?)`,
          )
          .bind(caseMetadata(["ghost-org"]), document, now, now)
          .run(),
      /Case Organization root does not exist/,
    );
  } finally {
    await local.close();
  }
});
