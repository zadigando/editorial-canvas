import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { withEphemeralLocalD1, withPersistedLocalD1 } from "./helpers/local-d1.ts";
import {
  createArticleDraft,
  getArticleDraft,
  saveArticleDraft,
} from "../src/server/editorial/persistence/article-drafts.ts";
import {
  createArticleRevision,
  getArticleRevision,
  listArticleRevisions,
} from "../src/server/editorial/persistence/article-revisions.ts";
import {
  reserveCanonicalPath,
  getCanonicalPath,
  resolvePath,
} from "../src/server/editorial/persistence/canonical-urls.ts";
import {
  publishProductionPackage,
  getPublishedArticle,
  withdrawPublishedArticle,
  listPublicationEvents,
} from "../src/server/editorial/persistence/publication.ts";
import { assessArticleProduction } from "../src/application/article-production.ts";
import type { ArticleDraftMetadata } from "../src/server/editorial/validation/draft.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import type { ArticleRevisionContent } from "../src/content/domain/article-revision.ts";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";

const now = "2026-09-09T12:00:00Z";
const later = "2026-09-09T13:00:00Z";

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
let counter = 0;
function freshContentId() {
  return `content-${Date.now().toString(36)}-${++counter}`;
}
/** canonical_urls.content_id is a real foreign key against articles(content_id)
 * — a reservation always requires a genuine content identity to exist first,
 * exactly like the schema requires. The C-section (URL registry) tests below
 * exercise reservation in isolation from drafts/revisions, so this creates
 * just the minimal articles row directly rather than a full draft. */
async function ensureArticle(db: D1Database, contentId: string) {
  await db
    .prepare("INSERT INTO articles (content_id, kind, created_at) VALUES (?, 'release', ?)")
    .bind(contentId, now)
    .run();
}
function freshRevisionId() {
  return `revision-${Date.now().toString(36)}-${++counter}`;
}

/** Assesses a persisted revision through the REAL assessArticleProduction()
 * boundary — this test file never re-implements or bypasses it. Adds a
 * trusted PublicationAuthorization only to the in-memory envelope handed to
 * assessment, exactly as a future approval workflow would: the persisted
 * revision row itself is never mutated to carry authorization. */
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
  const options = {
    now: later,
    publicUrl: {
      state: "resolved" as const,
      assemblyId: content.assemblyId,
      canonicalPath,
      disposition: "new-path" as const,
    },
    seoEvidence: { assemblyId: content.assemblyId, datePublished: authorizedAt },
  };
  return assessArticleProduction(input, options);
}

// ============================== A. DRAFTS ==============================

test("A1-A2. create a native release draft and read it back", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshContentId();
    const created = await createArticleDraft(ctx.db, {
      contentId,
      kind: "release",
      metadata: metadata(),
      document: document(),
      now,
    });
    assert.equal(created.version, 1);
    assert.equal(created.kind, "release");
    const loaded = await getArticleDraft(ctx.db, contentId);
    assert.deepEqual(loaded, created);
  } finally {
    await ctx.close();
  }
});

test("A3-A4. saving with the correct expectedVersion succeeds and increments version", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshContentId();
    await createArticleDraft(ctx.db, {
      contentId,
      kind: "release",
      metadata: metadata(),
      document: document(),
      now,
    });
    const result = await saveArticleDraft(ctx.db, {
      contentId,
      expectedVersion: 1,
      metadata: metadata({ title: "Título revisado" }),
      document: document("Corpo revisado."),
      now: later,
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.draft.version, 2);
    assert.equal(result.draft.metadata.title, "Título revisado");
  } finally {
    await ctx.close();
  }
});

