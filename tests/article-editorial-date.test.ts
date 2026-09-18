// MM Editorial — Editorial Date Slice A: domain/validation, immutable revision
// snapshotting, and the denormalized article_publication_head.editorial_date
// projection. Scope is deliberately narrow — no admin UI, no public ordering,
// no SEO wiring (all explicitly deferred to later slices).
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Miniflare } from "miniflare";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { applyMigrations, loadMigrationsFromDisk } from "../src/server/editorial/db/migrate.ts";
import { articleSchema, calendarDaySchema } from "../src/content/validation/archive.ts";
import { articleDraftMetadataSchema } from "../src/server/editorial/validation/draft.ts";
import { articleMetadataFingerprint } from "../src/content/fingerprint.ts";
import {
  createArticleDraft,
  saveArticleDraft,
} from "../src/server/editorial/persistence/article-drafts.ts";
import { createArticleRevision } from "../src/server/editorial/persistence/article-revisions.ts";
import {
  publishProductionPackage,
  getPublishedArticle,
} from "../src/server/editorial/persistence/publication.ts";
import { publishSavedDraft } from "../src/server/editorial/persistence/lifecycle.ts";
import { createEditorialServices } from "../src/server/editorial/runtime/services.ts";
import { assessArticleProduction } from "../src/application/article-production.ts";
import type { ArticleDraftMetadata } from "../src/server/editorial/validation/draft.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import type { ArticleRevisionContent } from "../src/content/domain/article-revision.ts";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";

const migrationsDir = new URL("../src/server/editorial/db/migrations", import.meta.url).pathname;
const now = "2026-09-09T12:00:00Z";
const later = "2026-09-09T13:00:00Z";
let seq = 0;
const freshId = (prefix: string) => `${prefix}-${(seq++).toString(36)}`;

function metadata(overrides: Partial<ArticleDraftMetadata> = {}): ArticleDraftMetadata {
  return {
    title: "MM inicia parceria com fornecedora nacional",
    summary: "Resumo suficiente para SEO e revisão.",
    organizationRefs: [],
    caseIds: [],
    eventIds: [],
    taxonomyRefs: [],
    ...overrides,
  };
}
function document(text = "Corpo do artigo nativo."): EditorialDocument {
  return { version: 2, blocks: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

async function assessReady(
  content: ArticleRevisionContent,
  canonicalPath: string,
  authorizedAt: string,
) {
  const article = {
    ...content.article,
    revision: {
      ...content.article.revision,
      authorization: {
        ...content.article.revision.identity,
        approvedAt: authorizedAt,
        publishAt: authorizedAt,
      },
    },
  };
  const input = {
    article,
    body: content.body,
    binding: content.binding,
    snapshot: { articles: [article], organizations: [], cases: [], events: [], terms: [] },
  };
  return assessArticleProduction(input, {
    now: authorizedAt,
    publicUrl: {
      state: "resolved" as const,
      assemblyId: content.assemblyId,
      canonicalPath,
      disposition: "new-path" as const,
    },
    seoEvidence: { assemblyId: content.assemblyId, datePublished: authorizedAt },
  });
}

// =========================== 1-2. VALIDATION ===========================

test("1. calendarDaySchema accepts valid YYYY-MM-DD, including a leap day", () => {
  assert.equal(calendarDaySchema.safeParse("2026-09-15").success, true);
  assert.equal(calendarDaySchema.safeParse("2024-02-29").success, true);
});

test("2. calendarDaySchema rejects partial, malformed, non-calendar and datetime values", () => {
  for (const value of ["2026", "2026-09", "15/09/2026", "2026-02-30", "2026-09-15T00:00:00Z"])
    assert.equal(calendarDaySchema.safeParse(value).success, false, value);
});

test("2b. Article.editorialDate is optional and rejects a bad value when present", () => {
  const base = {
    type: "article" as const,
    kind: "release" as const,
    title: "Título",
    revision: {
      identity: { contentId: "a", revisionId: "r" },
      provenance: { system: "native" as const },
      availability: "active" as const,
    },
    organizationRefs: [],
    caseIds: [],
    eventIds: [],
    taxonomyRefs: [],
  };
  assert.equal(articleSchema.safeParse(base).success, true);
  assert.equal(articleSchema.safeParse({ ...base, editorialDate: "2026-09-15" }).success, true);
  assert.equal(articleSchema.safeParse({ ...base, editorialDate: "2026-02-30" }).success, false);
});

// ======================= 3. OLD DRAFT COMPATIBILITY =======================

test("3. old draft metadata without editorialDate remains valid", () => {
  const parsed = articleDraftMetadataSchema.parse(metadata());
  assert.equal("editorialDate" in parsed, false);
});

// ============= 4-5. REVISION SNAPSHOTTING + METADATA FINGERPRINT =============

test("4. buildRevisionContent copies metadata.editorialDate onto the immutable Article snapshot", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("ed");
    const draft = await createArticleDraft(ctx.db, {
      contentId,
      kind: "release",
      metadata: metadata({ editorialDate: "2019-03-15" }),
      document: document(),
      now,
    });
    const revision = await createArticleRevision(ctx.db, {
      contentId,
      revisionId: freshId("rev"),
      kind: draft.kind,
      metadata: draft.metadata,
      document: draft.document,
      now: later,
    });
    assert.equal(revision.article.editorialDate, "2019-03-15");
  } finally {
    await ctx.close();
  }
});

