import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { AdminResult } from "../src/admin/contracts.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import { createTrashAdminOperations } from "../src/server/editorial/admin/trash-operations.ts";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";
import {
  createArticleDraft,
  getArticleDraft,
} from "../src/server/editorial/persistence/article-drafts.ts";
import { createCaseDraft } from "../src/server/editorial/persistence/cases.ts";
import { createOrganizationDraft } from "../src/server/editorial/persistence/organizations.ts";
import {
  trashArticleDraft,
  trashCaseDraft,
  trashOrganizationDraft,
} from "../src/server/editorial/persistence/trash-lifecycle.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import {
  accessClaims,
  accessRequest,
  authEnv,
  signAccess,
  testAuth,
} from "./helpers/access-auth.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { findFilesContaining, findProductionOutput } from "./helpers/production-artifacts.ts";

const admin = createTrashAdminOperations(testAuth.requireEditorialContext);
const createdAt = "2026-09-13T10:00:00Z";
const trashedAt = "2026-09-13T11:00:00Z";
const actorId = `cloudflare-access:${authEnv.EDITORIAL_ACCESS_ISSUER}#test-subject-a`;
const narrative: EditorialDocument = { version: 2, blocks: [] };

function value<T>(result: AdminResult<T>): T {
  assert.ok(result.ok, JSON.stringify(result));
  return result.data;
}

async function fixture(dbOverride?: D1Database) {
  const local = await withEphemeralLocalD1();
  const request = accessRequest(await signAccess());
  return {
    local,
    services: createEditorialServices(local.db),
    run: <T>(operation: () => T) =>
      runWithEditorialRuntimeEnv(
        { ...authEnv, EDITORIAL_DB: dbOverride ?? local.db },
        operation,
        request,
      ),
  };
}

async function createArticle(
  db: D1Database,
  id: string,
  caseIds: string[] = [],
  organizationIds: string[] = [],
) {
  return createArticleDraft(db, {
    contentId: id,
    kind: "release",
    metadata: {
      title: id,
      organizationRefs: organizationIds.map((organizationId) => ({
        organizationId,
        role: "mentioned" as const,
      })),
      caseIds,
      eventIds: [],
      taxonomyRefs: [],
    },
    document: narrative,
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
    document: narrative,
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

async function trashArticle(db: D1Database, id: string) {
  return trashArticleDraft(db, {
    contentId: id,
    expectedVersion: 1,
    actor: actorId,
    now: trashedAt,
  });
}

async function trashCase(db: D1Database, id: string) {
  return trashCaseDraft(db, {
    contentId: id,
    expectedVersion: 1,
    actor: actorId,
    now: trashedAt,
  });
}

async function trashOrganization(db: D1Database, id: string) {
  return trashOrganizationDraft(db, {
    contentId: id,
    expectedVersion: 1,
    actor: actorId,
    now: trashedAt,
  });
}

async function installCaseHead(db: D1Database, id: string) {
  const revisionId = `${id}-revision`;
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
        `INSERT INTO case_publication_head (content_id, revision_id, published_at)
         VALUES (?, ?, ?)`,
      )
      .bind(id, revisionId, createdAt),
  ]);
}

async function installOrganizationHead(db: D1Database, id: string) {
  const revisionId = `${id}-revision`;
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
        `INSERT INTO organization_publication_head (content_id, revision_id, published_at)
         VALUES (?, ?, ?)`,
      )
      .bind(id, revisionId, createdAt),
  ]);
}

