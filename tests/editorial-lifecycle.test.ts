import type { EditorialDocument } from "../src/content/domain/document.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import {
  testAuth,
  signAccess,
  accessRequest,
  authEnv,
  accessClaims,
} from "./helpers/access-auth.ts";
import { createAdminOperations } from "../src/server/editorial/admin/operations.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import {
  publicArticle,
  publicArticles,
  publicArticleResponse,
} from "../src/server/editorial/public.ts";
import { publishSavedDraft } from "../src/server/editorial/persistence/lifecycle.ts";
import { ArticleContent } from "../src/rendering/article/ArticleContent.ts";
import { authoringDocument, legacyDocument } from "./helpers/authoring-document.ts";
import type { AdminResult } from "../src/admin/contracts.ts";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";

const admin = createAdminOperations(testAuth.requireEditorialContext);
const now = "2026-09-09T12:00:00Z";
const document = {
  ...authoringDocument,
  blocks: authoringDocument.blocks.filter((b) => b.type !== "image"),
};
function value<T>(r: AdminResult<T>) {
  assert.ok(r.ok, JSON.stringify(r));
  return r.data;
}
async function fixture() {
  const local = await withEphemeralLocalD1();
  const services = createEditorialServices(local.db);
  const token = await signAccess();
  const env = { ...authEnv, EDITORIAL_DB: local.db };
  return {
    local,
    services,
    run: <T>(fn: () => T) => runWithEditorialRuntimeEnv(env, fn, accessRequest(token)),
    publicRun: <T>(fn: () => T) =>
      runWithEditorialRuntimeEnv(
        { EDITORIAL_DB: local.db },
        fn,
        new Request("https://example.test/"),
      ),
    create: (id: string, kind: "release" | "editorial" = "release") =>
      services.drafts.create({
        contentId: id,
        kind,
        now,
        document,
        metadata: {
          title: id,
          summary: "Resumo verificado",
          organizationRefs: [],
          caseIds: [],
          eventIds: [],
          taxonomyRefs: [],
          byline: { kind: "person", name: "Assinatura editorial" },
        },
      }),
  };
}

