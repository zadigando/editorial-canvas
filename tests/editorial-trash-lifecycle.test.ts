import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Miniflare } from "miniflare";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";
import { applyMigrations, loadMigrationsFromDisk } from "../src/server/editorial/db/migrate.ts";
import {
  createArticleDraft,
  getArticleDraft,
} from "../src/server/editorial/persistence/article-drafts.ts";
import { createCaseDraft, getCaseDraft } from "../src/server/editorial/persistence/cases.ts";
import {
  createOrganizationDraft,
  getOrganizationDraft,
} from "../src/server/editorial/persistence/organizations.ts";
import {
  getCaseTrashDependencySummary,
  getOrganizationTrashDependencySummary,
  listTrashedArticles,
  listTrashedCases,
  listTrashedOrganizations,
  restoreArticleDraft,
  restoreCaseDraft,
  restoreOrganizationDraft,
  trashArticleDraft,
  trashCaseDraft,
  trashOrganizationDraft,
  type TrashLifecycleOutcome,
} from "../src/server/editorial/persistence/trash-lifecycle.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";

const createdAt = "2026-09-12T10:00:00Z";
const trashedAt = "2026-09-12T11:00:00Z";
const restoredAt = "2026-09-12T12:00:00Z";
const actor = "cloudflare-access:https://example.cloudflareaccess.com#editor";
const document: EditorialDocument = { version: 2, blocks: [] };

const articleMetadata = (
  title: string,
  caseIds: string[] = [],
  organizationIds: string[] = [],
) => ({
  title,
  organizationRefs: organizationIds.map((organizationId) => ({
    organizationId,
    role: "mentioned" as const,
  })),
  caseIds,
  eventIds: [],
  taxonomyRefs: [],
});

async function createArticle(
  db: D1Database,
  id: string,
  caseIds: string[] = [],
  orgIds: string[] = [],
) {
  return createArticleDraft(db, {
    contentId: id,
    kind: "release",
    metadata: articleMetadata(id, caseIds, orgIds),
    document,
    now: createdAt,
  });
}

async function createCase(db: D1Database, id: string, organizationIds: string[] = []) {
  return createCaseDraft(db, {
    contentId: id,
    metadata: {
      title: id,
      slug: id,
      organizationRefs: organizationIds.map((organizationId) => ({
        organizationId,
        role: "operation-client" as const,
      })),
      eventIds: [],
    },
    document,
    now: createdAt,
  });
}

async function createOrganization(db: D1Database, id: string) {
  return createOrganizationDraft(db, {
    contentId: id,
    metadata: { name: id, slug: id, mmRelationship: { status: "unclassified" } },
    now: createdAt,
  });
}

async function lifecycleEvents(db: D1Database, type: string, id: string) {
  return (
    await db
      .prepare(
        `SELECT operation, actor, occurred_at FROM editorial_lifecycle_events
         WHERE entity_type = ? AND content_id = ? ORDER BY id`,
      )
      .bind(type, id)
      .all<{ operation: string; actor: string; occurred_at: string }>()
  ).results;
}