test("4b. a revision built from metadata without editorialDate has no such field, and stays parseable", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("ed");
    const draft = await createArticleDraft(ctx.db, {
      contentId,
      kind: "release",
      metadata: metadata(),
      document: document(),
      now,
    });
    const revision = await createArticleRevision(ctx.db, {
      contentId,
      revisionId: freshId("rev"),
      kind: draft.kind,
      metadata: draft.metadata,
      document: draft.document,
      now: later,
    });
    assert.equal("editorialDate" in revision.article, false);
  } finally {
    await ctx.close();
  }
});

test("5. the metadata fingerprint changes when editorialDate changes, all else equal", async () => {
  const withoutDate = metadata();
  const withDate = metadata({ editorialDate: "2019-03-15" });
  const differentDate = metadata({ editorialDate: "2019-03-16" });
  const article = (m: ArticleDraftMetadata) => ({
    type: "article" as const,
    kind: "release" as const,
    title: m.title,
    summary: m.summary,
    organizationRefs: m.organizationRefs,
    caseIds: m.caseIds,
    eventIds: m.eventIds,
    taxonomyRefs: m.taxonomyRefs,
    ...(m.editorialDate !== undefined ? { editorialDate: m.editorialDate } : {}),
    revision: {
      identity: { contentId: "c", revisionId: "r" },
      provenance: { system: "native" as const },
      availability: "active" as const,
    },
  });
  const a = await articleMetadataFingerprint(article(withoutDate));
  const b = await articleMetadataFingerprint(article(withDate));
  const c = await articleMetadataFingerprint(article(differentDate));
  assert.notEqual(a, b);
  assert.notEqual(b, c);
});

// ===================== 6. MIGRATION COMPATIBILITY =====================