test("first publish, immutable public read, preview, update, no-op, history, withdrawal and republication", async () => {
  const f = await fixture();
  try {
    await f.create("ciclo");
    assert.equal(await f.publicRun(() => publicArticle("/releases/ciclo")), null);
    const published = value(await f.run(() => admin.publish({ id: "ciclo", expectedVersion: 1 })));
    assert.deepEqual(published, { ok: true, changed: true });
    const firstHead = (await f.services.publication.getPublished("ciclo"))!;
    const firstRevision = await f.services.revisions.get(firstHead.revisionId);
    assert.deepEqual(firstRevision?.body.document, document);
    const publicFirst = (await f.publicRun(() => publicArticle("/releases/ciclo")))!;
    assert.deepEqual(publicFirst.document, document);
    assert.equal(publicFirst.byline?.kind, "person");
    assert.equal((await f.publicRun(() => publicArticles("release"))).length, 1);
    assert.equal((await f.publicRun(() => publicArticles("editorial"))).length, 0);
    const changed = structuredClone(document);
    changed.blocks.unshift({
      type: "paragraph",
      content: [{ type: "text", text: "Texto novo ainda privado" }],
    });
    assert.ok(
      value(
        await f.run(() =>
          admin.save({
            id: "ciclo",
            expectedVersion: 1,
            title: "Título novo",
            summary: "Resumo novo",
            document: changed,
          }),
        ),
      ).saved,
    );
    assert.equal(value(await f.run(() => admin.open({ id: "ciclo" }))).situation, "changes");
    assert.deepEqual(await f.publicRun(() => publicArticle("/releases/ciclo")), publicFirst);
    assert.deepEqual(
      value(await f.run(() => admin.preview({ id: "ciclo", version: 2 }))).document,
      changed,
    );
    assert.equal((await f.services.revisions.list("ciclo")).length, 1);
    assert.equal((await f.services.publication.listEvents("ciclo")).length, 1);
    assert.ok(value(await f.run(() => admin.publish({ id: "ciclo", expectedVersion: 2 }))).ok);
    const secondHead = (await f.services.publication.getPublished("ciclo"))!;
    assert.notEqual(secondHead.revisionId, firstHead.revisionId);
    assert.deepEqual(await f.services.revisions.get(firstHead.revisionId), firstRevision);
    const updated = (await f.publicRun(() => publicArticle("/releases/ciclo")))!;
    assert.deepEqual(updated.document, changed);
    assert.equal(updated.title, "Título novo");
    assert.equal(updated.path, "/releases/ciclo");
    const render = (body: typeof document) =>
      renderToStaticMarkup(
        createElement(ArticleContent, {
          title: updated.title,
          summary: updated.summary,
          byline: updated.byline,
          document: body,
          mediaResolver: () => null,
          renderUnavailableMedia: () => "Unavailable",
        }),
      );
    assert.equal(render(updated.document), render(changed));
    for (const markup of [
      '<h2 class="mm-first-heading">',
      "<h3>",
      "<strong>",
      "<em>",
      "<ul>",
      "<ol",
      "<blockquote>",
      "youtube-nocookie.com",
    ])
      assert.ok(render(updated.document).includes(markup), markup);
    assert.deepEqual(value(await f.run(() => admin.publish({ id: "ciclo", expectedVersion: 2 }))), {
      ok: true,
      changed: false,
    });
    assert.equal((await f.services.revisions.list("ciclo")).length, 2);
    assert.equal((await f.services.publication.listEvents("ciclo")).length, 2);
    const history = value(await f.run(() => admin.open({ id: "ciclo" }))).history!;
    assert.deepEqual(
      history.map((e) => [e.action, e.current]),
      [
        ["published", false],
        ["updated", true],
      ],
    );
    const draft = await f.services.drafts.get("ciclo");
    assert.ok(value(await f.run(() => admin.withdraw({ id: "ciclo", expectedVersion: 2 }))).ok);
    assert.equal(await f.services.publication.getPublished("ciclo"), null);
    assert.equal(await f.publicRun(() => publicArticle("/releases/ciclo")), null);
    assert.equal(
      (
        await f.publicRun(() =>
          publicArticleResponse(
            new Request("https://example.test/api/public-articles?path=/releases/ciclo"),
          ),
        )
      ).status,
      404,
    );
    assert.deepEqual(await f.services.drafts.get("ciclo"), draft);
    assert.equal((await f.services.revisions.list("ciclo")).length, 2);
    assert.equal(await f.services.urls.get("ciclo"), "/releases/ciclo");
    const withdrawn = value(await f.run(() => admin.open({ id: "ciclo" })));
    assert.equal(withdrawn.situation, "withdrawn");
    assert.equal(withdrawn.history!.at(-1)?.action, "withdrawn");
    assert.ok(withdrawn.history!.every((e) => !e.current));
    assert.ok(value(await f.run(() => admin.publish({ id: "ciclo", expectedVersion: 2 }))).ok);
    assert.deepEqual(
      (await f.publicRun(() => publicArticle("/releases/ciclo")))?.document,
      changed,
    );
    const events = await f.services.publication.listEvents("ciclo");
    assert.deepEqual(
      events.map((e) => e.operation),
      ["publish", "publish", "withdraw", "publish"],
    );
    assert.ok(events.every((e) => e.actor.startsWith("cloudflare-access:")));
    assert.doesNotMatch(JSON.stringify(updated), /cloudflare-access|revisionId|assemblyId/);
  } finally {
    await f.local.close();
  }
});

test("stale publication and a save interleaved immediately before commit cannot publish stale data", async () => {
  const f = await fixture();
  try {
    const original = await f.create("race");
    const racingDb: D1Database = {
      ...f.local.db,
      prepare: (sql) => f.local.db.prepare(sql),
      exec: (sql) => f.local.db.exec(sql),
      batch: async (statements) => {
        await f.services.drafts.save({
          contentId: "race",
          expectedVersion: 1,
          metadata: { ...original.metadata, title: "Outro editor" },
          document,
          now,
        });
        return f.local.db.batch(statements);
      },
    };
    const raced = await publishSavedDraft(racingDb, "race", 1, "trusted-test", now);
    assert.ok(!raced.ok && raced.reason === "conflict");
    const stale = value(await f.run(() => admin.publish({ id: "race", expectedVersion: 1 })));
    assert.ok(!stale.ok && stale.reason === "conflict");
    assert.equal((await f.services.revisions.list("race")).length, 0);
    assert.equal((await f.services.publication.listEvents("race")).length, 0);
    assert.equal(await f.services.publication.getPublished("race"), null);
    assert.equal((await f.services.drafts.get("race"))?.metadata.title, "Outro editor");
  } finally {
    await f.local.close();
  }
});