async function installPublicationHead(
  db: D1Database,
  type: "article" | "case" | "organization",
  id: string,
) {
  const revisionId = `${id}-revision`;
  if (type === "article") {
    await db
      .prepare(
        `INSERT INTO article_revisions
         (revision_id, content_id, article_json, document_json, trace_json, binding_json,
          normalization_status, metadata_fingerprint, body_fingerprint, created_at)
         VALUES (?, ?, '{}', '{}', '{}', '{}', 'complete', 'metadata', 'body', ?)`,
      )
      .bind(revisionId, id, createdAt)
      .run();
    await db
      .prepare(
        `INSERT INTO article_publication_head
         (content_id, revision_id, assembly_id, published_at) VALUES (?, ?, ?, ?)`,
      )
      .bind(id, revisionId, `${id}-assembly`, createdAt)
      .run();
  } else if (type === "case") {
    await db
      .prepare(
        `INSERT INTO case_revisions
         (revision_id, content_id, case_json, document_json, organization_snapshots_json,
          content_fingerprint, created_at) VALUES (?, ?, '{}', '{}', '[]', 'fingerprint', ?)`,
      )
      .bind(revisionId, id, createdAt)
      .run();
    await db
      .prepare(
        `INSERT INTO case_publication_head (content_id, revision_id, published_at)
         VALUES (?, ?, ?)`,
      )
      .bind(id, revisionId, createdAt)
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO organization_revisions
         (revision_id, content_id, organization_json, content_fingerprint, created_at)
         VALUES (?, ?, '{}', 'fingerprint', ?)`,
      )
      .bind(revisionId, id, createdAt)
      .run();
    await db
      .prepare(
        `INSERT INTO organization_publication_head (content_id, revision_id, published_at)
         VALUES (?, ?, ?)`,
      )
      .bind(id, revisionId, createdAt)
      .run();
  }
  return revisionId;
}

test("real 0007 migration applies fresh and upgrades pre-0007 draft rows to active NULL trash state", async () => {
  const migrationsDir = new URL("../src/server/editorial/db/migrations", import.meta.url).pathname;
  const all = loadMigrationsFromDisk(migrationsDir);
  assert.ok(all.some((migration) => migration.filename === "0007_trash_lifecycle.sql"));

  const fresh = await withEphemeralLocalD1();
  try {
    assert.ok(fresh.migrations.applied.includes("0007_trash_lifecycle.sql"));
    const columns = await fresh.db
      .prepare("SELECT name FROM pragma_table_info('article_drafts') WHERE name LIKE 'trashed_%'")
      .all<{ name: string }>();
    assert.deepEqual(columns.results.map((row) => row.name).sort(), ["trashed_at", "trashed_by"]);
    const table = await fresh.db
      .prepare(
        "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'editorial_lifecycle_events'",
      )
      .first<{ sql: string }>();
    assert.ok(table?.sql.includes("'trash', 'restore'"));
    assert.ok(!table?.sql.includes("REFERENCES"));
  } finally {
    await fresh.close();
  }

  const persistDir = mkdtempSync(path.join(tmpdir(), "mm-trash-upgrade-"));
  const mf = new Miniflare({
    modules: true,
    cf: false,
    script: "export default { async fetch() { return new Response('ok'); } }",
    d1Databases: { DB: "mm-trash-upgrade" },
    d1Persist: persistDir,
  });
  try {
    const db = (await mf.getD1Database("DB")) as unknown as D1Database;
    const through0006 = all.filter(
      (migration) => migration.filename <= "0006_home_case_curation.sql",
    );
    const through0007 = all.filter((migration) => migration.filename <= "0007_trash_lifecycle.sql");
    await applyMigrations(db, through0006);
    await db.batch([
      db
        .prepare(
          "INSERT INTO articles (content_id, kind, created_at) VALUES ('old-article', 'release', ?)",
        )
        .bind(createdAt),
      db
        .prepare(
          "INSERT INTO article_drafts (content_id, version, kind, metadata_json, document_json, created_at, updated_at) VALUES ('old-article', 1, 'release', ?, ?, ?, ?)",
        )
        .bind(
          JSON.stringify(articleMetadata("Old article")),
          JSON.stringify(document),
          createdAt,
          createdAt,
        ),
      db
        .prepare("INSERT INTO cases (content_id, created_at) VALUES ('old-case', ?)")
        .bind(createdAt),
      db
        .prepare(
          "INSERT INTO case_drafts (content_id, version, metadata_json, document_json, created_at, updated_at) VALUES ('old-case', 1, ?, ?, ?, ?)",
        )
        .bind(
          JSON.stringify({ title: "Old case", slug: "old-case", organizationRefs: [] }),
          JSON.stringify(document),
          createdAt,
          createdAt,
        ),
      db
        .prepare("INSERT INTO organizations (content_id, created_at) VALUES ('old-org', ?)")
        .bind(createdAt),
      db
        .prepare(
          "INSERT INTO organization_drafts (content_id, version, metadata_json, created_at, updated_at) VALUES ('old-org', 1, ?, ?, ?)",
        )
        .bind(
          JSON.stringify({
            name: "Old org",
            slug: "old-org",
            mmRelationship: { status: "unclassified" },
          }),
          createdAt,
          createdAt,
        ),
    ]);
    const upgrade = await applyMigrations(db, through0007);
    assert.deepEqual(upgrade.applied, ["0007_trash_lifecycle.sql"]);
    assert.deepEqual(
      upgrade.skipped,
      through0006.map((migration) => migration.filename),
    );
    for (const table of ["article_drafts", "case_drafts", "organization_drafts"]) {
      const row = await db
        .prepare(`SELECT trashed_at, trashed_by FROM ${table}`)
        .first<{ trashed_at: string | null; trashed_by: string | null }>();
      assert.deepEqual(row, { trashed_at: null, trashed_by: null });
    }
  } finally {
    await mf.dispose();
    rmSync(persistDir, { recursive: true, force: true });
  }
});

type EntityHarness = {
  type: "article" | "case" | "organization";
  create(
    db: D1Database,
    id: string,
  ): Promise<{ version: number; trashedAt: string | null; trashedBy: string | null }>;
  get(
    db: D1Database,
    id: string,
  ): Promise<{ version: number; trashedAt: string | null; trashedBy: string | null } | null>;
  trash(
    db: D1Database,
    input: { contentId: string; expectedVersion: number; actor: string; now: string },
  ): Promise<TrashLifecycleOutcome>;
  restore(
    db: D1Database,
    input: { contentId: string; expectedVersion: number; actor: string; now: string },
  ): Promise<TrashLifecycleOutcome>;
};

const entities: EntityHarness[] = [
  {
    type: "article",
    create: createArticle,
    get: getArticleDraft,
    trash: trashArticleDraft,
    restore: restoreArticleDraft,
  },
  {
    type: "case",
    create: createCase,
    get: getCaseDraft,
    trash: trashCaseDraft,
    restore: restoreCaseDraft,
  },
  {
    type: "organization",
    create: createOrganization,
    get: getOrganizationDraft,
    trash: trashOrganizationDraft,
    restore: restoreOrganizationDraft,
  },
];

for (const entity of entities) {
  test(`${entity.type} Trash/Restore is optimistic, idempotent and writes exactly one event per successful transition`, async () => {
    const local = await withEphemeralLocalD1();
    const id = `${entity.type}-lifecycle`;
    try {
      assert.deepEqual(
        await entity.trash(local.db, {
          contentId: id,
          expectedVersion: 1,
          actor,
          now: trashedAt,
        }),
        { ok: false, reason: "not-found" },
      );
      const created = await entity.create(local.db, id);
      assert.deepEqual(
        { trashedAt: created.trashedAt, trashedBy: created.trashedBy },
        { trashedAt: null, trashedBy: null },
      );
      assert.deepEqual(
        await entity.trash(local.db, { contentId: id, expectedVersion: 99, actor, now: trashedAt }),
        { ok: false, reason: "conflict" },
      );
      assert.equal((await entity.get(local.db, id))?.version, 1);
      assert.deepEqual(await lifecycleEvents(local.db, entity.type, id), []);

      assert.deepEqual(
        await entity.trash(local.db, { contentId: id, expectedVersion: 1, actor, now: trashedAt }),
        { ok: true, changed: true },
      );
      assert.deepEqual(await entity.get(local.db, id), {
        ...created,
        version: 2,
        trashedAt,
        trashedBy: actor,
      });
      assert.deepEqual(await lifecycleEvents(local.db, entity.type, id), [
        { operation: "trash", actor, occurred_at: trashedAt },
      ]);

      assert.deepEqual(
        await entity.trash(local.db, { contentId: id, expectedVersion: 2, actor, now: trashedAt }),
        { ok: false, reason: "already-trashed" },
      );
      assert.equal((await entity.get(local.db, id))?.version, 2);

      assert.deepEqual(
        await entity.restore(local.db, {
          contentId: id,
          expectedVersion: 1,
          actor,
          now: restoredAt,
        }),
        { ok: false, reason: "conflict" },
      );
      assert.deepEqual(
        await entity.restore(local.db, {
          contentId: id,
          expectedVersion: 2,
          actor,
          now: restoredAt,
        }),
        { ok: true, changed: true },
      );
      assert.deepEqual(await entity.get(local.db, id), {
        ...created,
        version: 3,
        trashedAt: null,
        trashedBy: null,
      });
      assert.deepEqual(await lifecycleEvents(local.db, entity.type, id), [
        { operation: "trash", actor, occurred_at: trashedAt },
        { operation: "restore", actor, occurred_at: restoredAt },
      ]);
      assert.deepEqual(
        await entity.restore(local.db, {
          contentId: id,
          expectedVersion: 3,
          actor,
          now: restoredAt,
        }),
        { ok: false, reason: "not-trashed" },
      );
      assert.equal((await entity.get(local.db, id))?.version, 3);
      assert.equal((await lifecycleEvents(local.db, entity.type, id)).length, 2);
      const headTable =
        entity.type === "article" ? "article_publication_head" : `${entity.type}_publication_head`;
      assert.equal(
        await local.db
          .prepare(`SELECT content_id FROM ${headTable} WHERE content_id = ?`)
          .bind(id)
          .first(),
        null,
      );
    } finally {
      await local.close();
    }
  });

  test(`${entity.type} Trash blocks a live publication head without changing public or audit state`, async () => {
    const local = await withEphemeralLocalD1();
    const id = `${entity.type}-published`;
    try {
      await entity.create(local.db, id);
      const revisionId = await installPublicationHead(local.db, entity.type, id);
      assert.deepEqual(
        await entity.trash(local.db, { contentId: id, expectedVersion: 1, actor, now: trashedAt }),
        { ok: false, reason: "blocked" },
      );
      assert.deepEqual(
        await entity.get(local.db, id).then((draft) => ({
          version: draft?.version,
          trashedAt: draft?.trashedAt,
          trashedBy: draft?.trashedBy,
        })),
        { version: 1, trashedAt: null, trashedBy: null },
      );
      const head = await local.db
        .prepare(
          `SELECT revision_id FROM ${entity.type === "article" ? "article" : entity.type}_publication_head WHERE content_id = ?`,
        )
        .bind(id)
        .first<{ revision_id: string }>();
      assert.equal(head?.revision_id, revisionId);
      assert.deepEqual(await lifecycleEvents(local.db, entity.type, id), []);
    } finally {
      await local.close();
    }
  });
}

test("trashed lists contain only trashed drafts and Restore removes the Article", async () => {
  const local = await withEphemeralLocalD1();
  try {
    await createArticle(local.db, "article-active");
    await createArticle(local.db, "article-trashed");
    await createCase(local.db, "case-active");
    await createCase(local.db, "case-trashed");
    await createOrganization(local.db, "org-active");
    await createOrganization(local.db, "org-trashed");
    await trashArticleDraft(local.db, {
      contentId: "article-trashed",
      expectedVersion: 1,
      actor,
      now: trashedAt,
    });
    await trashCaseDraft(local.db, {
      contentId: "case-trashed",
      expectedVersion: 1,
      actor,
      now: trashedAt,
    });
    await trashOrganizationDraft(local.db, {
      contentId: "org-trashed",
      expectedVersion: 1,
      actor,
      now: trashedAt,
    });

    assert.deepEqual(
      (await listTrashedArticles(local.db)).items.map((item) => item.id),
      ["article-trashed"],
    );
    assert.deepEqual(
      (await listTrashedCases(local.db)).items.map((item) => item.id),
      ["case-trashed"],
    );
    assert.deepEqual(
      (await listTrashedOrganizations(local.db)).items.map((item) => item.id),
      ["org-trashed"],
    );
    assert.equal((await listTrashedArticles(local.db)).items[0]?.situation, "draft");
    await restoreArticleDraft(local.db, {
      contentId: "article-trashed",
      expectedVersion: 2,
      actor,
      now: restoredAt,
    });
    assert.deepEqual((await listTrashedArticles(local.db)).items, []);
  } finally {
    await local.close();
  }
});

test("dependency summaries count current draft relationships and Trash detaches nothing", async () => {
  const local = await withEphemeralLocalD1();
  try {
    await createOrganization(local.db, "org-dependency");
    await createCase(local.db, "case-dependency", ["org-dependency"]);
    await createArticle(local.db, "article-dependency", ["case-dependency"], ["org-dependency"]);
    await local.db
      .prepare("INSERT INTO home_case_curation (content_id, position) VALUES (?, 2)")
      .bind("case-dependency")
      .run();
    const articleBefore = await local.db
      .prepare("SELECT metadata_json FROM article_drafts WHERE content_id = 'article-dependency'")
      .first<{ metadata_json: string }>();
    const caseBefore = await local.db
      .prepare("SELECT metadata_json FROM case_drafts WHERE content_id = 'case-dependency'")
      .first<{ metadata_json: string }>();

    assert.deepEqual(await getCaseTrashDependencySummary(local.db, "case-dependency"), {
      homeCurationPosition: 2,
      relatedArticleDraftCount: 1,
    });
    assert.deepEqual(await getOrganizationTrashDependencySummary(local.db, "org-dependency"), {
      referencedByCaseCount: 1,
      referencedByArticleCount: 1,
    });
    await trashCaseDraft(local.db, {
      contentId: "case-dependency",
      expectedVersion: 1,
      actor,
      now: trashedAt,
    });
    await trashOrganizationDraft(local.db, {
      contentId: "org-dependency",
      expectedVersion: 1,
      actor,
      now: trashedAt,
    });

    assert.deepEqual(
      await local.db.prepare("SELECT content_id, position FROM home_case_curation").first(),
      { content_id: "case-dependency", position: 2 },
    );
    assert.deepEqual(
      await local.db
        .prepare("SELECT metadata_json FROM article_drafts WHERE content_id = 'article-dependency'")
        .first(),
      articleBefore,
    );
    assert.deepEqual(
      await local.db
        .prepare("SELECT metadata_json FROM case_drafts WHERE content_id = 'case-dependency'")
        .first(),
      caseBefore,
    );
  } finally {
    await local.close();
  }
});

test("event-first guards observe pre-mutation state and a later SQL failure rolls the audit insert back", async () => {
  const local = await withEphemeralLocalD1();
  try {
    await createArticle(local.db, "event-first");
    await local.db
      .prepare(
        `CREATE TRIGGER prove_trash_event_first BEFORE INSERT ON editorial_lifecycle_events
        WHEN NEW.content_id = 'event-first' AND NEW.operation = 'trash'
        AND (SELECT trashed_at FROM article_drafts WHERE content_id = NEW.content_id) IS NOT NULL
        BEGIN SELECT RAISE(ABORT, 'trash state changed before audit'); END`,
      )
      .run();
    assert.deepEqual(
      await trashArticleDraft(local.db, {
        contentId: "event-first",
        expectedVersion: 1,
        actor,
        now: trashedAt,
      }),
      { ok: true, changed: true },
    );
    await local.db
      .prepare(
        `CREATE TRIGGER prove_restore_event_first BEFORE INSERT ON editorial_lifecycle_events
        WHEN NEW.content_id = 'event-first' AND NEW.operation = 'restore'
        AND (SELECT trashed_at FROM article_drafts WHERE content_id = NEW.content_id) IS NULL
        BEGIN SELECT RAISE(ABORT, 'restore state changed before audit'); END`,
      )
      .run();
    assert.deepEqual(
      await restoreArticleDraft(local.db, {
        contentId: "event-first",
        expectedVersion: 2,
        actor,
        now: restoredAt,
      }),
      { ok: true, changed: true },
    );

    await createArticle(local.db, "rollback-after-event");
    await local.db
      .prepare(
        `CREATE TRIGGER reject_trash_update BEFORE UPDATE ON article_drafts
        WHEN OLD.content_id = 'rollback-after-event' AND NEW.trashed_at IS NOT NULL
        BEGIN SELECT RAISE(ABORT, 'forced later statement failure'); END`,
      )
      .run();
    await assert.rejects(() =>
      trashArticleDraft(local.db, {
        contentId: "rollback-after-event",
        expectedVersion: 1,
        actor,
        now: trashedAt,
      }),
    );
    assert.deepEqual(
      await getArticleDraft(local.db, "rollback-after-event").then((draft) => ({
        version: draft?.version,
        trashedAt: draft?.trashedAt,
      })),
      { version: 1, trashedAt: null },
    );
    assert.deepEqual(await lifecycleEvents(local.db, "article", "rollback-after-event"), []);
  } finally {
    await local.close();
  }
});
