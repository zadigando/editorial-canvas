import assert from "node:assert/strict";
import { test } from "node:test";
import { createAdminOperations } from "../src/server/editorial/admin/operations.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { defaultFilters, type AdminResult } from "../src/admin/contracts.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import type { ArticleDraftMetadata } from "../src/server/editorial/validation/draft.ts";
import { assessArticleProduction } from "../src/application/article-production.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import {
  accessClaims,
  accessRequest,
  authEnv,
  signAccess,
  testAuth,
} from "./helpers/access-auth.ts";

const admin = createAdminOperations(testAuth.requireEditorialContext);
const now = "2026-09-09T12:00:00Z";
const later = "2026-09-09T13:00:00Z";
function value<T>(result: AdminResult<T>): T {
  assert.ok(result.ok, JSON.stringify(result));
  return result.data;
}
function metadata(title: string, extra: Partial<ArticleDraftMetadata> = {}): ArticleDraftMetadata {
  return {
    title,
    summary: "Resumo suficiente para publicação e SEO.",
    organizationRefs: [],
    caseIds: [],
    eventIds: [],
    taxonomyRefs: [],
    ...extra,
  };
}
const document: EditorialDocument = {
  version: 2,
  blocks: [{ type: "paragraph", content: [{ type: "text", text: "Texto preservado do artigo." }] }],
};

async function fixture() {
  const local = await withEphemeralLocalD1();
  const services = createEditorialServices(local.db);
  const token = await signAccess();
  return {
    local,
    services,
    run: <T>(operation: () => T) =>
      runWithEditorialRuntimeEnv(
        { ...authEnv, EDITORIAL_DB: local.db },
        operation,
        accessRequest(token),
      ),
  };
}

test("every admin operation denies missing or unauthorized Access identity before data access", async () => {
  let reads = 0;
  const env = {
    ...authEnv,
    get EDITORIAL_DB() {
      reads++;
      throw new Error("must not read D1");
    },
  };
  const operations: Array<() => Promise<AdminResult<unknown>>> = [
    () => admin.session(),
    () => admin.list(defaultFilters),
    () => admin.open({ id: "unknown" }),
    () => admin.create({ title: "X", kind: "release" }),
    () => admin.save({}),
    () => admin.preview({ id: "unknown", version: 1 }),
  ];
  for (const operation of operations) {
    const missing = await runWithEditorialRuntimeEnv(env, operation, accessRequest());
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.error.code, "authentication");
    const token = await signAccess(accessClaims({ email: "outsider@example.test" }));
    const denied = await runWithEditorialRuntimeEnv(env, operation, accessRequest(token));
    assert.equal(denied.ok, false);
    if (!denied.ok) assert.equal(denied.error.code, "authorization");
  }
  assert.equal(reads, 0);
});

test("authorized empty collection, search by title/summary, type filtering and ordering", async () => {
  const f = await fixture();
  try {
    assert.deepEqual(value(await f.run(() => admin.list(defaultFilters))), {
      items: [],
      total: 0,
      limit: 100,
    });
    await f.services.drafts.create({
      contentId: "release",
      kind: "release",
      metadata: metadata("Nova pauta", { summary: "Especial sobre logística" }),
      document,
      now,
    });
    await f.services.drafts.create({
      contentId: "blog",
      kind: "editorial",
      metadata: metadata("Análise editorial"),
      document,
      now: later,
    });
    const all = value(await f.run(() => admin.list(defaultFilters)));
    assert.deepEqual(
      all.items.map((item) => item.id),
      ["blog", "release"],
    );
    assert.equal(all.total, 2);
    for (const filters of [{ q: "NOVA" }, { q: "logística" }, { kind: "release" }]) {
      assert.deepEqual(
        value(await f.run(() => admin.list({ ...defaultFilters, ...filters }))).items.map(
          (item) => item.id,
        ),
        ["release"],
      );
    }
    assert.deepEqual(
      value(await f.run(() => admin.list({ ...defaultFilters, kind: "editorial" }))).items.map(
        (item) => item.kind,
      ),
      ["editorial"],
    );
    assert.deepEqual(value(await f.run(() => admin.list({ ...defaultFilters, q: "absent" }))), {
      items: [],
      total: 2,
      limit: 100,
    });
    assert.deepEqual(
      value(await f.run(() => admin.list({ ...defaultFilters, sort: "title" }))).items.map(
        (item) => item.id,
      ),
      ["blog", "release"],
    );
    assert.deepEqual(value(await f.run(() => admin.session())), { email: "editor-a@example.test" });
  } finally {
    await f.local.close();
  }
});

