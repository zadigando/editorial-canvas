import assert from "node:assert/strict";
import { test } from "node:test";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";
import { listAdminArticles } from "../src/server/editorial/persistence/admin-list.ts";
import {
  readPublicArticle,
  listPublicArticles,
} from "../src/server/editorial/persistence/public-read.ts";
import { publicArticleResponse } from "../src/server/editorial/public.ts";
import { publicationHistory } from "../src/server/editorial/admin/history.ts";
import { deduplicateReview } from "../src/presentation/article-review/deduplicate.ts";
import type { ReleasesReviewViewModel } from "../src/presentation/article-review/registry.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";

const body: EditorialDocument = {
  version: 2,
  blocks: [
    { type: "paragraph", content: [{ type: "text", text: "Conteúdo exclusivo de QA local." }] },
  ],
};
const now = "2026-09-09T12:00:00.000Z";
const metadata = (title: string) => ({
  title,
  summary: "Resumo de QA",
  organizationRefs: [],
  caseIds: [],
  eventIds: [],
  taxonomyRefs: [],
});
function counted(db: D1Database) {
  const statements: string[] = [];
  return {
    statements,
    db: {
      prepare(sql: string) {
        statements.push(sql);
        return db.prepare(sql);
      },
      batch: db.batch.bind(db),
      exec: db.exec.bind(db),
    } satisfies D1Database,
  };
}

test("bounded public/admin projections use constant statement counts across 105 local Articles", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    for (let i = 0; i < 105; i++) {
      const id = `qa-volume-${String(i).padStart(3, "0")}`;
      await services.drafts.create({
        contentId: id,
        kind: "release",
        metadata: metadata(id),
        document: body,
        now,
      });
      if (i < 55) assert.ok((await services.lifecycle.publish(id, 1, "qa-only", now)).ok);
    }
    assert.ok((await services.lifecycle.withdraw("qa-volume-054", 1, "qa-only", now)).ok);
    const publicDb = counted(local.db);
    const publicItems = await listPublicArticles(publicDb.db, "release");
    assert.equal(publicItems.length, 50);
    assert.equal(publicItems[0]!.title, "qa-volume-053");
    assert.ok(
      publicItems.every(
        (item) => item.title !== "qa-volume-054" && Number(item.title.slice(-3)) < 55,
      ),
    );
    assert.equal(publicDb.statements.length, 2);
    assert.ok(
      publicDb.statements.every(
        (sql) => !sql.includes("document_json") && !sql.includes("article_drafts"),
      ),
    );
    const adminDb = counted(local.db);
    const admin = await listAdminArticles(adminDb.db);
    assert.equal(admin.items.length, 100);
    assert.equal(admin.total, 105);
    assert.equal(admin.limit, 100);
    assert.equal(adminDb.statements.length, 1);
    assert.equal(admin.items.find((item) => item.id === "qa-volume-054")?.situation, "withdrawn");
    assert.equal(admin.items.find((item) => item.id === "qa-volume-055")?.situation, "draft");
    const draft = (await services.drafts.get("qa-volume-000"))!;
    await services.drafts.save({
      contentId: draft.contentId,
      expectedVersion: 1,
      metadata: { ...draft.metadata, summary: "Alteração privada" },
      document: body,
      now,
    });
    const changed = await listAdminArticles(local.db);
    assert.equal(changed.items.find((item) => item.id === draft.contentId)?.situation, "changes");
    assert.equal(
      (await readPublicArticle(local.db, `/releases/${draft.contentId}`))?.summary,
      "Resumo de QA",
    );
    console.log(
      "QA volume: 105 Articles; public 50 rows / 2 statements; admin 100 rows / 1 statement",
    );
  } finally {
    await local.close();
  }
});

test("history uses durable event IDs for tied/skewed clocks and publish/update/withdraw/republish/update", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    await services.drafts.create({
      contentId: "history",
      kind: "release",
      metadata: metadata("history"),
      document: body,
      now,
    });
    await services.lifecycle.publish("history", 1, "qa-only", now);
    const first = (await services.publication.getPublished("history"))!;
    await services.drafts.save({
      contentId: "history",
      expectedVersion: 1,
      metadata: metadata("history changed"),
      document: body,
      now,
    });
    await services.lifecycle.publish("history", 2, "qa-only", now); // identical timestamps
    const second = (await services.publication.getPublished("history"))!;
    await services.lifecycle.withdraw("history", 2, "qa-only", "2026-09-08T12:00:00.000Z");
    await services.lifecycle.publish("history", 2, "qa-only", "2026-09-07T12:00:00.000Z");
    await services.drafts.save({
      contentId: "history",
      expectedVersion: 2,
      metadata: metadata("history newest"),
      document: body,
      now,
    });
    await services.lifecycle.publish("history", 3, "qa-only", "2026-09-06T12:00:00.000Z");
    // Existing unpublished revisions must never shift publication version labels.
    await services.revisions.create({
      contentId: "history",
      revisionId: "000-never-published",
      kind: "release",
      metadata: metadata("private"),
      document: body,
      now: "2020-01-01T00:00:00.000Z",
    });
    const events = await services.publication.listEvents("history");
    assert.ok(events.every((event, i) => i === 0 || event.sequence > events[i - 1]!.sequence));
    const head = (await services.publication.getPublished("history"))!;
    const history = publicationHistory([...events].reverse(), head);
    assert.deepEqual(
      history.map((e) => [e.action, e.version, e.current]),
      [
        ["published", 1, false],
        ["updated", 2, false],
        ["withdrawn", 2, false],
        ["republished", 3, false],
        ["updated", 4, true],
      ],
    );
    assert.notEqual(head.revisionId, (await services.revisions.list("history")).at(-1)?.revisionId);
    assert.equal(publicationHistory(events, first)[0]!.current, true);
    assert.equal(publicationHistory(events, second)[1]!.version, 2);
  } finally {
    await local.close();
  }
});

