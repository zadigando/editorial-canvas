import assert from "node:assert/strict";
import { test } from "node:test";
import type { AdminResult } from "../src/admin/contracts.ts";
import { defaultFilters } from "../src/admin/contracts.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import { createAdminOperations } from "../src/server/editorial/admin/operations.ts";
import { createCaseAdminOperations } from "../src/server/editorial/admin/case-operations.ts";
import { createOrganizationAdminOperations } from "../src/server/editorial/admin/organization-operations.ts";
import { createTrashAdminOperations } from "../src/server/editorial/admin/trash-operations.ts";
import type { D1Database, D1PreparedStatement } from "../src/server/editorial/db/d1-types.ts";
import {
  publishCase,
  saveCaseDraft,
  withdrawCase,
} from "../src/server/editorial/persistence/cases.ts";
import {
  publishOrganization,
  saveOrganizationDraft,
  withdrawOrganization,
} from "../src/server/editorial/persistence/organizations.ts";
import {
  publishSavedDraft,
  withdrawSavedDraft,
} from "../src/server/editorial/persistence/lifecycle.ts";
import {
  saveArticleDraft,
  saveArticleDraftWithMediaReview,
} from "../src/server/editorial/persistence/article-drafts.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import {
  accessClaims,
  accessRequest,
  authEnv,
  signAccess,
  testAuth,
} from "./helpers/access-auth.ts";

const articleAdmin = createAdminOperations(testAuth.requireEditorialContext);
const caseAdmin = createCaseAdminOperations(testAuth.requireEditorialContext);
const organizationAdmin = createOrganizationAdminOperations(testAuth.requireEditorialContext);
const trashAdmin = createTrashAdminOperations(testAuth.requireEditorialContext);
const actorId = `cloudflare-access:${authEnv.EDITORIAL_ACCESS_ISSUER}#test-subject-a`;
const createdAt = "2026-09-12T09:00:00Z";
const later = "2026-09-12T10:00:00Z";
const narrative: EditorialDocument = {
  version: 2,
  blocks: [
    {
      type: "paragraph",
      content: [{ type: "text", text: "Narrativa editorial substantiva e preservada." }],
    },
  ],
};

function value<T>(result: AdminResult<T>): T {
  assert.ok(result.ok, JSON.stringify(result));
  return result.data;
}

async function fixture() {
  const local = await withEphemeralLocalD1();
  const services = createEditorialServices(local.db);
  const request = accessRequest(await signAccess());
  return {
    local,
    services,
    run: <T>(operation: () => T) =>
      runWithEditorialRuntimeEnv({ ...authEnv, EDITORIAL_DB: local.db }, operation, request),
  };
}

async function createOrganization(db: D1Database, id: string) {
  return createEditorialServices(db).organizations.drafts.create({
    contentId: id,
    metadata: { name: `Organização ${id}`, slug: id, mmRelationship: { status: "unclassified" } },
    now: createdAt,
  });
}

async function createCase(db: D1Database, id: string, organizationId: string) {
  return createEditorialServices(db).cases.drafts.create({
    contentId: id,
    metadata: {
      title: `Case ${id}`,
      summary: "Resumo do case.",
      slug: id,
      organizationRefs: [{ organizationId, role: "operation-client" }],
    },
    document: narrative,
    now: createdAt,
  });
}

async function createArticle(db: D1Database, id: string, caseIds: string[] = []) {
  return createEditorialServices(db).drafts.create({
    contentId: id,
    kind: "release",
    metadata: {
      title: `Artigo ${id}`,
      summary: "Resumo do artigo.",
      organizationRefs: [],
      caseIds,
      eventIds: [],
      taxonomyRefs: [],
    },
    document: narrative,
    now: createdAt,
  });
}

async function count(db: D1Database, table: string, contentId: string) {
  const row = await db
    .prepare(`SELECT COUNT(*) AS total FROM ${table} WHERE content_id = ?`)
    .bind(contentId)
    .first<{ total: number }>();
  return Number(row?.total ?? 0);
}