test("authorized Release and Blog creation requires title, creates only a draft, and opens it", async () => {
  const f = await fixture();
  try {
    for (const kind of ["release", "editorial"] as const) {
      const draft = value(
        await f.run(() => admin.create({ title: "  Título provisório  ", kind })),
      );
      assert.equal(draft.kind, kind);
      assert.equal(draft.title, "Título provisório");
      assert.equal(draft.situation, "draft");
      assert.deepEqual(value(await f.run(() => admin.open({ id: draft.id }))), draft);
      assert.deepEqual((await f.services.drafts.get(draft.id))?.document, {
        version: 2,
        blocks: [],
      });
      assert.equal(await f.services.publication.getPublished(draft.id), null);
      assert.deepEqual(await f.services.revisions.list(draft.id), []);
    }
    for (const input of [
      { title: "", kind: "release" },
      { title: "   ", kind: "editorial" },
      { kind: "release" },
      { title: "X", kind: "case" },
    ]) {
      const result = await f.run(() => admin.create(input));
      assert.ok(!result.ok && result.error.code === "invalid");
    }
    assert.equal(value(await f.run(() => admin.list(defaultFilters))).total, 2);
    const missing = await f.run(() => admin.open({ id: "missing" }));
    assert.ok(!missing.ok && missing.error.code === "not-found");
  } finally {
    await f.local.close();
  }
});

test("title/summary survive reopening and every unexposed metadata/body field survives save", async () => {
  const f = await fixture();
  try {
    await f.local.db.batch([
      f.local.db
        .prepare("INSERT INTO organizations (content_id, created_at) VALUES (?, ?)")
        .bind("organization-test", now),
      f.local.db
        .prepare("INSERT INTO cases (content_id, created_at) VALUES (?, ?)")
        .bind("case-test", now),
      f.local.db
        .prepare("INSERT INTO events (content_id, created_at) VALUES (?, ?)")
        .bind("event-test", now),
    ]);
    const originalMetadata = metadata("Antes", {
      organizationRefs: [{ organizationId: "organization-test", role: "mentioned" }],
      caseIds: ["case-test"],
      eventIds: ["event-test"],
      taxonomyRefs: [{ termId: "term-test", kind: "topic" }],
      byline: { kind: "person", name: "Pessoa de teste" },
      mediaIds: ["media-test"],
    });
    const body: EditorialDocument = {
      ...document,
      blocks: [
        ...document.blocks,
        {
          type: "image",
          media: {
            source: "native",
            role: "body",
            mediaId: "media-test",
            alt: "Descrição preservada",
            caption: [{ type: "text", text: "Legenda preservada" }],
            sourceDimensions: { width: 800, height: 600 },
          },
        },
      ],
    };
    await f.services.drafts.create({
      contentId: "existing",
      kind: "release",
      metadata: originalMetadata,
      document: body,
      now,
    });
    const opened = value(await f.run(() => admin.open({ id: "existing" })));
    assert.deepEqual(opened.document, body);
    assert.ok(!("metadata" in opened));
    const outcome = value(
      await f.run(() =>
        admin.save({
          id: opened.id,
          expectedVersion: opened.version,
          title: "Depois",
          summary: "Novo resumo",
        }),
      ),
    );
    assert.ok(outcome.saved);
    const reopened = value(await f.run(() => admin.open({ id: opened.id })));
    assert.equal(reopened.title, "Depois");
    assert.equal(reopened.summary, "Novo resumo");
    const row = await f.services.drafts.get(opened.id);
    assert.deepEqual(row?.metadata, {
      ...originalMetadata,
      title: "Depois",
      summary: "Novo resumo",
    });
    assert.deepEqual(row?.document, body);
    assert.equal(row?.kind, "release");
    value(
      await f.run(() =>
        admin.save({
          id: opened.id,
          expectedVersion: reopened.version,
          title: "Depois",
          summary: "   ",
        }),
      ),
    );
    const cleared = await f.services.drafts.get(opened.id);
    assert.equal(cleared?.metadata.summary, undefined);
    assert.deepEqual(cleared?.document, body);
  } finally {
    await f.local.close();
  }
});