for (const failure of [
  "ambiguous",
  "missing-primary",
  "missing-event",
  "wrong-event",
  "wrong-head",
  "wrong-assembly",
] as const) {
  test(`public detail/list reject ${failure} without exposing private data`, async () => {
    const local = await withEphemeralLocalD1();
    try {
      const services = createEditorialServices(local.db);
      for (const id of ["corrupt", "other"])
        await services.drafts.create({
          contentId: id,
          kind: "release",
          metadata: metadata(id),
          document: body,
          now,
        });
      await services.lifecycle.publish("corrupt", 1, "qa-only", now);
      if (failure === "ambiguous") await services.urls.reserve("other", "/releases/corrupt/", now);
      if (failure === "missing-primary")
        await local.db
          .prepare("UPDATE canonical_urls SET is_primary = 0 WHERE content_id = ?")
          .bind("corrupt")
          .run();
      if (failure === "missing-event")
        await local.db
          .prepare("DELETE FROM publication_events WHERE content_id = ?")
          .bind("corrupt")
          .run();
      if (failure === "wrong-event")
        await local.db
          .prepare("UPDATE publication_events SET revision_id = ? WHERE content_id = ?")
          .bind("not-the-head", "corrupt")
          .run();
      if (failure === "wrong-head") {
        await services.lifecycle.publish("other", 1, "qa-only", now);
        const other = (await services.publication.getPublished("other"))!;
        await local.db
          .prepare(
            "UPDATE article_publication_head SET revision_id = ?, assembly_id = ? WHERE content_id = ?",
          )
          .bind(other.revisionId, other.assemblyId, "corrupt")
          .run();
      }
      if (failure === "wrong-assembly")
        await local.db
          .prepare("UPDATE article_publication_head SET assembly_id = ? WHERE content_id = ?")
          .bind("corrupted", "corrupt")
          .run();
      await assert.rejects(() => readPublicArticle(local.db, "/releases/corrupt"));
      await assert.rejects(() => listPublicArticles(local.db, "release"));
      const response = await runWithEditorialRuntimeEnv({ EDITORIAL_DB: local.db }, () =>
        publicArticleResponse(
          new Request("https://qa.test/api/public-articles?path=/releases/corrupt"),
        ),
      );
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: "unavailable" });
    } finally {
      await local.close();
    }
  });
}

test("unpublished/withdrawn/missing remain ordinary missing and configured failures are not empty", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    await services.drafts.create({
      contentId: "private",
      kind: "release",
      metadata: metadata("private"),
      document: body,
      now,
    });
    await services.urls.reserve("private", "/releases/private", now);
    assert.equal(await readPublicArticle(local.db, "/releases/private"), null);
    assert.equal(await readPublicArticle(local.db, "/releases/missing"), null);
    await services.lifecycle.publish("private", 1, "qa-only", now);
    assert.equal(await readPublicArticle(local.db, "/blog/private"), null);
    await services.lifecycle.withdraw("private", 1, "qa-only", now);
    assert.equal(await readPublicArticle(local.db, "/releases/private"), null);
    assert.deepEqual(await listPublicArticles(local.db, "release"), []);
    const noDb = await runWithEditorialRuntimeEnv({}, () =>
      publicArticleResponse(new Request("https://qa.test/api/public-articles?kind=release")),
    );
    assert.deepEqual(await noDb.json(), []);
    const failing: D1Database = {
      prepare() {
        throw new Error("SQL PRIVATE FAILURE");
      },
      batch: local.db.batch.bind(local.db),
      exec: local.db.exec.bind(local.db),
    };
    await assert.rejects(() => listAdminArticles(failing));
    const badDb = await runWithEditorialRuntimeEnv({ EDITORIAL_DB: failing }, () =>
      publicArticleResponse(new Request("https://qa.test/api/public-articles?kind=release")),
    );
    assert.equal(badDb.status, 503);
    assert.deepEqual(await badDb.json(), { error: "unavailable" });
  } finally {
    await local.close();
  }
});

test("DEV review dedup gives published canonical URLs precedence and retains other entries", () => {
  const review = {
    lead: { href: "/releases/live/", title: "Review lead" },
    secondary: [{ href: "/releases/retained", title: "Retained" }],
  } as ReleasesReviewViewModel;
  assert.deepEqual(deduplicateReview(review, [{ path: "/releases/live" }]), {
    lead: review.secondary[0],
    secondary: [],
  });
  assert.equal(
    deduplicateReview(review, [{ path: "/releases/live" }, { path: "/releases/retained" }]),
    null,
  );
  assert.deepEqual(deduplicateReview(review, []), review);
});