function withBeforeBatch(db: D1Database, operation: () => Promise<unknown>): D1Database {
  let intercepted = false;
  return new Proxy(db, {
    get(target, property, receiver) {
      if (property === "batch")
        return async (statements: D1PreparedStatement[]) => {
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

function withBeforePreparedRun(
  db: D1Database,
  matches: (sql: string) => boolean,
  operation: () => Promise<unknown>,
): D1Database {
  let intercepted = false;
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement =>
    new Proxy(statement, {
      get(target, property, receiver) {
        if (property === "bind") return (...values: unknown[]) => wrap(target.bind(...values));
        if (property === "run")
          return async () => {
            if (!intercepted) {
              intercepted = true;
              await operation();
            }
            return target.run();
          };
        const current = Reflect.get(target, property, receiver) as unknown;
        return typeof current === "function" ? current.bind(target) : current;
      },
    });
  return new Proxy(db, {
    get(target, property, receiver) {
      if (property === "prepare")
        return (sql: string) => {
          const statement = target.prepare(sql);
          return matches(sql) ? wrap(statement) : statement;
        };
      const current = Reflect.get(target, property, receiver) as unknown;
      return typeof current === "function" ? current.bind(target) : current;
    },
  });
}

test("Trash operations authenticate before input/storage and derive actor/time server-side", async () => {
  let reads = 0;
  const env = {
    ...authEnv,
    get EDITORIAL_DB() {
      reads++;
      throw new Error("must not read D1");
    },
  };
  const protectedOperations: Array<() => Promise<AdminResult<unknown>>> = [
    () => trashAdmin.list(),
    () => trashAdmin.trashArticle({}),
    () => trashAdmin.restoreCase({}),
    () => trashAdmin.organizationDependencies({}),
  ];
  for (const operation of protectedOperations) {
    const missing = await runWithEditorialRuntimeEnv(env, operation, accessRequest());
    assert.ok(!missing.ok && missing.error.code === "authentication");
    const outsider = accessRequest(
      await signAccess(accessClaims({ email: "outside@example.test" })),
    );
    const denied = await runWithEditorialRuntimeEnv(env, operation, outsider);
    assert.ok(!denied.ok && denied.error.code === "authorization");
  }
  assert.equal(reads, 0);

  const f = await fixture();
  try {
    await createArticle(f.local.db, "trusted-trash");
    const forged = await f.run(() =>
      trashAdmin.trashArticle({
        id: "trusted-trash",
        expectedVersion: 1,
        actor: "browser",
        now: "1999-01-01T00:00:00Z",
      }),
    );
    assert.ok(!forged.ok && forged.error.code === "invalid");
    assert.equal(await count(f.local.db, "editorial_lifecycle_events", "trusted-trash"), 0);

    assert.deepEqual(
      value(
        await f.run(() => trashAdmin.trashArticle({ id: "trusted-trash", expectedVersion: 99 })),
      ),
      { ok: false, reason: "conflict" },
    );
    assert.deepEqual(
      value(
        await f.run(() => trashAdmin.trashArticle({ id: "trusted-trash", expectedVersion: 1 })),
      ),
      { ok: true, changed: true },
    );
    const event = await f.local.db
      .prepare(
        `SELECT actor, occurred_at FROM editorial_lifecycle_events
         WHERE content_id = 'trusted-trash' AND operation = 'trash'`,
      )
      .first<{ actor: string; occurred_at: string }>();
    assert.equal(event?.actor, actorId);
    assert.notEqual(event?.occurred_at, "1999-01-01T00:00:00Z");
    assert.ok(Number.isFinite(Date.parse(event?.occurred_at ?? "")));
  } finally {
    await f.local.close();
  }
});

test("active lists and every normal Article/Case/Organization entry point refuse trashed drafts", async () => {
  const f = await fixture();
  try {
    await createOrganization(f.local.db, "boundary-org");
    await createCase(f.local.db, "boundary-case", "boundary-org");
    await createArticle(f.local.db, "boundary-article");

    assert.deepEqual(
      value(await f.run(() => articleAdmin.list(defaultFilters))).items.map((item) => item.id),
      ["boundary-article"],
    );
    assert.deepEqual(
      value(await f.run(() => caseAdmin.list())).items.map((item) => item.id),
      ["boundary-case"],
    );
    assert.deepEqual(
      value(await f.run(() => organizationAdmin.list())).items.map((item) => item.id),
      ["boundary-org"],
    );

    await f.services.trash.articles.trash({
      contentId: "boundary-article",
      expectedVersion: 1,
      actor: actorId,
      now: later,
    });
    await f.services.trash.cases.trash({
      contentId: "boundary-case",
      expectedVersion: 1,
      actor: actorId,
      now: later,
    });
    await f.services.trash.organizations.trash({
      contentId: "boundary-org",
      expectedVersion: 1,
      actor: actorId,
      now: later,
    });

    assert.deepEqual(value(await f.run(() => articleAdmin.list(defaultFilters))).items, []);
    assert.deepEqual(value(await f.run(() => caseAdmin.list())).items, []);
    assert.deepEqual(value(await f.run(() => organizationAdmin.list())).items, []);
    const trash = value(await f.run(() => trashAdmin.list()));
    assert.deepEqual(
      trash.articles.items.map((item) => item.id),
      ["boundary-article"],
    );
    assert.deepEqual(
      trash.cases.items.map((item) => item.id),
      ["boundary-case"],
    );
    assert.deepEqual(
      trash.organizations.items.map((item) => item.id),
      ["boundary-org"],
    );

    const normalReads = [
      await f.run(() => articleAdmin.open({ id: "boundary-article" })),
      await f.run(() => articleAdmin.preview({ id: "boundary-article", version: 2 })),
      await f.run(() => caseAdmin.open({ id: "boundary-case" })),
      await f.run(() => caseAdmin.preview({ id: "boundary-case", version: 2 })),
      await f.run(() => organizationAdmin.open({ id: "boundary-org" })),
      await f.run(() => organizationAdmin.preview({ id: "boundary-org", expectedVersion: 2 })),
    ];
    for (const result of normalReads)
      assert.ok(!result.ok && result.error.code === "not-found", JSON.stringify(result));

    const articleBefore = await f.services.drafts.get("boundary-article");
    const caseBefore = await f.services.cases.drafts.get("boundary-case");
    const organizationBefore = await f.services.organizations.drafts.get("boundary-org");
    const saves = [
      await f.run(() =>
        articleAdmin.save({
          id: "boundary-article",
          expectedVersion: 1,
          title: "Tentativa",
          summary: "Tentativa",
          document: narrative,
          byline: null,
          cover: null,
          caseIds: [],
          mediaReview: [],
        }),
      ),
      await f.run(() =>
        caseAdmin.save({
          id: "boundary-case",
          expectedVersion: 1,
          title: "Tentativa",
          summary: "Tentativa",
          slug: "tentativa",
          year: "",
          primaryOrganizationId: "boundary-org",
          cover: null,
          document: narrative,
          mediaReview: [],
        }),
      ),
      await f.run(() =>
        organizationAdmin.save({
          id: "boundary-org",
          expectedVersion: 1,
          name: "Tentativa",
          summary: "Tentativa",
          sector: "",
          slug: "tentativa",
          relationshipStatus: "unclassified",
          periodStart: "",
          periodEnd: "",
          logo: null,
          logoReview: null,
        }),
      ),
    ];
    for (const result of saves)
      assert.ok(!result.ok && result.error.code === "not-found", JSON.stringify(result));
    assert.deepEqual(await f.services.drafts.get("boundary-article"), articleBefore);
    assert.deepEqual(await f.services.cases.drafts.get("boundary-case"), caseBefore);
    assert.deepEqual(await f.services.organizations.drafts.get("boundary-org"), organizationBefore);

    const lifecycle = [
      value(
        await f.run(() => articleAdmin.publish({ id: "boundary-article", expectedVersion: 2 })),
      ),
      value(
        await f.run(() => articleAdmin.withdraw({ id: "boundary-article", expectedVersion: 2 })),
      ),
      value(await f.run(() => caseAdmin.publish({ id: "boundary-case", expectedVersion: 2 }))),
      value(await f.run(() => caseAdmin.withdraw({ id: "boundary-case", expectedVersion: 2 }))),
      value(
        await f.run(() => organizationAdmin.publish({ id: "boundary-org", expectedVersion: 2 })),
      ),
      value(
        await f.run(() => organizationAdmin.withdraw({ id: "boundary-org", expectedVersion: 2 })),
      ),
    ];
    for (const result of lifecycle)
      assert.ok(!result.ok && result.reason === "not-found", JSON.stringify(result));
    assert.equal(await count(f.local.db, "article_revisions", "boundary-article"), 0);
    assert.equal(await count(f.local.db, "case_revisions", "boundary-case"), 0);
    assert.equal(await count(f.local.db, "organization_revisions", "boundary-org"), 0);
    assert.equal(await count(f.local.db, "publication_events", "boundary-article"), 0);
    assert.equal(await count(f.local.db, "case_publication_events", "boundary-case"), 0);
    assert.equal(await count(f.local.db, "organization_publication_events", "boundary-org"), 0);

    await f.run(() => trashAdmin.restoreArticle({ id: "boundary-article", expectedVersion: 2 }));
    await f.run(() => trashAdmin.restoreCase({ id: "boundary-case", expectedVersion: 2 }));
    await f.run(() => trashAdmin.restoreOrganization({ id: "boundary-org", expectedVersion: 2 }));
    const restoredTrash = value(await f.run(() => trashAdmin.list()));
    assert.deepEqual(restoredTrash.articles.items, []);
    assert.deepEqual(restoredTrash.cases.items, []);
    assert.deepEqual(restoredTrash.organizations.items, []);
    assert.equal(await count(f.local.db, "article_publication_head", "boundary-article"), 0);
    assert.equal(await count(f.local.db, "case_publication_head", "boundary-case"), 0);
    assert.equal(await count(f.local.db, "organization_publication_head", "boundary-org"), 0);
  } finally {
    await f.local.close();
  }
});

test("persistence save guards reject trashed rows even when version still matches", async () => {
  const f = await fixture();
  try {
    const organization = await createOrganization(f.local.db, "sql-org");
    const caseDraft = await createCase(f.local.db, "sql-case", organization.contentId);
    const article = await createArticle(f.local.db, "sql-article");
    await f.local.db.batch([
      f.local.db
        .prepare("UPDATE article_drafts SET trashed_at = ?, trashed_by = ? WHERE content_id = ?")
        .bind(later, actorId, article.contentId),
      f.local.db
        .prepare("UPDATE case_drafts SET trashed_at = ?, trashed_by = ? WHERE content_id = ?")
        .bind(later, actorId, caseDraft.contentId),
      f.local.db
        .prepare(
          "UPDATE organization_drafts SET trashed_at = ?, trashed_by = ? WHERE content_id = ?",
        )
        .bind(later, actorId, organization.contentId),
    ]);

    const articleSave = await saveArticleDraft(f.local.db, {
      contentId: article.contentId,
      expectedVersion: article.version,
      metadata: { ...article.metadata, title: "Não salva" },
      document: narrative,
      now: later,
    });
    const articleMediaSave = await saveArticleDraftWithMediaReview(f.local.db, {
      contentId: article.contentId,
      expectedVersion: article.version,
      metadata: { ...article.metadata, title: "Também não salva" },
      document: narrative,
      confirmations: [],
      now: later,
    });
    const caseSave = await saveCaseDraft(f.local.db, {
      contentId: caseDraft.contentId,
      expectedVersion: caseDraft.version,
      metadata: { ...caseDraft.metadata, title: "Não salva" },
      document: narrative,
      confirmations: [],
      now: later,
    });
    const organizationSave = await saveOrganizationDraft(f.local.db, {
      contentId: organization.contentId,
      expectedVersion: organization.version,
      metadata: { ...organization.metadata, name: "Não salva" },
      confirmations: [],
      now: later,
    });
    for (const result of [articleSave, articleMediaSave, caseSave, organizationSave])
      assert.ok(!result.ok && result.reason === "stale-version", JSON.stringify(result));
    assert.equal(
      (await f.services.drafts.get(article.contentId))?.metadata.title,
      article.metadata.title,
    );
    assert.equal(
      (await f.services.cases.drafts.get(caseDraft.contentId))?.metadata.title,
      caseDraft.metadata.title,
    );
    assert.equal(
      (await f.services.organizations.drafts.get(organization.contentId))?.metadata.name,
      organization.metadata.name,
    );
  } finally {
    await f.local.close();
  }
});

test("Case keeps an existing trashed Organization reference but rejects it as a new choice and blocks publication", async () => {
  const f = await fixture();
  try {
    const organization = await createOrganization(f.local.db, "relation-org");
    const existing = await createCase(f.local.db, "existing-relation", organization.contentId);
    const newCase = await createCase(f.local.db, "new-relation", "relation-org-placeholder");
    await f.local.db
      .prepare("UPDATE case_drafts SET metadata_json = ? WHERE content_id = 'new-relation'")
      .bind(
        JSON.stringify({
          title: "Case new-relation",
          summary: "Resumo do case.",
          slug: "new-relation",
          organizationRefs: [],
        }),
      )
      .run();
    await f.services.trash.organizations.trash({
      contentId: organization.contentId,
      expectedVersion: organization.version,
      actor: actorId,
      now: later,
    });

    assert.ok(
      !(await f.services.cases.organizations.list()).some(
        (item) => item.id === organization.contentId,
      ),
    );
    assert.equal(await f.services.cases.organizations.getActive(organization.contentId), null);
    assert.equal(
      (await f.services.cases.organizations.get(organization.contentId))?.name,
      organization.metadata.name,
    );
    const opened = value(await f.run(() => caseAdmin.open({ id: existing.contentId })));
    assert.equal(opened.primaryOrganizationName, organization.metadata.name);
    assert.deepEqual(opened.organizationRefs, existing.metadata.organizationRefs);

    const preserved = value(
      await f.run(() =>
        caseAdmin.save({
          id: existing.contentId,
          expectedVersion: existing.version,
          title: existing.metadata.title,
          summary: "Editado sem remover a referência",
          slug: existing.metadata.slug,
          year: "",
          primaryOrganizationId: organization.contentId,
          cover: null,
          document: narrative,
          mediaReview: [],
        }),
      ),
    );
    assert.ok(preserved.saved);
    assert.deepEqual(
      (await f.services.cases.drafts.get(existing.contentId))?.metadata.organizationRefs,
      existing.metadata.organizationRefs,
    );
    assert.deepEqual(
      value(await f.run(() => trashAdmin.organizationDependencies({ id: organization.contentId }))),
      { referencedByCaseCount: 1, referencedByArticleCount: 0 },
    );

    const rejected = await f.run(() =>
      caseAdmin.save({
        id: newCase.contentId,
        expectedVersion: newCase.version,
        title: newCase.metadata.title,
        summary: "Tentativa de relação nova",
        slug: newCase.metadata.slug,
        year: "",
        primaryOrganizationId: organization.contentId,
        cover: null,
        document: narrative,
        mediaReview: [],
      }),
    );
    assert.ok(!rejected.ok && rejected.error.code === "invalid");
    assert.deepEqual(
      (await f.services.cases.drafts.get(newCase.contentId))?.metadata.organizationRefs,
      [],
    );

    const publishVersion = (await f.services.cases.drafts.get(existing.contentId))!.version;
    const blocked = await f.services.cases.publication.publish(
      existing.contentId,
      publishVersion,
      actorId,
      later,
    );
    assert.ok(!blocked.ok && blocked.reason === "blocked");
    assert.equal(await count(f.local.db, "case_revisions", existing.contentId), 0);
    assert.equal(await count(f.local.db, "case_publication_head", existing.contentId), 0);
    assert.equal(await count(f.local.db, "case_publication_events", existing.contentId), 0);
  } finally {
    await f.local.close();
  }
});

test("Case final publication mutation rejects an Organization trashed after snapshot resolution", async () => {
  const f = await fixture();
  try {
    const organization = await createOrganization(f.local.db, "case-publish-race-org");
    const caseDraft = await createCase(
      f.local.db,
      "case-publish-organization-race",
      organization.contentId,
    );
    const relationshipBefore = caseDraft.metadata.organizationRefs;
    let raceInjected = false;
    const racedDb = withBeforeBatch(f.local.db, async () => {
      const active = await f.services.organizations.drafts.get(organization.contentId);
      assert.equal(active?.trashedAt, null);
      const trashed = await f.services.trash.organizations.trash({
        contentId: organization.contentId,
        expectedVersion: organization.version,
        actor: actorId,
        now: later,
      });
      assert.ok(trashed.ok, JSON.stringify(trashed));
      raceInjected = true;
    });

    const published = await publishCase(
      racedDb,
      caseDraft.contentId,
      caseDraft.version,
      actorId,
      later,
    );

    assert.equal(raceInjected, true);
    assert.ok(!published.ok && published.reason === "conflict", JSON.stringify(published));
    assert.equal(await count(f.local.db, "case_revisions", caseDraft.contentId), 0);
    assert.equal(await count(f.local.db, "case_publication_head", caseDraft.contentId), 0);
    assert.equal(await count(f.local.db, "case_publication_events", caseDraft.contentId), 0);
    const trashedOrganization = await f.services.organizations.drafts.get(organization.contentId);
    assert.equal(trashedOrganization?.trashedAt, later);
    assert.equal(trashedOrganization?.trashedBy, actorId);
    assert.deepEqual(
      (await f.services.cases.drafts.get(caseDraft.contentId))?.metadata.organizationRefs,
      relationshipBefore,
    );
  } finally {
    await f.local.close();
  }
});

test("Article canonical reservation rejects Trash raced immediately before its INSERT", async () => {
  const f = await fixture();
  try {
    const article = await createArticle(f.local.db, "article-canonical-trash-race");
    let raceInjected = false;
    const racedDb = withBeforePreparedRun(
      f.local.db,
      (sql) => sql.includes("INSERT INTO canonical_urls"),
      async () => {
        assert.equal(await count(f.local.db, "canonical_urls", article.contentId), 0);
        const active = await f.services.drafts.get(article.contentId);
        assert.equal(active?.trashedAt, null);
        const trashed = await f.services.trash.articles.trash({
          contentId: article.contentId,
          expectedVersion: article.version,
          actor: actorId,
          now: later,
        });
        assert.ok(trashed.ok, JSON.stringify(trashed));
        raceInjected = true;
      },
    );

    const published = await publishSavedDraft(
      racedDb,
      article.contentId,
      article.version,
      actorId,
      later,
    );

    assert.equal(raceInjected, true);
    assert.ok(!published.ok && published.reason === "conflict", JSON.stringify(published));
    const trashedArticle = await f.services.drafts.get(article.contentId);
    assert.equal(trashedArticle?.trashedAt, later);
    assert.equal(trashedArticle?.trashedBy, actorId);
    assert.equal(await count(f.local.db, "canonical_urls", article.contentId), 0);
    assert.equal(await count(f.local.db, "article_revisions", article.contentId), 0);
    assert.equal(await count(f.local.db, "article_publication_head", article.contentId), 0);
    assert.equal(await count(f.local.db, "publication_events", article.contentId), 0);
  } finally {
    await f.local.close();
  }
});

test("Article relationship and Home curation retain identity while a trashed Case is unavailable", async () => {
  const f = await fixture();
  try {
    const organization = await createOrganization(f.local.db, "curated-org");
    assert.ok(
      (
        await f.services.organizations.publication.publish(
          organization.contentId,
          organization.version,
          actorId,
          createdAt,
        )
      ).ok,
    );
    const caseDraft = await createCase(f.local.db, "curated-case", organization.contentId);
    assert.ok(
      (
        await f.services.cases.publication.publish(
          caseDraft.contentId,
          caseDraft.version,
          actorId,
          createdAt,
        )
      ).ok,
    );
    const article = await createArticle(f.local.db, "related-article", [caseDraft.contentId]);
    const curation = await f.services.cases.homeCuration.save({
      items: [caseDraft.contentId],
      expectedVersion: 0,
      actor: actorId,
      now: createdAt,
    });
    assert.ok(curation.ok);

    await f.services.cases.publication.withdraw(
      caseDraft.contentId,
      caseDraft.version,
      actorId,
      later,
    );
    await f.services.trash.cases.trash({
      contentId: caseDraft.contentId,
      expectedVersion: caseDraft.version,
      actor: actorId,
      now: later,
    });
    assert.ok(
      !(await f.services.cases.articleRelations.listOptions()).some(
        (item) => item.id === caseDraft.contentId,
      ),
    );
    const fallback = await f.services.cases.articleRelations.getOptions([caseDraft.contentId]);
    assert.equal(fallback[0]?.id, caseDraft.contentId);
    assert.equal(fallback[0]?.available, false);
    const opened = value(await f.run(() => articleAdmin.open({ id: article.contentId })));
    assert.deepEqual(opened.caseIds, [caseDraft.contentId]);
    assert.equal(
      opened.caseOptions.find((item) => item.id === caseDraft.contentId)?.available,
      false,
    );
    assert.deepEqual((await f.services.drafts.get(article.contentId))?.metadata.caseIds, [
      caseDraft.contentId,
    ]);

    assert.deepEqual((await f.services.cases.homeCuration.get()).items, [caseDraft.contentId]);
    const dependencies = value(
      await f.run(() => trashAdmin.caseDependencies({ id: caseDraft.contentId })),
    );
    assert.equal(dependencies.homeCurationPosition, 1);
    assert.equal(dependencies.relatedArticleDraftCount, 1);
    assert.deepEqual(await f.services.cases.public.homeCurated(), []);
    await f.services.trash.cases.restore({
      contentId: caseDraft.contentId,
      expectedVersion: caseDraft.version + 1,
      actor: actorId,
      now: later,
    });
    assert.deepEqual(await f.services.cases.public.homeCurated(), []);
    assert.ok(
      (
        await f.services.cases.publication.publish(
          caseDraft.contentId,
          caseDraft.version + 2,
          actorId,
          later,
        )
      ).ok,
    );
    assert.deepEqual(
      (await f.services.cases.public.homeCurated()).map((item) => item.path),
      ["/cases/curated-case"],
    );
    assert.deepEqual((await f.services.cases.homeCuration.get()).items, [caseDraft.contentId]);
  } finally {
    await f.local.close();
  }
});

test("published entities map Trash to blocked and Restore never republishes", async () => {
  const f = await fixture();
  try {
    const organization = await createOrganization(f.local.db, "blocked-org");
    const caseDraft = await createCase(f.local.db, "blocked-case", organization.contentId);
    const article = await createArticle(f.local.db, "blocked-article");
    assert.ok(
      (
        await f.services.organizations.publication.publish(
          organization.contentId,
          1,
          actorId,
          createdAt,
        )
      ).ok,
    );
    assert.ok(
      (await f.services.cases.publication.publish(caseDraft.contentId, 1, actorId, createdAt)).ok,
    );
    assert.ok((await f.services.lifecycle.publish(article.contentId, 1, actorId, createdAt)).ok);

    const blocked = [
      value(
        await f.run(() => trashAdmin.trashArticle({ id: article.contentId, expectedVersion: 1 })),
      ),
      value(
        await f.run(() => trashAdmin.trashCase({ id: caseDraft.contentId, expectedVersion: 1 })),
      ),
      value(
        await f.run(() =>
          trashAdmin.trashOrganization({ id: organization.contentId, expectedVersion: 1 }),
        ),
      ),
    ];
    for (const result of blocked)
      assert.ok(!result.ok && result.reason === "blocked", JSON.stringify(result));

    await f.services.lifecycle.withdraw(article.contentId, 1, actorId, later);
    await f.services.cases.publication.withdraw(caseDraft.contentId, 1, actorId, later);
    await f.services.organizations.publication.withdraw(organization.contentId, 1, actorId, later);
    await f.run(() => trashAdmin.trashArticle({ id: article.contentId, expectedVersion: 1 }));
    await f.run(() => trashAdmin.trashCase({ id: caseDraft.contentId, expectedVersion: 1 }));
    await f.run(() =>
      trashAdmin.trashOrganization({ id: organization.contentId, expectedVersion: 1 }),
    );
    await f.run(() => trashAdmin.restoreArticle({ id: article.contentId, expectedVersion: 2 }));
    await f.run(() => trashAdmin.restoreCase({ id: caseDraft.contentId, expectedVersion: 2 }));
    await f.run(() =>
      trashAdmin.restoreOrganization({ id: organization.contentId, expectedVersion: 2 }),
    );
    assert.equal(await f.services.publication.getPublished(article.contentId), null);
    assert.equal(await f.services.cases.publication.get(caseDraft.contentId), null);
    assert.equal(await f.services.organizations.publication.get(organization.contentId), null);
  } finally {
    await f.local.close();
  }
});

test("final publish and withdraw batches re-check active state against Trash races", async () => {
  for (const entity of ["article", "case", "organization"] as const) {
    const f = await fixture();
    const id = `race-${entity}`;
    try {
      const organization =
        entity === "case" ? await createOrganization(f.local.db, `${id}-org`) : null;
      if (entity === "article") await createArticle(f.local.db, id);
      else if (entity === "case") await createCase(f.local.db, id, organization!.contentId);
      else await createOrganization(f.local.db, id);
      const draftTable = `${entity}_drafts`;
      const racedDb = withBeforeBatch(f.local.db, () =>
        f.local.db
          .prepare(`UPDATE ${draftTable} SET trashed_at = ?, trashed_by = ? WHERE content_id = ?`)
          .bind(later, actorId, id)
          .run(),
      );
      const published =
        entity === "article"
          ? await publishSavedDraft(racedDb, id, 1, actorId, later)
          : entity === "case"
            ? await publishCase(racedDb, id, 1, actorId, later)
            : await publishOrganization(racedDb, id, 1, actorId, later);
      assert.ok(!published.ok && published.reason === "conflict", JSON.stringify(published));
      assert.equal(await count(f.local.db, `${entity}_revisions`, id), 0);
      assert.equal(await count(f.local.db, `${entity}_publication_head`, id), 0);
      assert.equal(
        await count(
          f.local.db,
          entity === "article" ? "publication_events" : `${entity}_publication_events`,
          id,
        ),
        0,
      );
    } finally {
      await f.local.close();
    }
  }

  for (const entity of ["article", "case", "organization"] as const) {
    const f = await fixture();
    const id = `withdraw-race-${entity}`;
    try {
      const organization =
        entity === "case" ? await createOrganization(f.local.db, `${id}-org`) : null;
      if (entity === "article") await createArticle(f.local.db, id);
      else if (entity === "case") await createCase(f.local.db, id, organization!.contentId);
      else await createOrganization(f.local.db, id);
      const initial =
        entity === "article"
          ? await publishSavedDraft(f.local.db, id, 1, actorId, createdAt)
          : entity === "case"
            ? await publishCase(f.local.db, id, 1, actorId, createdAt)
            : await publishOrganization(f.local.db, id, 1, actorId, createdAt);
      assert.ok(initial.ok, JSON.stringify(initial));
      const draftTable = `${entity}_drafts`;
      const racedDb = withBeforeBatch(f.local.db, () =>
        f.local.db
          .prepare(`UPDATE ${draftTable} SET trashed_at = ?, trashed_by = ? WHERE content_id = ?`)
          .bind(later, actorId, id)
          .run(),
      );
      const withdrawn =
        entity === "article"
          ? await withdrawSavedDraft(racedDb, id, 1, actorId, later)
          : entity === "case"
            ? await withdrawCase(racedDb, id, 1, actorId, later)
            : await withdrawOrganization(racedDb, id, 1, actorId, later);
      assert.ok(!withdrawn.ok && withdrawn.reason === "conflict", JSON.stringify(withdrawn));
      assert.equal(await count(f.local.db, `${entity}_publication_head`, id), 1);
      assert.equal(
        await count(
          f.local.db,
          entity === "article" ? "publication_events" : `${entity}_publication_events`,
          id,
        ),
        1,
      );
    } finally {
      await f.local.close();
    }
  }
});