test("A5-A6. a stale concurrent save fails explicitly and does not alter the latest data", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshContentId();
    await createArticleDraft(ctx.db, {
      contentId,
      kind: "release",
      metadata: metadata(),
      document: document(),
      now,
    });
    // Two "editors" both read version 1, then both try to save against it.
    const first = await saveArticleDraft(ctx.db, {
      contentId,
      expectedVersion: 1,
      metadata: metadata({ title: "Editor A venceu" }),
      document: document(),
      now: later,
    });
    assert.equal(first.ok, true);

    const stale = await saveArticleDraft(ctx.db, {
      contentId,
      expectedVersion: 1, // still the old version — Editor B never saw Editor A's save
      metadata: metadata({ title: "Editor B — não deveria vencer" }),
      document: document(),
      now: later,
    });
    assert.equal(stale.ok, false);
    if (stale.ok) return;
    assert.equal(stale.reason, "stale-version");
    assert.equal(stale.currentVersion, 2);

    const current = await getArticleDraft(ctx.db, contentId);
    assert.equal(current?.metadata.title, "Editor A venceu");
    assert.equal(current?.version, 2);
  } finally {
    await ctx.close();
  }
});

// ============================= B. REVISIONS =============================

test("B7-B8. create an immutable revision from a draft snapshot and retrieve it exactly", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshContentId();
    const revisionId = freshRevisionId();
    const draft = await createArticleDraft(ctx.db, {
      contentId,
      kind: "editorial",
      metadata: metadata({ title: "Matéria nativa" }),
      document: document(),
      now,
    });
    const created = await createArticleRevision(ctx.db, {
      contentId,
      revisionId,
      kind: draft.kind,
      metadata: draft.metadata,
      document: draft.document,
      now: later,
    });
    assert.equal(created.article.revision.identity.revisionId, revisionId);
    assert.equal(created.article.revision.provenance.system, "native");
    assert.equal(created.article.revision.availability, "active");
    assert.equal(created.article.revision.authorization, undefined);

    const loaded = await getArticleRevision(ctx.db, revisionId);
    assert.deepEqual(loaded, created);
  } finally {
    await ctx.close();
  }
});

test("B9. lists revisions in deterministic order", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshContentId();
    await createArticleDraft(ctx.db, {
      contentId,
      kind: "release",
      metadata: metadata(),
      document: document(),
      now,
    });
    const ids = [freshRevisionId(), freshRevisionId(), freshRevisionId()];
    for (const [i, revisionId] of ids.entries()) {
      await createArticleRevision(ctx.db, {
        contentId,
        revisionId,
        kind: "release",
        metadata: metadata(),
        document: document(`Corpo ${i}`),
        now: `2026-09-09T1${i}:00:00Z`,
      });
    }
    const listing = await listArticleRevisions(ctx.db, contentId);
    assert.deepEqual(
      listing.map((r) => r.revisionId),
      ids,
    );
    // deterministic across repeated calls, not just this once
    const again = await listArticleRevisions(ctx.db, contentId);
    assert.deepEqual(listing, again);
  } finally {
    await ctx.close();
  }
});

test("B10. no update-in-place API exists, and a duplicate revisionId insert fails", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshContentId();
    const revisionId = freshRevisionId();
    await createArticleDraft(ctx.db, {
      contentId,
      kind: "release",
      metadata: metadata(),
      document: document(),
      now,
    });
    await createArticleRevision(ctx.db, {
      contentId,
      revisionId,
      kind: "release",
      metadata: metadata(),
      document: document(),
      now: later,
    });
    await assert.rejects(() =>
      createArticleRevision(ctx.db, {
        contentId,
        revisionId, // same ID again — must conflict, never silently overwrite
        kind: "release",
        metadata: metadata({ title: "Tentativa de sobrescrever" }),
        document: document(),
        now: later,
      }),
    );
    // Direct DB-level proof there is no mutation path at all: even a raw
    // UPDATE against the table is rejected by the immutability trigger.
    await assert.rejects(() =>
      ctx.db
        .prepare("UPDATE article_revisions SET article_json = ? WHERE revision_id = ?")
        .bind("{}", revisionId)
        .run(),
    );
    const stillOriginal = await getArticleRevision(ctx.db, revisionId);
    assert.equal(stillOriginal?.article.title, metadata().title);
  } finally {
    await ctx.close();
  }
});

// =========================== C. URL REGISTRY ===========================

