import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";
import {
  createArticleDraft,
  getArticleDraft,
} from "../src/server/editorial/persistence/article-drafts.ts";
import {
  createCaseDraft,
  getCaseDraft,
  readPublicCase,
} from "../src/server/editorial/persistence/cases.ts";
import { reserveCanonicalPath } from "../src/server/editorial/persistence/canonical-urls.ts";
import { CorruptPersistedDataError } from "../src/server/editorial/persistence/errors.ts";
import {
  createOrganizationDraft,
  getOrganizationDraft,
  readPublicOrganization,
} from "../src/server/editorial/persistence/organizations.ts";
import {
  permanentlyDeleteArticle,
  permanentlyDeleteCase,
  permanentlyDeleteOrganization,
  type PermanentDeleteInput,
} from "../src/server/editorial/persistence/permanent-delete.ts";
import { readPublicArticle } from "../src/server/editorial/persistence/public-read.ts";
import {
  restoreArticleDraft,
  restoreCaseDraft,
  restoreOrganizationDraft,
  trashArticleDraft,
  trashCaseDraft,
  trashOrganizationDraft,
} from "../src/server/editorial/persistence/trash-lifecycle.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";

const createdAt = "2026-09-12T10:00:00Z";
const trashedAt = "2026-09-12T11:00:00Z";
const deletedAt = "2026-09-12T12:00:00Z";
const restoredAt = "2026-09-12T13:00:00Z";
const actor = "cloudflare-access:https://example.cloudflareaccess.com#editor";
const document: EditorialDocument = { version: 2, blocks: [] };
const mediaId = "native-image:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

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
  organizationIds: string[] = [],
) {
  return createArticleDraft(db, {
    contentId: id,
    kind: "release",
    metadata: articleMetadata(id, caseIds, organizationIds),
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

async function seedMediaAsset(db: D1Database) {
  await db
    .prepare(
      `INSERT OR IGNORE INTO media_assets
       (media_id, object_key, content_hash, mime_type, byte_size, width, height,
        uploaded_by, created_at)
       VALUES (?, 'objects/shared.webp', 'hash', 'image/webp', 10, 10, 10, 'uploader', ?)`,
    )
    .bind(mediaId, createdAt)
    .run();
}

type EntityType = "article" | "case" | "organization";

const tables = {
  article: {
    root: "articles",
    draft: "article_drafts",
    revision: "article_revisions",
    event: "publication_events",
    confirmation: "media_review_confirmations",
    confirmationTarget: "article.cover",
    canonical: "canonical_urls",
    canonicalPath: "/releases/deleted-article",
    aliasPath: "/legacy/deleted-article",
  },
  case: {
    root: "cases",
    draft: "case_drafts",
    revision: "case_revisions",
    event: "case_publication_events",
    confirmation: "case_media_review_confirmations",
    confirmationTarget: "case.cover",
    canonical: "case_canonical_urls",
    canonicalPath: "/cases/deleted-case",
    aliasPath: "/legacy/deleted-case",
  },
  organization: {
    root: "organizations",
    draft: "organization_drafts",
    revision: "organization_revisions",
    event: "organization_publication_events",
    confirmation: "organization_media_review_confirmations",
    confirmationTarget: "organization.logo",
    canonical: "organization_canonical_urls",
    canonicalPath: "/clientes/deleted-organization",
    aliasPath: "/legacy/deleted-organization",
  },
} as const;

async function seedOwnedHistory(db: D1Database, type: EntityType, id: string) {
  const config = tables[type];
  const revisionId = `${id}-revision`;
  await seedMediaAsset(db);
  if (type === "article") {
    await db.batch([
      db
        .prepare(
          `INSERT INTO article_revisions
           (revision_id, content_id, article_json, document_json, trace_json, binding_json,
            normalization_status, metadata_fingerprint, body_fingerprint, created_at)
           VALUES (?, ?, '{}', '{}', '{}', '{}', 'complete', 'metadata', 'body', ?)`,
        )
        .bind(revisionId, id, createdAt),
      db
        .prepare(
          `INSERT INTO publication_events
           (content_id, revision_id, operation, actor, occurred_at)
           VALUES (?, ?, 'publish', ?, ?), (?, ?, 'withdraw', ?, ?)`,
        )
        .bind(id, revisionId, actor, createdAt, id, revisionId, actor, createdAt),
      db
        .prepare(
          `INSERT INTO media_review_confirmations (content_id, target, media_id)
           VALUES (?, 'article.cover', ?)`,
        )
        .bind(id, mediaId),
    ]);
  } else if (type === "case") {
    await db.batch([
      db
        .prepare(
          `INSERT INTO case_revisions
           (revision_id, content_id, case_json, document_json, organization_snapshots_json,
            content_fingerprint, created_at)
           VALUES (?, ?, '{}', '{}', '[]', 'fingerprint', ?)`,
        )
        .bind(revisionId, id, createdAt),
      db
        .prepare(
          `INSERT INTO case_publication_events
           (content_id, revision_id, operation, actor, occurred_at)
           VALUES (?, ?, 'publish', ?, ?), (?, ?, 'withdraw', ?, ?)`,
        )
        .bind(id, revisionId, actor, createdAt, id, revisionId, actor, createdAt),
      db
        .prepare(
          `INSERT INTO case_media_review_confirmations (content_id, target, media_id)
           VALUES (?, 'case.cover', ?)`,
        )
        .bind(id, mediaId),
    ]);
  } else {
    await db.batch([
      db
        .prepare(
          `INSERT INTO organization_revisions
           (revision_id, content_id, organization_json, content_fingerprint, created_at)
           VALUES (?, ?, '{}', 'fingerprint', ?)`,
        )
        .bind(revisionId, id, createdAt),
      db
        .prepare(
          `INSERT INTO organization_publication_events
           (content_id, revision_id, operation, actor, occurred_at)
           VALUES (?, ?, 'publish', ?, ?), (?, ?, 'withdraw', ?, ?)`,
        )
        .bind(id, revisionId, actor, createdAt, id, revisionId, actor, createdAt),
      db
        .prepare(
          `INSERT INTO organization_media_review_confirmations
           (content_id, target, media_id) VALUES (?, 'organization.logo', ?)`,
        )
        .bind(id, mediaId),
    ]);
  }
  await db.batch([
    db
      .prepare(
        `INSERT INTO ${config.canonical}
         (canonical_path, content_id, is_primary, reserved_at) VALUES (?, ?, 1, ?)`,
      )
      .bind(config.canonicalPath, id, createdAt),
    db
      .prepare(
        `INSERT INTO ${config.canonical}
         (canonical_path, content_id, is_primary, reserved_at) VALUES (?, ?, 0, ?)`,
      )
      .bind(config.aliasPath, id, createdAt),
  ]);
}

async function count(db: D1Database, table: string, value?: string, column = "content_id") {
  const statement = db.prepare(
    `SELECT COUNT(*) AS total FROM ${table}${value ? ` WHERE ${column} = ?` : ""}`,
  );
  const row = await (value ? statement.bind(value) : statement).first<{ total: number }>();
  return Number(row?.total ?? 0);
}

const permanentInput = (id: string, attemptId: string, expectedVersion = 2) =>
  ({
    contentId: id,
    expectedVersion,
    actor,
    now: deletedAt,
    attemptId,
  }) satisfies PermanentDeleteInput;

async function installUnexpectedHead(db: D1Database, type: EntityType, id: string) {
  const revisionId = `${id}-live`;
  if (type === "article") {
    await db
      .prepare(
        `INSERT INTO article_revisions
         (revision_id, content_id, article_json, document_json, trace_json, binding_json,
          normalization_status, metadata_fingerprint, body_fingerprint, created_at)
         VALUES (?, ?, '{}', '{}', '{}', '{}', 'complete', 'm', 'b', ?)`,
      )
      .bind(revisionId, id, createdAt)
      .run();
    await db
      .prepare(
        `INSERT INTO article_publication_head
         (content_id, revision_id, assembly_id, published_at) VALUES (?, ?, 'assembly', ?)`,
      )
      .bind(id, revisionId, createdAt)
      .run();
  } else if (type === "case") {
    await db
      .prepare(
        `INSERT INTO case_revisions
         (revision_id, content_id, case_json, document_json, organization_snapshots_json,
          content_fingerprint, created_at) VALUES (?, ?, '{}', '{}', '[]', 'f', ?)`,
      )
      .bind(revisionId, id, createdAt)
      .run();
    await db
      .prepare(
        "INSERT INTO case_publication_head (content_id, revision_id, published_at) VALUES (?, ?, ?)",
      )
      .bind(id, revisionId, createdAt)
      .run();
  } else {
    await db
      .prepare(
        `INSERT INTO organization_revisions
         (revision_id, content_id, organization_json, content_fingerprint, created_at)
         VALUES (?, ?, '{}', 'f', ?)`,
      )
      .bind(revisionId, id, createdAt)
      .run();
    await db
      .prepare(
        `INSERT INTO organization_publication_head
         (content_id, revision_id, published_at) VALUES (?, ?, ?)`,
      )
      .bind(id, revisionId, createdAt)
      .run();
  }
}

function withBeforeBatch(db: D1Database, operation: () => Promise<unknown>): D1Database {
  let intercepted = false;
  return new Proxy(db, {
    get(target, property, receiver) {
      if (property === "batch")
        return async (statements: Parameters<D1Database["batch"]>[0]) => {
          if (!intercepted) {
            intercepted = true;
            await operation();
          }
          return target.batch(statements);
        };
      const current = Reflect.get(target, property, receiver) as unknown;
      return typeof current === "function" ? current.bind(target) : current;
    },
  });
}

const entityHarnesses = [
  {
    type: "article" as const,
    create: createArticle,
    get: getArticleDraft,
    trash: trashArticleDraft,
    restore: restoreArticleDraft,
    remove: permanentlyDeleteArticle,
    readPublic: (db: D1Database, path: string) => readPublicArticle(db, path),
  },
  {
    type: "case" as const,
    create: createCase,
    get: getCaseDraft,
    trash: trashCaseDraft,
    restore: restoreCaseDraft,
    remove: permanentlyDeleteCase,
    readPublic: readPublicCase,
  },
  {
    type: "organization" as const,
    create: createOrganization,
    get: getOrganizationDraft,
    trash: trashOrganizationDraft,
    restore: restoreOrganizationDraft,
    remove: permanentlyDeleteOrganization,
    readPublic: readPublicOrganization,
  },
];

for (const entity of entityHarnesses) {
  test(`${entity.type} Permanent Delete removes owned history but preserves canonical, audit and shared media`, async () => {
    const local = await withEphemeralLocalD1();
    const id = `deleted-${entity.type}`;
    const config = tables[entity.type];
    try {
      await entity.create(local.db, id);
      await seedOwnedHistory(local.db, entity.type, id);
      const sharedMediaOwner = `shared-media-${entity.type}`;
      await entity.create(local.db, sharedMediaOwner);
      await local.db
        .prepare(
          `INSERT INTO ${config.confirmation} (content_id, target, media_id) VALUES (?, ?, ?)`,
        )
        .bind(sharedMediaOwner, config.confirmationTarget, mediaId)
        .run();
      assert.deepEqual(
        await entity.trash(local.db, {
          contentId: id,
          expectedVersion: 1,
          actor,
          now: trashedAt,
        }),
        { ok: true, changed: true },
      );
      assert.deepEqual(
        await entity.remove(local.db, permanentInput(id, `${entity.type}-attempt`)),
        { ok: true, deleted: true },
      );

      for (const table of [
        config.confirmation,
        config.event,
        config.revision,
        config.draft,
        config.root,
      ])
        assert.equal(await count(local.db, table, id), 0, table);
      assert.equal(await count(local.db, config.canonical, id), 2);
      assert.equal(await count(local.db, "media_assets", mediaId, "media_id"), 1);
      assert.equal(await count(local.db, config.confirmation, sharedMediaOwner), 1);

      const canonical = await local.db
        .prepare(
          `SELECT canonical_path, content_id, is_primary FROM ${config.canonical}
           WHERE content_id = ? ORDER BY canonical_path`,
        )
        .bind(id)
        .all();
      assert.deepEqual(
        canonical.results,
        [
          { canonical_path: config.aliasPath, content_id: id, is_primary: 0 },
          { canonical_path: config.canonicalPath, content_id: id, is_primary: 1 },
        ].sort((left, right) => left.canonical_path.localeCompare(right.canonical_path)),
      );

      const lifecycle = await local.db
        .prepare(
          `SELECT operation, attempt_id, entity_label, actor, occurred_at
           FROM editorial_lifecycle_events
           WHERE entity_type = ? AND content_id = ? ORDER BY id`,
        )
        .bind(entity.type, id)
        .all();
      assert.deepEqual(lifecycle.results, [
        {
          operation: "trash",
          attempt_id: null,
          entity_label: null,
          actor,
          occurred_at: trashedAt,
        },
        {
          operation: "permanent-delete",
          attempt_id: `${entity.type}-attempt`,
          entity_label: id,
          actor,
          occurred_at: deletedAt,
        },
      ]);

      assert.equal(await entity.readPublic(local.db, config.canonicalPath), null);
      assert.equal(await entity.get(local.db, id), null);
      assert.deepEqual(
        await entity.restore(local.db, {
          contentId: id,
          expectedVersion: 2,
          actor,
          now: restoredAt,
        }),
        { ok: false, reason: "not-found" },
      );
      assert.deepEqual(await entity.remove(local.db, permanentInput(id, `${entity.type}-second`)), {
        ok: false,
        reason: "not-found",
      });
      assert.equal(await count(local.db, "editorial_lifecycle_events", id), 2);

      await assert.rejects(() => entity.create(local.db, id), /identity was permanently deleted/);
      const replacementId = `${id}-replacement`;
      await entity.create(local.db, replacementId);
      await assert.rejects(
        () =>
          local.db
            .prepare(
              `INSERT INTO ${config.canonical}
               (canonical_path, content_id, is_primary, reserved_at) VALUES (?, ?, 1, ?)`,
            )
            .bind(config.canonicalPath, replacementId, deletedAt)
            .run(),
        /UNIQUE constraint failed/,
      );
    } finally {
      await local.close();
    }
  });
}

test("preconditions, stale versions, Restore races and unexpected live heads never create delete audit residue", async () => {
  for (const entity of entityHarnesses) {
    const local = await withEphemeralLocalD1();
    const activeId = `active-${entity.type}`;
    const publishedId = `published-${entity.type}`;
    const changesId = `changes-${entity.type}`;
    const withdrawnId = `withdrawn-${entity.type}`;
    const raceId = `restore-race-${entity.type}`;
    const headId = `head-${entity.type}`;
    try {
      assert.deepEqual(
        await entity.remove(local.db, permanentInput("missing", `missing-${entity.type}`, 1)),
        { ok: false, reason: "not-found" },
      );
      await entity.create(local.db, activeId);
      assert.deepEqual(
        await entity.remove(local.db, permanentInput(activeId, `active-${entity.type}`, 1)),
        { ok: false, reason: "not-trashed" },
      );

      await entity.create(local.db, publishedId);
      await installUnexpectedHead(local.db, entity.type, publishedId);
      assert.deepEqual(
        await entity.remove(local.db, permanentInput(publishedId, `published-${entity.type}`, 1)),
        { ok: false, reason: "not-trashed" },
      );

      await entity.create(local.db, changesId);
      await installUnexpectedHead(local.db, entity.type, changesId);
      await local.db
        .prepare(`UPDATE ${tables[entity.type].draft} SET version = 2 WHERE content_id = ?`)
        .bind(changesId)
        .run();
      assert.deepEqual(
        await entity.remove(local.db, permanentInput(changesId, `changes-${entity.type}`, 2)),
        { ok: false, reason: "not-trashed" },
      );

      await entity.create(local.db, withdrawnId);
      await seedOwnedHistory(local.db, entity.type, withdrawnId);
      assert.deepEqual(
        await entity.remove(local.db, permanentInput(withdrawnId, `withdrawn-${entity.type}`, 1)),
        { ok: false, reason: "not-trashed" },
      );

      await entity.create(local.db, raceId);
      await entity.trash(local.db, {
        contentId: raceId,
        expectedVersion: 1,
        actor,
        now: trashedAt,
      });
      assert.deepEqual(
        await entity.remove(local.db, permanentInput(raceId, `stale-${entity.type}`, 1)),
        { ok: false, reason: "conflict" },
      );
      await entity.restore(local.db, {
        contentId: raceId,
        expectedVersion: 2,
        actor,
        now: restoredAt,
      });
      assert.deepEqual(
        await entity.remove(local.db, permanentInput(raceId, `restored-${entity.type}`, 2)),
        { ok: false, reason: "conflict" },
      );

      await entity.create(local.db, headId);
      await installUnexpectedHead(local.db, entity.type, headId);
      await local.db
        .prepare(
          `UPDATE ${tables[entity.type].draft}
           SET trashed_at = ?, trashed_by = ? WHERE content_id = ?`,
        )
        .bind(trashedAt, actor, headId)
        .run();
      const blocked = await entity.remove(
        local.db,
        permanentInput(headId, `head-${entity.type}`, 1),
      );
      assert.equal(blocked.ok, false);
      assert.equal(blocked.ok ? null : blocked.reason, "blocked");

      const deleteEvents = await local.db
        .prepare(
          `SELECT COUNT(*) AS total FROM editorial_lifecycle_events
           WHERE entity_type = ? AND operation = 'permanent-delete'`,
        )
        .bind(entity.type)
        .first<{ total: number }>();
      assert.equal(deleteEvents?.total, 0);
    } finally {
      await local.close();
    }
  }
});

test("dependencies written immediately before admission block Permanent Delete atomically", async () => {
  {
    const local = await withEphemeralLocalD1();
    try {
      await createCase(local.db, "race-curated-case");
      await trashCaseDraft(local.db, {
        contentId: "race-curated-case",
        expectedVersion: 1,
        actor,
        now: trashedAt,
      });
      const raced = withBeforeBatch(local.db, () =>
        local.db
          .prepare(
            "INSERT INTO home_case_curation (content_id, position) VALUES ('race-curated-case', 3)",
          )
          .run(),
      );
      assert.deepEqual(
        await permanentlyDeleteCase(raced, permanentInput("race-curated-case", "race-curation")),
        {
          ok: false,
          reason: "blocked",
          blockers: {
            publicationHead: false,
            homeCurationPosition: 3,
            relatedArticleDraftCount: 0,
          },
        },
      );
    } finally {
      await local.close();
    }
  }

  {
    const local = await withEphemeralLocalD1();
    try {
      await createCase(local.db, "race-related-case");
      await createArticle(local.db, "race-article-writer");
      await trashCaseDraft(local.db, {
        contentId: "race-related-case",
        expectedVersion: 1,
        actor,
        now: trashedAt,
      });
      const raced = withBeforeBatch(local.db, () =>
        local.db
          .prepare(
            "UPDATE article_drafts SET metadata_json = ? WHERE content_id = 'race-article-writer'",
          )
          .bind(JSON.stringify(articleMetadata("race-article-writer", ["race-related-case"])))
          .run(),
      );
      const outcome = await permanentlyDeleteCase(
        raced,
        permanentInput("race-related-case", "race-article-relation"),
      );
      assert.ok(!outcome.ok && outcome.reason === "blocked");
      if (!outcome.ok && outcome.reason === "blocked")
        assert.equal(outcome.blockers.relatedArticleDraftCount, 1);
    } finally {
      await local.close();
    }
  }

  {
    const local = await withEphemeralLocalD1();
    try {
      await createOrganization(local.db, "race-related-organization");
      await createCase(local.db, "race-case-writer");
      await trashOrganizationDraft(local.db, {
        contentId: "race-related-organization",
        expectedVersion: 1,
        actor,
        now: trashedAt,
      });
      const raced = withBeforeBatch(local.db, () =>
        local.db
          .prepare("UPDATE case_drafts SET metadata_json = ? WHERE content_id = 'race-case-writer'")
          .bind(
            JSON.stringify({
              title: "race-case-writer",
              slug: "race-case-writer",
              organizationRefs: [
                { organizationId: "race-related-organization", role: "operation-client" },
              ],
            }),
          )
          .run(),
      );
      const outcome = await permanentlyDeleteOrganization(
        raced,
        permanentInput("race-related-organization", "race-case-relation"),
      );
      assert.ok(!outcome.ok && outcome.reason === "blocked");
      if (!outcome.ok && outcome.reason === "blocked")
        assert.equal(outcome.blockers.referencedByCaseCount, 1);
    } finally {
      await local.close();
    }
  }
});

test("Case deletion is blocked by Home curation and active or trashed Article drafts without detaching either", async () => {
  const local = await withEphemeralLocalD1();
  try {
    await createCase(local.db, "blocked-case");
    await createArticle(local.db, "active-article", ["blocked-case"]);
    await createArticle(local.db, "trashed-article", ["blocked-case"]);
    await trashArticleDraft(local.db, {
      contentId: "trashed-article",
      expectedVersion: 1,
      actor,
      now: trashedAt,
    });
    await trashCaseDraft(local.db, {
      contentId: "blocked-case",
      expectedVersion: 1,
      actor,
      now: trashedAt,
    });
    await local.db
      .prepare("INSERT INTO home_case_curation (content_id, position) VALUES ('blocked-case', 2)")
      .run();

    assert.deepEqual(
      await permanentlyDeleteCase(local.db, permanentInput("blocked-case", "blocked-case")),
      {
        ok: false,
        reason: "blocked",
        blockers: {
          publicationHead: false,
          homeCurationPosition: 2,
          relatedArticleDraftCount: 2,
        },
      },
    );
    assert.ok(await getCaseDraft(local.db, "blocked-case"));
    assert.equal(await count(local.db, "home_case_curation", "blocked-case"), 1);
    for (const articleId of ["active-article", "trashed-article"]) {
      const metadata = await local.db
        .prepare("SELECT metadata_json FROM article_drafts WHERE content_id = ?")
        .bind(articleId)
        .first<{ metadata_json: string }>();
      assert.deepEqual(JSON.parse(metadata!.metadata_json).caseIds, ["blocked-case"]);
    }
    assert.equal(await count(local.db, "editorial_lifecycle_events", "blocked-case"), 1);
  } finally {
    await local.close();
  }
});

test("Organization deletion is blocked by Case and Article drafts, including trashed sources, without detaching metadata", async () => {
  const local = await withEphemeralLocalD1();
  try {
    await createOrganization(local.db, "blocked-org");
    await createCase(local.db, "referencing-case", ["blocked-org"]);
    await createArticle(local.db, "referencing-article", [], ["blocked-org"]);
    await trashArticleDraft(local.db, {
      contentId: "referencing-article",
      expectedVersion: 1,
      actor,
      now: trashedAt,
    });
    await trashOrganizationDraft(local.db, {
      contentId: "blocked-org",
      expectedVersion: 1,
      actor,
      now: trashedAt,
    });

    assert.deepEqual(
      await permanentlyDeleteOrganization(local.db, permanentInput("blocked-org", "blocked-org")),
      {
        ok: false,
        reason: "blocked",
        blockers: {
          publicationHead: false,
          referencedByCaseCount: 1,
          referencedByArticleCount: 1,
          referencedByEventCount: 0,
        },
      },
    );
    assert.ok(await getOrganizationDraft(local.db, "blocked-org"));
    const caseRow = await local.db
      .prepare("SELECT metadata_json FROM case_drafts WHERE content_id = 'referencing-case'")
      .first<{ metadata_json: string }>();
    const articleRow = await local.db
      .prepare("SELECT metadata_json FROM article_drafts WHERE content_id = 'referencing-article'")
      .first<{ metadata_json: string }>();
    assert.equal(
      JSON.parse(caseRow!.metadata_json).organizationRefs[0].organizationId,
      "blocked-org",
    );
    assert.equal(
      JSON.parse(articleRow!.metadata_json).organizationRefs[0].organizationId,
      "blocked-org",
    );
  } finally {
    await local.close();
  }
});

test("writes cannot create a JSON or Home dependency after its target was permanently deleted", async () => {
  const local = await withEphemeralLocalD1();
  try {
    await createCase(local.db, "gone-case");
    await createArticle(local.db, "article-writer");
    await trashCaseDraft(local.db, {
      contentId: "gone-case",
      expectedVersion: 1,
      actor,
      now: trashedAt,
    });
    await permanentlyDeleteCase(local.db, permanentInput("gone-case", "gone-case-attempt"));
    await assert.rejects(
      () =>
        local.db
          .prepare(
            "UPDATE article_drafts SET metadata_json = ? WHERE content_id = 'article-writer'",
          )
          .bind(JSON.stringify(articleMetadata("writer", ["gone-case"])))
          .run(),
      /Article relationship root does not exist/,
    );
    await assert.rejects(
      () =>
        local.db
          .prepare("INSERT INTO home_case_curation (content_id, position) VALUES ('gone-case', 1)")
          .run(),
      /FOREIGN KEY constraint failed/,
    );

    await createOrganization(local.db, "gone-org");
    await createCase(local.db, "case-writer");
    await trashOrganizationDraft(local.db, {
      contentId: "gone-org",
      expectedVersion: 1,
      actor,
      now: trashedAt,
    });
    await permanentlyDeleteOrganization(local.db, permanentInput("gone-org", "gone-org-attempt"));
    await assert.rejects(
      () =>
        local.db
          .prepare("UPDATE case_drafts SET metadata_json = ? WHERE content_id = 'case-writer'")
          .bind(
            JSON.stringify({
              title: "case-writer",
              slug: "case-writer",
              organizationRefs: [{ organizationId: "gone-org", role: "operation-client" }],
            }),
          )
          .run(),
      /Case Organization root does not exist/,
    );
  } finally {
    await local.close();
  }
});

test("an invalid persisted label blocks deletion without inventing audit evidence", async () => {
  const local = await withEphemeralLocalD1();
  try {
    await createArticle(local.db, "invalid-label");
    await trashArticleDraft(local.db, {
      contentId: "invalid-label",
      expectedVersion: 1,
      actor,
      now: trashedAt,
    });
    await local.db
      .prepare("UPDATE article_drafts SET metadata_json = ? WHERE content_id = 'invalid-label'")
      .bind(JSON.stringify(articleMetadata("")))
      .run();
    await assert.rejects(
      () => permanentlyDeleteArticle(local.db, permanentInput("invalid-label", "invalid-label")),
      CorruptPersistedDataError,
    );
    assert.equal(await count(local.db, "article_drafts", "invalid-label"), 1);
    assert.equal(await count(local.db, "articles", "invalid-label"), 1);
    const events = await local.db
      .prepare(
        `SELECT COUNT(*) AS total FROM editorial_lifecycle_events
         WHERE content_id = 'invalid-label' AND operation = 'permanent-delete'`,
      )
      .first<{ total: number }>();
    assert.equal(events?.total, 0);
  } finally {
    await local.close();
  }
});

test("a destructive-sequence FK failure rolls back owned deletes and permanent audit atomically", async () => {
  const local = await withEphemeralLocalD1();
  try {
    await createArticle(local.db, "rollback-article");
    await seedOwnedHistory(local.db, "article", "rollback-article");
    await trashArticleDraft(local.db, {
      contentId: "rollback-article",
      expectedVersion: 1,
      actor,
      now: trashedAt,
    });
    await local.db
      .prepare(
        `CREATE TABLE delete_failure_probe (
        content_id TEXT PRIMARY KEY REFERENCES articles (content_id)
      )`,
      )
      .run();
    await local.db
      .prepare("INSERT INTO delete_failure_probe (content_id) VALUES ('rollback-article')")
      .run();

    await assert.rejects(
      () =>
        permanentlyDeleteArticle(local.db, permanentInput("rollback-article", "rollback-attempt")),
      /FOREIGN KEY constraint failed/,
    );
    for (const table of [
      "articles",
      "article_drafts",
      "article_revisions",
      "publication_events",
      "media_review_confirmations",
    ])
      assert.ok((await count(local.db, table, "rollback-article")) > 0, table);
    assert.equal(await count(local.db, "editorial_lifecycle_events", "rollback-article"), 1);
    assert.equal(await count(local.db, "canonical_urls", "rollback-article"), 2);
  } finally {
    await local.close();
  }
});

test("Permanent Delete persistence is D1-only and introduces no R2 deletion surface", () => {
  const source = readFileSync(
    new URL("../src/server/editorial/persistence/permanent-delete.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(source, /R2|EDITORIAL_MEDIA|object_key|\.delete\(/);
  assert.match(source, /import type \{ D1Database/);
});

test("article canonical conflict still reports its historical owner after Permanent Delete", async () => {
  const local = await withEphemeralLocalD1();
  try {
    await createArticle(local.db, "canonical-history");
    await local.db
      .prepare("INSERT INTO canonical_urls VALUES ('/releases/history', 'canonical-history', 1, ?)")
      .bind(createdAt)
      .run();
    await trashArticleDraft(local.db, {
      contentId: "canonical-history",
      expectedVersion: 1,
      actor,
      now: trashedAt,
    });
    await permanentlyDeleteArticle(
      local.db,
      permanentInput("canonical-history", "canonical-history-attempt"),
    );
    await createArticle(local.db, "new-owner");
    assert.deepEqual(
      await reserveCanonicalPath(local.db, "new-owner", "/releases/history", deletedAt),
      { ok: false, reason: "conflict", ownedBy: "canonical-history" },
    );
  } finally {
    await local.close();
  }
});