test("6. MIGRATION SAFETY: an Article published under migrations 0001-0010 only survives migration 0011 with an intact, still-readable publication head (editorial_date NULL)", async () => {
  const persistDir = mkdtempSync(path.join(tmpdir(), "mm-article-editorial-date-migration-"));
  const mf = new Miniflare({
    modules: true,
    cf: false,
    script: "export default { async fetch() { return new Response('migration-safety'); } }",
    d1Databases: { DB: "mm-article-editorial-date-migration" },
    d1Persist: persistDir,
  });
  try {
    const db = (await mf.getD1Database("DB")) as unknown as D1Database;
    const allMigrations = loadMigrationsFromDisk(migrationsDir);
    const preSliceA = allMigrations.filter((m) => m.filename < "0011_article_editorial_date.sql");
    assert.ok(
      preSliceA.length > 0 &&
        preSliceA.every((m) => m.filename !== "0011_article_editorial_date.sql"),
    );
    await applyMigrations(db, preSliceA);

    const contentId = "article-legacy-pre-slice-a";
    const revisionId = "legacy-revision-1";
    const canonicalPath = "/releases/legado-pre-slice-a";
    const legacyMetadata = metadata();
    const article = {
      type: "article" as const,
      kind: "release" as const,
      title: legacyMetadata.title,
      summary: legacyMetadata.summary,
      organizationRefs: [],
      caseIds: [],
      eventIds: [],
      taxonomyRefs: [],
      revision: {
        identity: { contentId, revisionId },
        provenance: { system: "native" as const },
        availability: "active" as const,
        authorization: {
          contentId,
          revisionId,
          approvedAt: "2019-01-01T00:00:00Z",
          publishAt: "2019-01-01T00:00:00Z",
        },
      },
    };
    const body = document();
    const trace = {
      sourceKey: contentId,
      sourceRevision: revisionId,
      normalizationVersion: "editorial-document-v1",
      inputFingerprint: "legacy-fingerprint",
    };
    const binding = {
      version: 1 as const,
      identity: { contentId, revisionId },
      metadataFingerprint: await articleMetadataFingerprint(article),
      bodyFingerprint: "legacy-body-fingerprint",
      traceFingerprint: "legacy-trace-fingerprint",
      normalizationStatus: "complete" as const,
    };
    // Exactly the pre-Slice-A row shapes (no editorial_date column): a
    // faithful simulation of "published using migrations through 0010."
    await db.batch([
      db
        .prepare("INSERT INTO articles (content_id, kind, created_at) VALUES (?, 'release', ?)")
        .bind(contentId, "2019-01-01T00:00:00Z"),
      db
        .prepare(
          `INSERT INTO article_revisions
             (revision_id, content_id, article_json, document_json, trace_json, binding_json,
              normalization_status, metadata_fingerprint, body_fingerprint, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'complete', ?, ?, ?)`,
        )
        .bind(
          revisionId,
          contentId,
          JSON.stringify(article),
          JSON.stringify(body),
          JSON.stringify(trace),
          JSON.stringify(binding),
          binding.metadataFingerprint,
          binding.bodyFingerprint,
          "2019-01-01T00:00:00Z",
        ),
      db
        .prepare(
          "INSERT INTO canonical_urls (canonical_path, content_id, is_primary, reserved_at) VALUES (?, ?, 1, ?)",
        )
        .bind(canonicalPath, contentId, "2019-01-01T00:00:00Z"),
      db
        .prepare(
          "INSERT INTO article_publication_head (content_id, revision_id, assembly_id, published_at) VALUES (?, ?, 'legacy-assembly', ?)",
        )
        .bind(contentId, revisionId, "2019-01-01T00:00:00Z"),
      db
        .prepare(
          "INSERT INTO publication_events (content_id, revision_id, operation, actor, occurred_at) VALUES (?, ?, 'publish', 'legacy-actor', ?)",
        )
        .bind(contentId, revisionId, "2019-01-01T00:00:00Z"),
    ]);

    const result = await applyMigrations(db, allMigrations);
    assert.ok(result.applied.includes("0011_article_editorial_date.sql"));

    const pointer = await getPublishedArticle(db, contentId);
    assert.ok(pointer);
    assert.equal(pointer?.revisionId, revisionId);
    assert.equal(pointer?.editorialDate, null);

    // Re-applying is idempotent and stays NULL — no accidental backfill.
    const rerun = await applyMigrations(db, allMigrations);
    assert.equal(rerun.applied.length, 0);
    assert.equal((await getPublishedArticle(db, contentId))?.editorialDate, null);
  } finally {
    await mf.dispose();
  }
});

// ================= 7-8. PUBLICATION PROJECTION (low-level) =================

test("7. publishProductionPackage projects editorialDate from the immutable revision onto article_publication_head", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("proj");
    const revisionId = freshId("rev");
    const draft = await createArticleDraft(ctx.db, {
      contentId,
      kind: "release",
      metadata: metadata({ editorialDate: "2019-03-15" }),
      document: document(),
      now,
    });
    const revision = await createArticleRevision(ctx.db, {
      contentId,
      revisionId,
      kind: draft.kind,
      metadata: draft.metadata,
      document: draft.document,
      now: later,
    });
    const readyResult = await assessReady(revision, "/releases/projecao-data-editorial", later);
    assert.equal(readyResult.state, "READY");
    if (readyResult.state === "READY") assert.equal(readyResult.value.editorialDate, "2019-03-15");

    const outcome = await publishProductionPackage(
      ctx.db,
      contentId,
      readyResult,
      "editor-1",
      later,
    );
    assert.equal(outcome.ok, true);

    const pointer = await getPublishedArticle(ctx.db, contentId);
    assert.equal(pointer?.editorialDate, "2019-03-15");
  } finally {
    await ctx.close();
  }
});