test("C12-C13. reserving a canonical path succeeds, and the same content reserving it again is idempotent", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshContentId();
    await ensureArticle(ctx.db, contentId);
    const first = await reserveCanonicalPath(
      ctx.db,
      contentId,
      "/releases/parceria-nacional/",
      now,
    );
    assert.equal(first.ok, true);
    const again = await reserveCanonicalPath(
      ctx.db,
      contentId,
      "/releases/parceria-nacional/",
      later,
    );
    assert.equal(again.ok, true);
    assert.equal(await getCanonicalPath(ctx.db, contentId), "/releases/parceria-nacional/");
  } finally {
    await ctx.close();
  }
});

test("C14. a different content cannot claim an already-reserved path", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const owner = freshContentId();
    const challenger = freshContentId();
    await ensureArticle(ctx.db, owner);
    await ensureArticle(ctx.db, challenger);
    await reserveCanonicalPath(ctx.db, owner, "/releases/exclusivo/", now);
    const conflict = await reserveCanonicalPath(ctx.db, challenger, "/releases/exclusivo/", later);
    assert.equal(conflict.ok, false);
    if (conflict.ok) return;
    assert.equal(conflict.reason, "conflict");
    assert.equal(conflict.ownedBy, owner);
    // the original owner is unchanged — the path never silently moved.
    assert.equal(await resolvePath(ctx.db, "/releases/exclusivo/"), owner);
  } finally {
    await ctx.close();
  }
});

test("C15. resolving a path returns the correct content identity", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshContentId();
    await ensureArticle(ctx.db, contentId);
    await reserveCanonicalPath(ctx.db, contentId, "/releases/resolvivel/", now);
    assert.equal(await resolvePath(ctx.db, "/releases/resolvivel/"), contentId);
    assert.equal(await resolvePath(ctx.db, "/releases/inexistente/"), null);
  } finally {
    await ctx.close();
  }
});

// ============================ D. PUBLICATION ============================

test("D17. a BLOCKED production assessment cannot be published", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshContentId();
    const revisionId = freshRevisionId();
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
    // No authorization attached: assessArticleProduction() will BLOCK.
    const input = {
      article: revision.article,
      body: revision.body,
      binding: revision.binding,
      snapshot: {
        articles: [revision.article],
        organizations: [],
        cases: [],
        events: [],
        terms: [],
      },
    };
    const blockedResult = await assessArticleProduction(input, {
      now: later,
      publicUrl: { state: "unresolved" },
    });
    assert.equal(blockedResult.state, "BLOCKED");

    const outcome = await publishProductionPackage(
      ctx.db,
      contentId,
      blockedResult,
      "test-actor",
      later,
    );
    assert.equal(outcome.ok, false);
    if (outcome.ok) return;
    assert.equal(outcome.reason, "blocked");
    assert.equal(await getPublishedArticle(ctx.db, contentId), null);
  } finally {
    await ctx.close();
  }
});

test("D18-D19. a READY ProductionArticlePackage can be selected, and the pointer references the exact revision", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshContentId();
    const revisionId = freshRevisionId();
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
    const readyResult = await assessReady(revision, "/releases/pronto-para-publicar/", later);
    assert.equal(readyResult.state, "READY");

    const outcome = await publishProductionPackage(
      ctx.db,
      contentId,
      readyResult,
      "editor-1",
      later,
    );
    assert.equal(outcome.ok, true);
    if (!outcome.ok) return;
    assert.equal(outcome.revisionId, revisionId);
    assert.equal(outcome.canonicalPath, "/releases/pronto-para-publicar/");

    const pointer = await getPublishedArticle(ctx.db, contentId);
    assert.equal(pointer?.revisionId, revisionId);
  } finally {
    await ctx.close();
  }
});

test("D20. editing the draft after publication does not change the public revision", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshContentId();
    const revisionId = freshRevisionId();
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
    const readyResult = await assessReady(revision, "/releases/estavel/", later);
    await publishProductionPackage(ctx.db, contentId, readyResult, "editor-1", later);

    await saveArticleDraft(ctx.db, {
      contentId,
      expectedVersion: draft.version,
      metadata: metadata({ title: "Rascunho editado após publicação" }),
      document: document("Corpo mudou, mas não o publicado."),
      now: later,
    });

    const pointer = await getPublishedArticle(ctx.db, contentId);
    assert.equal(pointer?.revisionId, revisionId);
    const published = await getArticleRevision(ctx.db, revisionId);
    assert.equal(published?.article.title, metadata().title); // unchanged
  } finally {
    await ctx.close();
  }
});