test("Permanent Delete services bind all mutations and previews to the supplied D1", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    assert.ok(!("db" in services));
    assert.equal(typeof services.trash.articles.permanentDelete, "function");
    assert.equal(typeof services.trash.cases.permanentDeleteDependencies, "function");
    assert.equal(typeof services.trash.organizations.permanentDeleteDependencies, "function");

    await createArticle(local.db, "service-article");
    await createCase(local.db, "service-case");
    await createOrganization(local.db, "service-organization");
    await trashArticle(local.db, "service-article");
    await trashCase(local.db, "service-case");
    await trashOrganization(local.db, "service-organization");

    const trusted = (contentId: string) => ({
      contentId,
      expectedVersion: 2,
      actor: actorId,
      now: createdAt,
      attemptId: `service-${contentId}`,
    });
    assert.deepEqual(await services.trash.articles.permanentDelete(trusted("service-article")), {
      ok: true,
      deleted: true,
    });
    assert.deepEqual(await services.trash.cases.permanentDelete(trusted("service-case")), {
      ok: true,
      deleted: true,
    });
    assert.deepEqual(
      await services.trash.organizations.permanentDelete(trusted("service-organization")),
      { ok: true, deleted: true },
    );
    for (const [table, id] of [
      ["articles", "service-article"],
      ["cases", "service-case"],
      ["organizations", "service-organization"],
    ]) {
      const row = await local.db
        .prepare(`SELECT COUNT(*) AS total FROM ${table} WHERE content_id = ?`)
        .bind(id)
        .first<{ total: number }>();
      assert.equal(row?.total, 0);
    }
  } finally {
    await local.close();
  }
});

test("Permanent Delete authenticates before validation, mutation, or dependency lookup", async () => {
  let dbReads = 0;
  const env = {
    ...authEnv,
    get EDITORIAL_DB() {
      dbReads++;
      throw new Error("D1 must not be reached");
    },
  };
  const operations: Array<() => Promise<AdminResult<unknown>>> = [
    () => admin.permanentDeleteArticle({ actor: "browser" }),
    () => admin.permanentDeleteCase({}),
    () => admin.casePermanentDeleteDependencies({ id: "invalid id" }),
    () => admin.organizationPermanentDeleteDependencies({}),
  ];
  for (const operation of operations) {
    const missing = await runWithEditorialRuntimeEnv(env, operation, accessRequest());
    assert.ok(!missing.ok && missing.error.code === "authentication");
    const outsider = accessRequest(
      await signAccess(accessClaims({ email: "outside@example.test" })),
    );
    const denied = await runWithEditorialRuntimeEnv(env, operation, outsider);
    assert.ok(!denied.ok && denied.error.code === "authorization");
  }
  assert.equal(dbReads, 0);
});