test("8. publishProductionPackage projects NULL when the revision has no editorialDate", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("proj");
    const revisionId = freshId("rev");
    const draft = await createArticleDraft(ctx.db, {
      contentId,
      kind: "release",
      metadata: metadata(),
      document: document(),
      now,
    });
    const revision = await createArticleRevision(ctx.db, {
      contentId,
      revisionId,
      kind: draft.kind,
      metadata: draft.metadata,
      document: draft.document,
      now: later,
    });
    const readyResult = await assessReady(revision, "/releases/sem-data-editorial", later);
    assert.equal(readyResult.state, "READY");
    if (readyResult.state === "READY") assert.equal("editorialDate" in readyResult.value, false);

    await publishProductionPackage(ctx.db, contentId, readyResult, "editor-1", later);
    const pointer = await getPublishedArticle(ctx.db, contentId);
    assert.equal(pointer?.editorialDate, null);
  } finally {
    await ctx.close();
  }
});

// ============ 9-11. REAL PUBLISH PATH (publishSavedDraft/services) ============

test("9. a later revision's editorialDate only updates the projection once THAT revision is actually published", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(ctx.db);
    const contentId = freshId("real");
    await createArticleDraft(ctx.db, {
      contentId,
      kind: "release",
      metadata: metadata({ editorialDate: "2019-03-15" }),
      document: document(),
      now,
    });
    const firstPublish = await publishSavedDraft(ctx.db, contentId, 1, "actor-1", now);
    assert.equal(firstPublish.ok, true);
    assert.equal((await services.publication.getPublished(contentId))?.editorialDate, "2019-03-15");

    // Draft-only metadata change (new editorialDate), not yet published.
    await saveArticleDraft(ctx.db, {
      contentId,
      expectedVersion: 1,
      metadata: metadata({ editorialDate: "2019-04-01" }),
      document: document(),
      now: later,
    });
    // 10. Draft-only change must not move the current publication projection.
    assert.equal((await services.publication.getPublished(contentId))?.editorialDate, "2019-03-15");

    const secondPublish = await publishSavedDraft(ctx.db, contentId, 2, "actor-1", later);
    assert.equal(secondPublish.ok, true);
    assert.equal((await services.publication.getPublished(contentId))?.editorialDate, "2019-04-01");
  } finally {
    await ctx.close();
  }
});

test("11. withdrawal removes the projection, and republishing from the same immutable revision reconstructs it", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(ctx.db);
    const contentId = freshId("wd");
    await createArticleDraft(ctx.db, {
      contentId,
      kind: "release",
      metadata: metadata({ editorialDate: "2020-06-01" }),
      document: document(),
      now,
    });
    await publishSavedDraft(ctx.db, contentId, 1, "actor-1", now);
    assert.equal((await services.publication.getPublished(contentId))?.editorialDate, "2020-06-01");

    const withdrawal = await services.publication.withdraw(contentId, "actor-1", later);
    assert.equal(withdrawal.ok, true);
    assert.equal(await services.publication.getPublished(contentId), null);

    // Republish without a new revision — same content_id/version conflict
    // guard means we must re-save first to bump the version, then republish.
    await saveArticleDraft(ctx.db, {
      contentId,
      expectedVersion: 1,
      metadata: metadata({ editorialDate: "2020-06-01" }),
      document: document(),
      now: later,
    });
    const republish = await publishSavedDraft(ctx.db, contentId, 2, "actor-1", later);
    assert.equal(republish.ok, true);
    assert.equal((await services.publication.getPublished(contentId))?.editorialDate, "2020-06-01");
  } finally {
    await ctx.close();
  }
});