test("browser mutation cannot supply actor, content identity on create, kind on save, or hidden metadata", async () => {
  const f = await fixture();
  try {
    const draft = value(await f.run(() => admin.create({ kind: "editorial", title: "Original" })));
    for (const forbidden of [
      { actor: "forged" },
      { actor: { id: "forged" } },
      { kind: "release" },
      { organizationRefs: [] },
      { metadata: metadata("forged") },
    ]) {
      const result = await f.run(() =>
        admin.save({
          id: draft.id,
          expectedVersion: draft.version,
          title: "Forged",
          summary: "",
          ...forbidden,
        }),
      );
      assert.ok(!result.ok && result.error.code === "invalid");
    }
    for (const forbidden of [{ actor: "forged" }, { id: "browser-id" }]) {
      const result = await f.run(() =>
        admin.create({ kind: "release", title: "Forged", ...forbidden }),
      );
      assert.ok(!result.ok && result.error.code === "invalid");
    }
    const row = await f.services.drafts.get(draft.id);
    assert.equal(row?.kind, "editorial");
    assert.equal(row?.version, 1);
    assert.equal(row?.metadata.title, "Original");
  } finally {
    await f.local.close();
  }
});

test("stale and simultaneous saves never overwrite a newer draft", async () => {
  const f = await fixture();
  try {
    const draft = value(await f.run(() => admin.create({ kind: "editorial", title: "Original" })));
    const save = (title: string) =>
      f.run(() => admin.save({ id: draft.id, expectedVersion: draft.version, title, summary: "" }));
    const outcomes = (await Promise.all([save("Tab A"), save("Tab B")])).map(value);
    assert.equal(outcomes.filter((outcome) => outcome.saved).length, 1);
    assert.equal(outcomes.filter((outcome) => !outcome.saved).length, 1);
    const current = await f.services.drafts.get(draft.id);
    assert.equal(current?.version, 2);
    assert.deepEqual(value(await save("Stale overwrite")), { saved: false, conflict: true });
    assert.deepEqual(await f.services.drafts.get(draft.id), current);
  } finally {
    await f.local.close();
  }
});

