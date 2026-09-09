import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { withEphemeralLocalD1, withPersistedLocalD1 } from "./helpers/local-d1.ts";
import {
  createEditorialServices,
  getEditorialServices,
  MissingEditorialBindingError,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { getRequestCloudflareEnv } from "../src/server/editorial/runtime/request-context.ts";
import { assessArticleProduction } from "../src/application/article-production.ts";
import type { ArticleDraftMetadata } from "../src/server/editorial/validation/draft.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import type { ArticleRevisionContent } from "../src/content/domain/article-revision.ts";

// This suite proves the RUNTIME COMPOSITION boundary (src/server/editorial/
// runtime/**): that real server code can go from a Cloudflare-shaped env to
// working editorial services, request-scoped and fail-closed. It does not
// re-run the persistence lifecycle matrix already covered end-to-end by
// tests/editorial-persistence.test.ts — each scenario here touches the real
// D1-backed persistence layer just enough to prove the WIRING is real, not
// to re-prove behavior that suite already owns.

const now = "2026-09-09T12:00:00Z";
const later = "2026-09-09T13:00:00Z";

let counter = 0;
function freshContentId() {
  return `runtime-content-${Date.now().toString(36)}-${++counter}`;
}
function freshRevisionId() {
  return `runtime-revision-${Date.now().toString(36)}-${++counter}`;
}
function metadata(overrides: Partial<ArticleDraftMetadata> = {}): ArticleDraftMetadata {
  return {
    title: "MM Editorial — prova de composição de runtime",
    summary: "Resumo suficiente para a avaliação de produção e SEO.",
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

/** Assesses a persisted revision through the REAL assessArticleProduction()
 * boundary, exactly as tests/editorial-persistence.test.ts does — this
 * suite never re-implements or bypasses it either. */
async function assessReady(content: ArticleRevisionContent, canonicalPath: string) {
  const article = {
    ...content.article,
    revision: {
      ...content.article.revision,
      authorization: { ...content.article.revision.identity, approvedAt: later, publishAt: later },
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
    seoEvidence: { assemblyId: content.assemblyId, datePublished: later },
  };
  return assessArticleProduction(input, options);
}

// ==================== A. ENV EXTRACTION / FAIL-CLOSED ====================

test("A1. a valid EDITORIAL_DB binding produces usable editorial services", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const services = runWithEditorialRuntimeEnv({ EDITORIAL_DB: ctx.db }, () =>
      getEditorialServices(),
    );
    assert.ok(services.drafts && services.revisions && services.urls && services.publication);
  } finally {
    await ctx.close();
  }
});

test("A2. a missing EDITORIAL_DB binding fails only when editorial services are requested — not merely by being in a request context", () => {
  // Entering the request context with an env that has no EDITORIAL_DB at
  // all must not throw by itself — this is what keeps the current public
  // site unaffected by this binding's absence (task's fail-closed/lazy
  // requirement). Only the act of asking for editorial services fails.
  const publicResult = runWithEditorialRuntimeEnv({}, () => "public-response-unaffected");
  assert.equal(publicResult, "public-response-unaffected");

  assert.throws(
    () => runWithEditorialRuntimeEnv({}, () => getEditorialServices()),
    MissingEditorialBindingError,
  );
});

test("A3. calling for editorial services outside any request context also fails explicitly (never a mock)", () => {
  assert.equal(getRequestCloudflareEnv(), undefined);
  assert.throws(() => getEditorialServices(), MissingEditorialBindingError);
});

test("A4. a malformed EDITORIAL_DB (wrong shape) fails explicitly, never silently accepted", () => {
  const notADatabase = { EDITORIAL_DB: "not-a-database" };
  assert.throws(
    () => runWithEditorialRuntimeEnv(notADatabase, () => getEditorialServices()),
    MissingEditorialBindingError,
  );

  const missingMethods = { EDITORIAL_DB: { prepare: () => undefined } }; // no batch/exec
  assert.throws(
    () => runWithEditorialRuntimeEnv(missingMethods, () => getEditorialServices()),
    MissingEditorialBindingError,
  );
});

test("A5. MissingEditorialBindingError is a distinguishable error type, not a generic Error", () => {
  try {
    getEditorialServices();
    assert.fail("expected getEditorialServices() to throw outside a request context");
  } catch (error) {
    assert.ok(error instanceof MissingEditorialBindingError);
    assert.ok(error instanceof Error);
    assert.equal((error as Error).name, "MissingEditorialBindingError");
  }
});

// ==================== B. REQUEST ISOLATION / CONCURRENCY ====================

test("B1. two sequential request contexts with different envs never see each other's env", async () => {
  const ctxA = await withEphemeralLocalD1();
  const ctxB = await withEphemeralLocalD1();
  try {
    const seenInA = runWithEditorialRuntimeEnv({ EDITORIAL_DB: ctxA.db }, () =>
      getRequestCloudflareEnv(),
    );
    const seenInB = runWithEditorialRuntimeEnv({ EDITORIAL_DB: ctxB.db }, () =>
      getRequestCloudflareEnv(),
    );
    assert.equal((seenInA as { EDITORIAL_DB: unknown }).EDITORIAL_DB, ctxA.db);
    assert.equal((seenInB as { EDITORIAL_DB: unknown }).EDITORIAL_DB, ctxB.db);
    assert.notEqual(seenInA, seenInB);
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
});

test("B2. two CONCURRENT request contexts (interleaved awaits, same isolate) never leak DB/service state into each other", async () => {
  const ctxA = await withEphemeralLocalD1();
  const ctxB = await withEphemeralLocalD1();
  try {
    const sharedContentId = freshContentId(); // deliberately the SAME id in both DBs — separate databases make this safe
    const yieldTick = () => new Promise((resolve) => setTimeout(resolve, 0));

    async function runRequest(db: typeof ctxA.db, title: string) {
      return runWithEditorialRuntimeEnv({ EDITORIAL_DB: db }, async () => {
        const services = getEditorialServices();
        await services.drafts.create({
          contentId: sharedContentId,
          kind: "editorial",
          metadata: metadata({ title }),
          document: document(),
          now,
        });
        await yieldTick(); // yield control mid-request, exactly the interleaving point that breaks a module-global
        const services2 = getEditorialServices(); // re-derived after the yield — must still resolve to THIS request's db
        const readBack = await services2.drafts.get(sharedContentId);
        return readBack?.metadata.title;
      });
    }

    const [titleSeenByA, titleSeenByB] = await Promise.all([
      runRequest(ctxA.db, "Título do contexto A"),
      runRequest(ctxB.db, "Título do contexto B"),
    ]);

    assert.equal(titleSeenByA, "Título do contexto A");
    assert.equal(titleSeenByB, "Título do contexto B");
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
});

// ==================== C. COMPOSITION REUSES REAL PERSISTENCE ====================

test("C1. drafts composed through services reproduce the real persistence layer's exact optimistic-concurrency contract (not a simplified fake)", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(ctx.db);
    const contentId = freshContentId();
    await services.drafts.create({
      contentId,
      kind: "editorial",
      metadata: metadata(),
      document: document(),
      now,
    });
    // A stale expectedVersion must fail with the rich {reason,currentVersion}
    // shape the real saveArticleDraft() returns — a fake/simplified
    // repository would be unlikely to reproduce this exact contract.
    const stale = await services.drafts.save({
      contentId,
      expectedVersion: 99,
      metadata: metadata({ title: "Tentativa obsoleta" }),
      document: document(),
      now: later,
    });
    assert.deepEqual(stale, { ok: false, reason: "stale-version", currentVersion: 1 });
  } finally {
    await ctx.close();
  }
});

test("C2. every service group (drafts/revisions/urls/publication) genuinely operates against the supplied D1 binding, end to end", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(ctx.db);
    const contentId = freshContentId();
    const revisionId = freshRevisionId();
    const canonicalPath = `/materias/${contentId}`;

    await services.drafts.create({
      contentId,
      kind: "editorial",
      metadata: metadata(),
      document: document(),
      now,
    });
    const revision = await services.revisions.create({
      contentId,
      revisionId,
      kind: "editorial",
      metadata: metadata(),
      document: document(),
      now,
    });
    assert.equal((await services.revisions.get(revisionId))?.body.identity.revisionId, revisionId);

    const reservation = await services.urls.reserve(contentId, canonicalPath, now);
    assert.equal(reservation.ok, true);
    assert.equal(await services.urls.get(contentId), canonicalPath);
    assert.equal(await services.urls.resolve(canonicalPath), contentId);

    const assessment = await assessReady(revision, canonicalPath);
    assert.equal(assessment.state, "READY");
    const publish = await services.publication.publish(
      contentId,
      assessment,
      "runtime-test",
      later,
    );
    assert.equal(publish.ok, true);
    assert.equal((await services.publication.getPublished(contentId))?.revisionId, revisionId);

    const withdraw = await services.publication.withdraw(contentId, "runtime-test", later);
    assert.equal(withdraw.ok, true);
    assert.equal(await services.publication.getPublished(contentId), null);

    const events = await services.publication.listEvents(contentId);
    assert.deepEqual(
      events.map((e) => e.operation),
      ["publish", "withdraw"],
    );
  } finally {
    await ctx.close();
  }
});