test("simultaneous publishers create one revision/event; stale withdrawal preserves public state", async () => {
  const f = await fixture();
  try {
    const draft = await f.create("simultaneo");
    const results = await Promise.all(
      [1, 2].map(() => f.run(() => admin.publish({ id: draft.contentId, expectedVersion: 1 }))),
    );
    assert.ok(results.some((r) => value(r).ok));
    assert.equal((await f.services.revisions.list(draft.contentId)).length, 1);
    assert.equal((await f.services.publication.listEvents(draft.contentId)).length, 1);
    await f.services.drafts.save({
      contentId: draft.contentId,
      expectedVersion: 1,
      metadata: draft.metadata,
      document,
      now,
    });
    const stale = value(
      await f.run(() => admin.withdraw({ id: draft.contentId, expectedVersion: 1 })),
    );
    assert.ok(!stale.ok && stale.reason === "conflict");
    assert.ok(await f.services.publication.getPublished(draft.contentId));
  } finally {
    await f.local.close();
  }
});

test("publication denial, strict browser payload and history privacy precede infrastructure", async () => {
  let reads = 0;
  const env = {
    ...authEnv,
    get EDITORIAL_DB() {
      reads++;
      throw new Error("private");
    },
  };
  for (const operation of [admin.publish, admin.withdraw, admin.open]) {
    const result = await runWithEditorialRuntimeEnv(
      env,
      () => operation({ id: "private", expectedVersion: 1 }),
      accessRequest(),
    );
    assert.ok(!result.ok && result.error.code === "authentication");
  }
  const outsider = await signAccess(accessClaims({ email: "outsider@example.test" }));
  for (const operation of [admin.publish, admin.withdraw, admin.open]) {
    const result = await runWithEditorialRuntimeEnv(
      env,
      () => operation({ id: "private", expectedVersion: 1 }),
      accessRequest(outsider),
    );
    assert.ok(!result.ok && result.error.code === "authorization");
  }
  assert.equal(reads, 0);
  const f = await fixture();
  try {
    await f.create("strict");
    for (const extra of [
      { actor: "browser" },
      { email: "browser@example.test" },
      { revisionId: "forged" },
      { state: "published" },
    ]) {
      const result = await f.run(() =>
        admin.publish({ id: "strict", expectedVersion: 1, ...extra }),
      );
      assert.ok(!result.ok && result.error.code === "invalid");
    }
    assert.equal((await f.services.revisions.list("strict")).length, 0);
  } finally {
    await f.local.close();
  }
});

test("canonical URL collision and incomplete/media-unreviewed articles fail before publication writes", async () => {
  const f = await fixture();
  try {
    await f.create("owner");
    await f.services.urls.reserve("owner", "/releases/contested", now);
    const draft = await f.create("contested");
    const collision = value(
      await f.run(() => admin.publish({ id: "contested", expectedVersion: 1 })),
    );
    assert.ok(!collision.ok && collision.reason === "url-conflict");
    for (const [id, body] of [
      ["empty", { version: 2 as const, blocks: [] }],
      ["media", authoringDocument],
      ["legacy-media", legacyDocument],
    ] as [string, EditorialDocument][]) {
      await f.services.drafts.create({
        ...draft,
        contentId: id,
        metadata: { ...draft.metadata, title: id },
        document: body,
        now,
      });
      const before = await f.services.drafts.get(id);
      const blocked = value(await f.run(() => admin.publish({ id, expectedVersion: 1 })));
      assert.ok(!blocked.ok && blocked.reason === "blocked");
      assert.deepEqual(await f.services.drafts.get(id), before);
      assert.deepEqual(await f.services.revisions.list(id), []);
      assert.deepEqual(await f.services.publication.listEvents(id), []);
    }
  } finally {
    await f.local.close();
  }
});

test("v1 legacy-safe text publishes without conversion and Blog is discoverable anonymously", async () => {
  const f = await fixture();
  try {
    const draft = await f.create("blog-legado", "editorial");
    const legacy = {
      version: 1 as const,
      blocks: document.blocks,
    };
    await f.services.drafts.save({
      contentId: draft.contentId,
      expectedVersion: 1,
      metadata: draft.metadata,
      document: legacy,
      now,
    });
    assert.ok(
      value(await f.run(() => admin.publish({ id: draft.contentId, expectedVersion: 2 }))).ok,
    );
    assert.deepEqual(
      (await f.publicRun(() => publicArticle("/blog/blog-legado")))?.document,
      legacy,
    );
    assert.equal((await f.publicRun(() => publicArticles("editorial"))).length, 1);
    assert.equal(await f.publicRun(() => publicArticle("/releases/blog-legado")), null);
  } finally {
    await f.local.close();
  }
});