test("D21. creating a newer revision does not change the public revision", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshContentId();
    const firstRevisionId = freshRevisionId();
    const draft = await createArticleDraft(ctx.db, {
      contentId,
      kind: "release",
      metadata: metadata(),
      document: document(),
      now,
    });
    const firstRevision = await createArticleRevision(ctx.db, {
      contentId,
      revisionId: firstRevisionId,
      kind: draft.kind,
      metadata: draft.metadata,
      document: draft.document,
      now: later,
    });
    const readyResult = await assessReady(firstRevision, "/releases/primeira/", later);
    await publishProductionPackage(ctx.db, contentId, readyResult, "editor-1", later);

    const secondRevisionId = freshRevisionId();
    await createArticleRevision(ctx.db, {
      contentId,
      revisionId: secondRevisionId,
      kind: draft.kind,
      metadata: metadata({ title: "Segunda revisão, ainda não publicada" }),
      document: document(),
      now: later,
    });

    const pointer = await getPublishedArticle(ctx.db, contentId);
    assert.equal(pointer?.revisionId, firstRevisionId);
  } finally {
    await ctx.close();
  }
});

test("D22. an explicit new READY publication switches the pointer atomically", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshContentId();
    const draft = await createArticleDraft(ctx.db, {
      contentId,
      kind: "release",
      metadata: metadata(),
      document: document(),
      now,
    });
    const firstRevisionId = freshRevisionId();
    const firstRevision = await createArticleRevision(ctx.db, {
      contentId,
      revisionId: firstRevisionId,
      kind: draft.kind,
      metadata: draft.metadata,
      document: draft.document,
      now: later,
    });
    await publishProductionPackage(
      ctx.db,
      contentId,
      await assessReady(firstRevision, "/releases/troca-de-ponteiro/", later),
      "editor-1",
      later,
    );

    const secondRevisionId = freshRevisionId();
    const secondRevision = await createArticleRevision(ctx.db, {
      contentId,
      revisionId: secondRevisionId,
      kind: draft.kind,
      metadata: metadata({ title: "Correção publicada" }),
      document: document(),
      now: later,
    });
    const secondReady = await assessReady(secondRevision, "/releases/troca-de-ponteiro/", later);
    const outcome = await publishProductionPackage(
      ctx.db,
      contentId,
      secondReady,
      "editor-2",
      later,
    );
    assert.equal(outcome.ok, true);

    const pointer = await getPublishedArticle(ctx.db, contentId);
    assert.equal(pointer?.revisionId, secondRevisionId);
    // both revisions remain stored, untouched — switching the pointer never
    // deletes or mutates the previous immutable revision.
    assert.ok(await getArticleRevision(ctx.db, firstRevisionId));
  } finally {
    await ctx.close();
  }
});

test("D23. withdrawal removes the public pointer without deleting the revision or the URL", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshContentId();
    const revisionId = freshRevisionId();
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
    await publishProductionPackage(
      ctx.db,
      contentId,
      await assessReady(revision, "/releases/sera-retirado/", later),
      "editor-1",
      later,
    );

    const withdrawal = await withdrawPublishedArticle(ctx.db, contentId, "editor-1", later);
    assert.equal(withdrawal.ok, true);
    if (!withdrawal.ok) return;
    assert.equal(withdrawal.previousRevisionId, revisionId);

    assert.equal(await getPublishedArticle(ctx.db, contentId), null);
    assert.ok(await getArticleRevision(ctx.db, revisionId), "revision must remain stored");
    assert.equal(
      await getCanonicalPath(ctx.db, contentId),
      "/releases/sera-retirado/",
      "URL reservation must remain",
    );

    const secondWithdrawal = await withdrawPublishedArticle(ctx.db, contentId, "editor-1", later);
    assert.equal(secondWithdrawal.ok, false);
  } finally {
    await ctx.close();
  }
});

// =============================== E. AUDIT ===============================