// ==================== D. LOCAL PERSISTENT D1 THROUGH THE RUNTIME PATH ====================

test("D1. a persistent local D1 binding, injected through runWithEditorialRuntimeEnv/getEditorialServices, survives closing and recreating the runtime context", async () => {
  const persistDir = mkdtempSync(path.join(tmpdir(), "mm-editorial-runtime-d1-"));
  try {
    const contentId = freshContentId();

    const first = await withPersistedLocalD1(persistDir);
    try {
      await runWithEditorialRuntimeEnv({ EDITORIAL_DB: first.db }, async () => {
        await getEditorialServices().drafts.create({
          contentId,
          kind: "editorial",
          metadata: metadata({ title: "Sobrevive ao restart" }),
          document: document(),
          now,
        });
      });
    } finally {
      await first.close();
    }

    // Fresh runtime context AND fresh D1 handle — proves the data lives in
    // the on-disk store, not in anything held by the first context/handle.
    const second = await withPersistedLocalD1(persistDir);
    try {
      const title = await runWithEditorialRuntimeEnv({ EDITORIAL_DB: second.db }, () =>
        getEditorialServices()
          .drafts.get(contentId)
          .then((d) => d?.metadata.title),
      );
      assert.equal(title, "Sobrevive ao restart");
    } finally {
      await second.close();
    }
  } finally {
    rmSync(persistDir, { recursive: true, force: true });
  }
});