test("Permanent Delete accepts only id/version and derives fresh trusted audit values", async () => {
  const f = await fixture();
  try {
    await createArticle(f.local.db, "trusted-a");
    await createArticle(f.local.db, "trusted-b");
    await trashArticle(f.local.db, "trusted-a");
    await trashArticle(f.local.db, "trusted-b");

    for (const forged of [
      { actor: "browser" },
      { now: "1999-01-01T00:00:00Z" },
      { attemptId: "browser-attempt" },
      { entityLabel: "Browser label" },
      { entityType: "article" },
      { blockers: {} },
      { force: true },
      { cascade: true },
      { deleteMedia: true },
    ]) {
      const result = await f.run(() =>
        admin.permanentDeleteArticle({ id: "trusted-a", expectedVersion: 2, ...forged }),
      );
      assert.ok(!result.ok && result.error.code === "invalid", JSON.stringify(forged));
    }
    assert.ok(await getArticleDraft(f.local.db, "trusted-a"));

    assert.deepEqual(
      value(
        await f.run(() => admin.permanentDeleteArticle({ id: "trusted-a", expectedVersion: 2 })),
      ),
      { ok: true, deleted: true },
    );
    assert.deepEqual(
      value(
        await f.run(() => admin.permanentDeleteArticle({ id: "trusted-b", expectedVersion: 2 })),
      ),
      { ok: true, deleted: true },
    );

    const events = await f.local.db
      .prepare(
        `SELECT content_id, attempt_id, entity_label, actor, occurred_at
         FROM editorial_lifecycle_events WHERE operation = 'permanent-delete'
         ORDER BY content_id`,
      )
      .all<{
        content_id: string;
        attempt_id: string;
        entity_label: string;
        actor: string;
        occurred_at: string;
      }>();
    assert.equal(events.results.length, 2);
    assert.notEqual(events.results[0]?.attempt_id, events.results[1]?.attempt_id);
    for (const event of events.results) {
      assert.match(
        event.attempt_id,
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
      assert.equal(event.actor, actorId);
      assert.equal(event.entity_label, event.content_id);
      assert.notEqual(event.occurred_at, "1999-01-01T00:00:00Z");
      assert.ok(Number.isFinite(Date.parse(event.occurred_at)));
    }

    assert.deepEqual(
      value(
        await f.run(() => admin.permanentDeleteArticle({ id: "trusted-a", expectedVersion: 2 })),
      ),
      { ok: false, reason: "not-found" },
    );
  } finally {
    await f.local.close();
  }
});

test("Admin passes through Permanent Delete domain outcomes and exact blockers", async () => {
  const f = await fixture();
  try {
    assert.deepEqual(
      value(await f.run(() => admin.permanentDeleteArticle({ id: "missing", expectedVersion: 1 }))),
      { ok: false, reason: "not-found" },
    );

    await createArticle(f.local.db, "active");
    assert.deepEqual(
      value(await f.run(() => admin.permanentDeleteArticle({ id: "active", expectedVersion: 1 }))),
      { ok: false, reason: "not-trashed" },
    );

    await createArticle(f.local.db, "stale");
    await trashArticle(f.local.db, "stale");
    assert.deepEqual(
      value(await f.run(() => admin.permanentDeleteArticle({ id: "stale", expectedVersion: 1 }))),
      { ok: false, reason: "conflict" },
    );

    await createCase(f.local.db, "blocked-case");
    await createArticle(f.local.db, "blocking-article", ["blocked-case"]);
    await trashCase(f.local.db, "blocked-case");
    assert.deepEqual(
      value(
        await f.run(() => admin.permanentDeleteCase({ id: "blocked-case", expectedVersion: 2 })),
      ),
      {
        ok: false,
        reason: "blocked",
        blockers: {
          publicationHead: false,
          homeCurationPosition: null,
          relatedArticleDraftCount: 1,
        },
      },
    );
  } finally {
    await f.local.close();
  }
});

test("Case preview reports heads, Home position, and all Article drafts", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    await createCase(local.db, "preview-case");
    await createArticle(local.db, "active-case-ref", ["preview-case"]);
    await createArticle(local.db, "trashed-case-ref", ["preview-case"]);
    await trashArticle(local.db, "trashed-case-ref");
    await local.db
      .prepare("INSERT INTO home_case_curation (content_id, position) VALUES (?, 2)")
      .bind("preview-case")
      .run();
    await installCaseHead(local.db, "preview-case");

    assert.deepEqual(await services.trash.cases.permanentDeleteDependencies("preview-case"), {
      publicationHead: true,
      homeCurationPosition: 2,
      relatedArticleDraftCount: 2,
      deletable: false,
    });

    await createCase(local.db, "clean-case");
    assert.deepEqual(await services.trash.cases.permanentDeleteDependencies("clean-case"), {
      publicationHead: false,
      homeCurationPosition: null,
      relatedArticleDraftCount: 0,
      deletable: true,
    });
  } finally {
    await local.close();
  }
});