test("E24-E25. publish and withdraw events record actor/time/revision", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshContentId();
    const revisionId = freshRevisionId();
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
    await publishProductionPackage(
      ctx.db,
      contentId,
      await assessReady(revision, "/releases/auditado/", later),
      "editor-audit",
      later,
    );
    await withdrawPublishedArticle(ctx.db, contentId, "editor-audit-2", later);

    const events = await listPublicationEvents(ctx.db, contentId);
    assert.equal(events.length, 2);
    assert.equal(events[0]?.operation, "publish");
    assert.equal(events[0]?.actor, "editor-audit");
    assert.equal(events[0]?.revisionId, revisionId);
    assert.equal(events[0]?.occurredAt, later);
    assert.equal(events[1]?.operation, "withdraw");
    assert.equal(events[1]?.actor, "editor-audit-2");
    assert.equal(events[1]?.revisionId, revisionId);
  } finally {
    await ctx.close();
  }
});

// ===================== RESTART / PERSISTENCE PROOF =====================

test("restart proof: draft, revision, URL reservation and publication all survive closing and recreating the persistence context", async () => {
  const persistDir = mkdtempSync(path.join(tmpdir(), "mm-editorial-restart-"));
  try {
    const contentId = freshContentId();
    const revisionId = freshRevisionId();

    // 1. create and save draft.
    let ctx = await withPersistedLocalD1(persistDir);
    await createArticleDraft(ctx.db, {
      contentId,
      kind: "release",
      metadata: metadata(),
      document: document(),
      now,
    });
    const saved = await saveArticleDraft(ctx.db, {
      contentId,
      expectedVersion: 1,
      metadata: metadata({ title: "Rascunho salvo antes do reinício" }),
      document: document(),
      now: later,
    });
    assert.equal(saved.ok, true);
    await ctx.close();

    // 2/3. close/recreate; draft remains.
    ctx = await withPersistedLocalD1(persistDir);
    const draftAfterRestart = await getArticleDraft(ctx.db, contentId);
    assert.equal(draftAfterRestart?.metadata.title, "Rascunho salvo antes do reinício");
    assert.equal(draftAfterRestart?.version, 2);

    // 4. create immutable revision.
    const revision = await createArticleRevision(ctx.db, {
      contentId,
      revisionId,
      kind: "release",
      metadata: draftAfterRestart!.metadata,
      document: draftAfterRestart!.document,
      now: later,
    });
    await ctx.close();

    // 5/6. close/recreate; revision remains unchanged.
    ctx = await withPersistedLocalD1(persistDir);
    const revisionAfterRestart = await getArticleRevision(ctx.db, revisionId);
    assert.deepEqual(revisionAfterRestart, revision);

    // 7. URL reservation remains (reserve now, prove after the next restart).
    await reserveCanonicalPath(ctx.db, contentId, "/releases/sobrevive-reinicio/", later);
    await ctx.close();

    ctx = await withPersistedLocalD1(persistDir);
    assert.equal(await getCanonicalPath(ctx.db, contentId), "/releases/sobrevive-reinicio/");

    // 8a. published pointer remains after a restart.
    const readyResult = await assessReady(
      revisionAfterRestart!,
      "/releases/sobrevive-reinicio/",
      later,
    );
    assert.equal(readyResult.state, "READY");
    const publishOutcome = await publishProductionPackage(
      ctx.db,
      contentId,
      readyResult,
      "restart-actor",
      later,
    );
    assert.equal(publishOutcome.ok, true);
    await ctx.close();

    ctx = await withPersistedLocalD1(persistDir);
    const pointerAfterRestart = await getPublishedArticle(ctx.db, contentId);
    assert.equal(pointerAfterRestart?.revisionId, revisionId);

    // 8b. withdrawal remains after a restart too.
    await withdrawPublishedArticle(ctx.db, contentId, "restart-actor", later);
    await ctx.close();

    ctx = await withPersistedLocalD1(persistDir);
    assert.equal(await getPublishedArticle(ctx.db, contentId), null);
    const events = await listPublicationEvents(ctx.db, contentId);
    assert.equal(events.length, 2);
    assert.ok(
      await getArticleRevision(ctx.db, revisionId),
      "revision must still exist post-withdrawal",
    );
    await ctx.close();
  } finally {
    rmSync(persistDir, { recursive: true, force: true });
  }
});