test("optional summary: empty summary does not block publication; a truly empty document still blocks with a body-only message", async () => {
  const f = await fixture();
  try {
    await f.create("sem-resumo");
    assert.ok(
      value(
        await f.run(() =>
          admin.save({
            id: "sem-resumo",
            expectedVersion: 1,
            title: "sem-resumo",
            summary: "",
            document,
          }),
        ),
      ).saved,
    );
    assert.equal((await f.services.drafts.get("sem-resumo"))?.metadata.summary, undefined);
    const published = value(
      await f.run(() => admin.publish({ id: "sem-resumo", expectedVersion: 2 })),
    );
    assert.deepEqual(published, { ok: true, changed: true });
    const publicResult = (await f.publicRun(() => publicArticle("/releases/sem-resumo")))!;
    assert.equal(publicResult.summary, "");

    await f.services.drafts.create({
      contentId: "vazio",
      kind: "release",
      now,
      document: { version: 2, blocks: [] },
      metadata: {
        title: "vazio",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
    });
    const blocked = value(await f.run(() => admin.publish({ id: "vazio", expectedVersion: 1 })));
    if (blocked.ok) throw new Error("expected empty document to block publication");
    assert.equal(blocked.reason, "blocked");
    assert.doesNotMatch(blocked.message, /resumo/i);
    assert.match(blocked.message, /corpo/i);
  } finally {
    await f.local.close();
  }
});

test("no D1 keeps public reads optional; broken configured D1 is an error, not an empty collection", async () => {
  assert.deepEqual(await runWithEditorialRuntimeEnv({}, () => publicArticles("release")), []);
  assert.equal(
    await runWithEditorialRuntimeEnv({}, () => publicArticle("/releases/private")),
    null,
  );
  const request = new Request("https://example.test/api/public-articles?kind=release");
  const response = await runWithEditorialRuntimeEnv({ EDITORIAL_DB: {} }, () =>
    publicArticleResponse(request),
  );
  assert.equal(response.status, 503);
});

test("a failed audit write rolls back the revision and head together, preserving only independent URL reservation", async () => {
  const f = await fixture();
  try {
    await f.create("rollback");
    await f.local.db.exec(
      "CREATE TRIGGER qa_audit_failure BEFORE INSERT ON publication_events BEGIN SELECT RAISE(ABORT, 'QA audit unavailable'); END;",
    );
    await assert.rejects(() => f.services.lifecycle.publish("rollback", 1, "trusted-test", now));
    assert.deepEqual(await f.services.revisions.list("rollback"), []);
    assert.equal(await f.services.publication.getPublished("rollback"), null);
    assert.deepEqual(await f.services.publication.listEvents("rollback"), []);
    assert.equal(await f.services.urls.get("rollback"), "/releases/rollback");
    assert.equal((await f.services.drafts.get("rollback"))?.version, 1);
  } finally {
    await f.local.close();
  }
});

test("competing first reservations cannot create two primary URLs; a pre-existing trailing slash is preserved", async () => {
  const f = await fixture();
  try {
    const { reserveDraftCanonicalPath } =
      await import("../src/server/editorial/persistence/canonical-urls.ts");
    await f.create("address");
    const paths = await Promise.all(
      ["/releases/first/", "/releases/second/"].map((path) =>
        reserveDraftCanonicalPath(f.local.db, "address", path, 1, now),
      ),
    );
    assert.ok(paths.every((p) => p.ok));
    assert.deepEqual(paths[0], paths[1]);
    const rows = await f.local.db
      .prepare("SELECT canonical_path FROM canonical_urls WHERE content_id = 'address'")
      .all();
    assert.equal(rows.results.length, 1);
    assert.ok(value(await f.run(() => admin.publish({ id: "address", expectedVersion: 1 }))).ok);
    const path = (await f.services.urls.get("address"))!;
    assert.ok(path.endsWith("/"));
    assert.equal((await f.publicRun(() => publicArticle(path)))?.path, path);
    assert.equal((await f.publicRun(() => publicArticle(path.slice(0, -1))))?.path, path);
    await f.create("challenger");
    assert.deepEqual(
      await reserveDraftCanonicalPath(f.local.db, "challenger", path.slice(0, -1), 1, now),
      { ok: false, reason: "conflict" },
    );
  } finally {
    await f.local.close();
  }
});