test("Organization preview reports heads and active or trashed Case/Article drafts", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    await createOrganization(local.db, "preview-organization");
    await createCase(local.db, "active-org-case-ref", ["preview-organization"]);
    await createCase(local.db, "trashed-org-case-ref", ["preview-organization"]);
    await trashCase(local.db, "trashed-org-case-ref");
    await createArticle(local.db, "active-org-article-ref", [], ["preview-organization"]);
    await createArticle(local.db, "trashed-org-article-ref", [], ["preview-organization"]);
    await trashArticle(local.db, "trashed-org-article-ref");
    await installOrganizationHead(local.db, "preview-organization");

    assert.deepEqual(
      await services.trash.organizations.permanentDeleteDependencies("preview-organization"),
      {
        publicationHead: true,
        referencedByCaseCount: 2,
        referencedByArticleCount: 2,
        referencedByEventCount: 0,
        deletable: false,
      },
    );

    await createOrganization(local.db, "clean-organization");
    assert.deepEqual(
      await services.trash.organizations.permanentDeleteDependencies("clean-organization"),
      {
        publicationHead: false,
        referencedByCaseCount: 0,
        referencedByArticleCount: 0,
        referencedByEventCount: 0,
        deletable: true,
      },
    );
  } finally {
    await local.close();
  }
});

test("preview is informational: a dependency added afterward still blocks mutation", async () => {
  const f = await fixture();
  try {
    await createCase(f.local.db, "preview-race-case");
    await trashCase(f.local.db, "preview-race-case");
    assert.deepEqual(
      value(await f.run(() => admin.casePermanentDeleteDependencies({ id: "preview-race-case" }))),
      {
        publicationHead: false,
        homeCurationPosition: null,
        relatedArticleDraftCount: 0,
        deletable: true,
      },
    );

    await createArticle(f.local.db, "late-dependency", ["preview-race-case"]);
    assert.deepEqual(
      value(
        await f.run(() =>
          admin.permanentDeleteCase({ id: "preview-race-case", expectedVersion: 2 }),
        ),
      ),
      {
        ok: false,
        reason: "blocked",
        blockers: {
          publicationHead: false,
          homeCurationPosition: null,
          relatedArticleDraftCount: 1,
        },
      },
    );
  } finally {
    await f.local.close();
  }
});

test("preview query failures use AdminResult unavailable and never invent a safe summary", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const failingDb = new Proxy(local.db, {
      get(target, property, receiver) {
        if (property === "prepare")
          return () => {
            throw new Error("query unavailable");
          };
        const current = Reflect.get(target, property, receiver) as unknown;
        return typeof current === "function" ? current.bind(target) : current;
      },
    });
    const request = accessRequest(await signAccess());
    const result = await runWithEditorialRuntimeEnv(
      { ...authEnv, EDITORIAL_DB: failingDb },
      () => admin.casePermanentDeleteDependencies({ id: "case" }),
      request,
    );
    assert.ok(!result.ok && result.error.code === "unavailable");
  } finally {
    await local.close();
  }
});

test("Trash server functions keep every server-only import handler-local", () => {
  const source = readFileSync(new URL("../src/admin/trash-functions.ts", import.meta.url), "utf8");
  const staticImports = source.match(/^import .*$/gm) ?? [];
  assert.deepEqual(staticImports, ['import { createServerFn } from "@tanstack/react-start";']);
  for (const name of [
    "permanentDeleteAdminArticle",
    "permanentDeleteAdminCase",
    "permanentDeleteAdminOrganization",
    "getAdminCasePermanentDeleteDependencies",
    "getAdminOrganizationPermanentDeleteDependencies",
  ])
    assert.match(source, new RegExp(`export const ${name} = createServerFn`));
  assert.equal(
    source.match(/await import\("\.\.\/server\/editorial\/admin\/trash-operations\.ts"\)/g)?.length,
    18,
  );
});

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const output = findProductionOutput(repoRoot);
const bundleSkip = output === null ? "run npm run build to inspect actual artifacts" : false;

test(
  "Permanent Delete persistence and SQL never reach browser assets",
  { skip: bundleSkip },
  () => {
    if (!output) return;
    for (const marker of [
      "Permanent Delete attemptId must not be empty",
      "editorial_lifecycle_attempt",
      "Unable to preview Case Permanent Delete dependencies",
      "DELETE FROM case_drafts",
    ])
      assert.deepEqual(
        findFilesContaining(output.publicDir, marker),
        [],
        `${marker} leaked into browser assets`,
      );
  },
);