test("situations derive from persisted revision content and publication history, including body-only changes and withdrawal", async () => {
  const f = await fixture();
  try {
    for (const id of ["never-published", "live", "changed", "withdrawn", "body-changed"]) {
      const meta = metadata(`Artigo ${id}`);
      await f.services.drafts.create({
        contentId: id,
        kind: "editorial",
        metadata: meta,
        document,
        now,
      });
      if (id === "never-published") continue;
      const revision = await f.services.revisions.create({
        contentId: id,
        revisionId: `revision-${id}`,
        kind: "editorial",
        metadata: meta,
        document,
        now,
      });
      const article = {
        ...revision.article,
        revision: {
          ...revision.article.revision,
          authorization: {
            ...revision.article.revision.identity,
            approvedAt: later,
            publishAt: later,
          },
        },
      };
      const canonicalPath = `/materias/${id}`;
      const assessment = await assessArticleProduction(
        {
          article,
          body: revision.body,
          binding: revision.binding,
          snapshot: { articles: [article], organizations: [], cases: [], events: [], terms: [] },
        },
        {
          now: later,
          publicUrl: {
            state: "resolved",
            assemblyId: revision.assemblyId,
            canonicalPath,
            disposition: "new-path",
          },
          seoEvidence: { assemblyId: revision.assemblyId, datePublished: later },
        },
      );
      assert.equal(assessment.state, "READY");
      assert.ok((await f.services.publication.publish(id, assessment, "test-actor", later)).ok);
      if (id === "changed")
        value(
          await f.run(() =>
            admin.save({ id, expectedVersion: 1, title: "Título alterado", summary: meta.summary }),
          ),
        );
      if (id === "withdrawn") await f.services.publication.withdraw(id, "test-actor", later);
      if (id === "body-changed")
        await f.services.drafts.save({
          contentId: id,
          expectedVersion: 1,
          metadata: meta,
          document: { version: 2, blocks: [] },
          now: later,
        });
    }
    const list = value(await f.run(() => admin.list(defaultFilters)));
    assert.deepEqual(Object.fromEntries(list.items.map((item) => [item.id, item.situation])), {
      "never-published": "draft",
      live: "published",
      changed: "changes",
      withdrawn: "withdrawn",
      "body-changed": "changes",
    });
    for (const situation of ["draft", "published", "changes", "withdrawn"]) {
      const filtered = value(await f.run(() => admin.list({ ...defaultFilters, situation })));
      assert.ok(filtered.items.length);
      assert.ok(filtered.items.every((item) => item.situation === situation));
    }
    // Equal saved content is published even after version/date increments.
    const live = value(await f.run(() => admin.open({ id: "live" })));
    const resaved = value(
      await f.run(() =>
        admin.save({
          id: live.id,
          expectedVersion: live.version,
          title: live.title,
          summary: live.summary,
        }),
      ),
    );
    assert.ok(resaved.saved);
    assert.equal(resaved.draft.situation, "published");
    const pointer = await f.services.publication.getPublished("changed");
    const beforeEvents = await f.services.publication.listEvents("changed");
    const beforeUrls = await f.services.urls.get("changed");
    const current = value(await f.run(() => admin.open({ id: "changed" })));
    const preview = value(
      await f.run(() => admin.preview({ id: "changed", version: current.version })),
    );
    assert.equal(preview.situation, "changes");
    assert.deepEqual(await f.services.publication.getPublished("changed"), pointer);
    assert.deepEqual(await f.services.publication.listEvents("changed"), beforeEvents);
    assert.deepEqual(await f.services.urls.get("changed"), beforeUrls);
    assert.equal(pointer?.revisionId, "revision-changed");
    assert.equal((await f.services.publication.listEvents("changed")).length, 1);
  } finally {
    await f.local.close();
  }
});

test("failed D1 reads are errors, never empty collections or raw diagnostics", async () => {
  const f = await fixture();
  try {
    await f.local.db.prepare("DROP TABLE article_drafts").run();
    const result = await f.run(() => admin.list(defaultFilters));
    assert.ok(!result.ok && result.error.code === "unavailable");
    assert.ok(!JSON.stringify(result).includes("article_drafts"));
  } finally {
    await f.local.close();
  }
});

test("public runtime remains independent of admin configuration", async () => {
  const response = runWithEditorialRuntimeEnv(
    {},
    () => new Response("Public SSR"),
    accessRequest(),
  );
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "Public SSR");
  const adminResponse = await runWithEditorialRuntimeEnv({}, () => admin.list(defaultFilters));
  assert.ok(!adminResponse.ok && adminResponse.error.code === "unavailable");
});

test("Nitro's runtime-owned request bindings compose auth and D1 without explicit env arguments", async () => {
  const f = await fixture();
  try {
    const request = Object.assign(accessRequest(await signAccess()), {
      runtime: { cloudflare: { env: { ...authEnv, EDITORIAL_DB: f.local.db } } },
    });
    assert.deepEqual(
      value(await runWithEditorialRuntimeEnv(undefined, () => admin.list(defaultFilters), request)),
      { items: [], total: 0, limit: 100 },
    );
    // Explicit invalid env never falls through to the request's runtime binding.
    const denied = await runWithEditorialRuntimeEnv({}, () => admin.list(defaultFilters), request);
    assert.ok(!denied.ok && denied.error.code === "unavailable");
  } finally {
    await f.local.close();
  }
});
