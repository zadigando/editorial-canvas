import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { AdminResult } from "../src/admin/contracts.ts";
import { createAdminOperations } from "../src/server/editorial/admin/operations.ts";
import { publishSavedDraft } from "../src/server/editorial/persistence/lifecycle.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { publicArticle } from "../src/server/editorial/public.ts";
import { auditContentSnapshot } from "../src/content/validation/snapshot.ts";
import { accessRequest, authEnv, signAccess, testAuth } from "./helpers/access-auth.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";

const admin = createAdminOperations(testAuth.requireEditorialContext);
const now = "2026-09-11T12:00:00Z";
const document = {
  version: 2 as const,
  blocks: [
    {
      type: "paragraph" as const,
      content: [{ type: "text" as const, text: "Narrativa editorial persistente." }],
    },
  ],
};

function value<T>(result: AdminResult<T>) {
  assert.ok(result.ok, JSON.stringify(result));
  return result.data;
}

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
    publicRun: <T>(operation: () => T) =>
      runWithEditorialRuntimeEnv(
        { EDITORIAL_DB: local.db },
        operation,
        new Request("https://site.example/"),
      ),
  };
}

async function publishedOrganization(
  f: Awaited<ReturnType<typeof fixture>>,
  id: string,
  name: string,
) {
  const draft = await f.services.organizations.drafts.create({
    contentId: id,
    metadata: { name, slug: id, mmRelationship: { status: "unclassified" } },
    now,
  });
  assert.deepEqual(
    await f.services.organizations.publication.publish(id, draft.version, "trusted", now),
    { ok: true, changed: true },
  );
  return draft;
}

async function publishedCase(
  f: Awaited<ReturnType<typeof fixture>>,
  id: string,
  title: string,
  organizationId: string,
) {
  const draft = await f.services.cases.drafts.create({
    contentId: id,
    metadata: {
      title,
      summary: `Resumo de ${title}`,
      slug: id,
      year: "2026",
      organizationRefs: [{ organizationId, role: "operation-client" }],
      eventIds: [],
    },
    document,
    now,
  });
  assert.deepEqual(await f.services.cases.publication.publish(id, draft.version, "trusted", now), {
    ok: true,
    changed: true,
  });
  return draft;
}

async function article(f: Awaited<ReturnType<typeof fixture>>, id: string, caseIds: string[] = []) {
  return f.services.drafts.create({
    contentId: id,
    kind: "release",
    metadata: {
      title: id,
      summary: "Resumo suficiente para publicação.",
      organizationRefs: [],
      caseIds,
      eventIds: [],
      taxonomyRefs: [],
    },
    document,
    now,
  });
}

test("Article Admin round-trips ordered published Case relationships and rejects hostile targets", async () => {
  const f = await fixture();
  try {
    await publishedOrganization(f, "org-article-case", "Organização relacionada");
    await publishedCase(f, "case-publicado", "Case publicado", "org-article-case");
    const draft = await article(f, "article-case-admin");
    const opened = value(await f.run(() => admin.open({ id: draft.contentId })));
    assert.deepEqual(opened.caseIds, []);
    assert.deepEqual(
      opened.caseOptions.map((item) => [item.id, item.available]),
      [["case-publicado", true]],
    );
    const saved = value(
      await f.run(() =>
        admin.save({
          id: draft.contentId,
          expectedVersion: draft.version,
          title: draft.metadata.title,
          summary: draft.metadata.summary,
          caseIds: ["case-publicado"],
        }),
      ),
    );
    assert.ok(saved.saved);
    if (!saved.saved) return;
    assert.equal(saved.draft.version, 2);
    assert.deepEqual(saved.draft.caseIds, ["case-publicado"]);
    assert.deepEqual(value(await f.run(() => admin.open({ id: draft.contentId }))).caseIds, [
      "case-publicado",
    ]);

    for (const caseIds of [["case-publicado", "case-publicado"], ["case-fabricado"]]) {
      const rejected = await f.run(() =>
        admin.save({
          id: draft.contentId,
          expectedVersion: 2,
          title: draft.metadata.title,
          summary: draft.metadata.summary,
          caseIds,
        }),
      );
      assert.ok(!rejected.ok && rejected.error.code === "invalid");
      assert.equal((await f.services.drafts.get(draft.contentId))?.version, 2);
    }

    const draftOnlyCase = await f.services.cases.drafts.create({
      contentId: "case-draft-only-option",
      metadata: {
        title: "Case ainda em rascunho",
        slug: "case-draft-only-option",
        organizationRefs: [{ organizationId: "org-article-case", role: "operation-client" }],
        eventIds: [],
      },
      document,
      now,
    });
    const withdrawnCase = await publishedCase(
      f,
      "case-withdrawn-option",
      "Case retirado",
      "org-article-case",
    );
    assert.ok(
      (
        await f.services.cases.publication.withdraw(
          withdrawnCase.contentId,
          withdrawnCase.version,
          "trusted",
          now,
        )
      ).ok,
    );
    const relationshipDraft = await article(f, "article-rejected-options");
    for (const unavailableId of [draftOnlyCase.contentId, withdrawnCase.contentId]) {
      const rejected = await f.run(() =>
        admin.save({
          id: relationshipDraft.contentId,
          expectedVersion: relationshipDraft.version,
          title: relationshipDraft.metadata.title,
          summary: relationshipDraft.metadata.summary,
          caseIds: [unavailableId],
        }),
      );
      assert.ok(!rejected.ok && rejected.error.code === "invalid");
      assert.equal((await f.services.drafts.get(relationshipDraft.contentId))?.version, 1);
    }

    const stale = value(
      await f.run(() =>
        admin.save({
          id: draft.contentId,
          expectedVersion: 1,
          title: draft.metadata.title,
          summary: draft.metadata.summary,
          caseIds: [],
        }),
      ),
    );
    assert.deepEqual(stale, { saved: false, conflict: true });
  } finally {
    await f.local.close();
  }
});

test("Article publication assembles real Case and Organization revisions and freezes ordered caseIds", async () => {
  const f = await fixture();
  try {
    await publishedOrganization(f, "org-snapshot", "Organização do snapshot");
    await publishedCase(f, "case-a", "Case A", "org-snapshot");
    await publishedCase(f, "case-b", "Case B", "org-snapshot");
    const draft = await article(f, "article-snapshot", ["case-b", "case-a"]);
    assert.deepEqual(
      await f.services.lifecycle.publish(draft.contentId, draft.version, "trusted", now),
      { ok: true, changed: true },
    );
    const firstHead = await f.services.publication.getPublished(draft.contentId);
    assert.ok(firstHead);
    const firstRevision = await f.services.revisions.get(firstHead.revisionId);
    assert.deepEqual(firstRevision?.article.caseIds, ["case-b", "case-a"]);
    assert.deepEqual(
      (await f.publicRun(() => publicArticle("/releases/article-snapshot")))?.relatedCases.map(
        (item) => item.id,
      ),
      ["case-b", "case-a"],
    );
    assert.deepEqual(
      await f.services.lifecycle.publish(draft.contentId, draft.version, "trusted", now),
      { ok: true, changed: false },
    );
    assert.equal(
      (await f.services.publication.getPublished(draft.contentId))?.revisionId,
      firstHead.revisionId,
    );

    const changed = await f.services.drafts.save({
      contentId: draft.contentId,
      expectedVersion: draft.version,
      metadata: { ...draft.metadata, caseIds: ["case-a"] },
      document: draft.document,
      now: "2026-09-11T13:00:00Z",
    });
    assert.ok(changed.ok);
    if (!changed.ok) return;
    assert.equal(
      value(await f.run(() => admin.open({ id: draft.contentId }))).situation,
      "changes",
    );
    assert.deepEqual(
      (await f.publicRun(() => publicArticle("/releases/article-snapshot")))?.relatedCases.map(
        (item) => item.id,
      ),
      ["case-b", "case-a"],
    );
    assert.deepEqual(
      await f.services.lifecycle.publish(draft.contentId, changed.draft.version, "trusted", now),
      { ok: true, changed: true },
    );
    const secondHead = await f.services.publication.getPublished(draft.contentId);
    assert.ok(secondHead);
    assert.notEqual(secondHead.revisionId, firstHead.revisionId);
    assert.deepEqual((await f.services.revisions.get(firstHead.revisionId))?.article.caseIds, [
      "case-b",
      "case-a",
    ]);
    assert.deepEqual((await f.services.revisions.get(secondHead.revisionId))?.article.caseIds, [
      "case-a",
    ]);
    assert.deepEqual(
      await f.services.lifecycle.withdraw(draft.contentId, changed.draft.version, "trusted", now),
      { ok: true, changed: true },
    );
    assert.equal(await f.services.publication.getPublished(draft.contentId), null);
    assert.deepEqual(
      await f.services.lifecycle.publish(draft.contentId, changed.draft.version, "trusted", now),
      { ok: true, changed: true },
    );
    const republishedHead = await f.services.publication.getPublished(draft.contentId);
    assert.ok(republishedHead);
    assert.deepEqual(
      (await f.services.revisions.get(republishedHead.revisionId))?.article.caseIds,
      ["case-a"],
    );
    assert.deepEqual(
      (await f.services.publication.listEvents(draft.contentId)).map((event) => event.operation),
      ["publish", "publish", "withdraw", "publish"],
    );
  } finally {
    await f.local.close();
  }
});

test("missing Cases are rejected on write; draft-only, withdrawn and inconsistent Cases block publication without partial state", async () => {
  const scenarios = ["missing", "draft", "withdrawn", "inconsistent"] as const;
  for (const scenario of scenarios) {
    const f = await fixture();
    try {
      await publishedOrganization(f, `org-${scenario}`, `Organização ${scenario}`);
      const caseId = `case-${scenario}`;
      if (scenario === "missing") {
        const contentId = `article-${scenario}`;
        await assert.rejects(
          () => article(f, contentId, [caseId]),
          /Article relationship root does not exist/,
        );
        assert.equal(await f.services.drafts.get(contentId), null);
        const root = await f.local.db
          .prepare("SELECT content_id FROM articles WHERE content_id = ?")
          .bind(contentId)
          .first();
        assert.equal(root, null);
        assert.deepEqual(await f.services.revisions.list(contentId), []);
        assert.equal(await f.services.publication.getPublished(contentId), null);
        assert.deepEqual(await f.services.publication.listEvents(contentId), []);
        continue;
      } else {
        const caseDraft = await f.services.cases.drafts.create({
          contentId: caseId,
          metadata: {
            title: caseId,
            slug: caseId,
            organizationRefs: [{ organizationId: `org-${scenario}`, role: "operation-client" }],
            eventIds: [],
          },
          document,
          now,
        });
        if (scenario !== "draft") {
          assert.ok(
            (await f.services.cases.publication.publish(caseId, caseDraft.version, "trusted", now))
              .ok,
          );
          if (scenario === "withdrawn")
            assert.ok(
              (
                await f.services.cases.publication.withdraw(
                  caseId,
                  caseDraft.version,
                  "trusted",
                  now,
                )
              ).ok,
            );
          if (scenario === "inconsistent")
            await f.local.db
              .prepare("DELETE FROM case_publication_events WHERE content_id = ?")
              .bind(caseId)
              .run();
        }
      }
      const draft = await article(f, `article-${scenario}`, [caseId]);
      if (scenario === "inconsistent")
        await assert.rejects(() =>
          publishSavedDraft(f.local.db, draft.contentId, draft.version, "trusted", now),
        );
      else {
        const result = await f.services.lifecycle.publish(
          draft.contentId,
          draft.version,
          "trusted",
          now,
        );
        assert.ok(!result.ok && result.reason === "blocked", scenario);
      }
      assert.deepEqual(await f.services.revisions.list(draft.contentId), []);
      assert.equal(await f.services.publication.getPublished(draft.contentId), null);
      assert.deepEqual(await f.services.publication.listEvents(draft.contentId), []);
    } finally {
      await f.local.close();
    }
  }
});

test("Case withdrawal racing the final Article batch cannot publish a stale relationship", async () => {
  const f = await fixture();
  try {
    await publishedOrganization(f, "org-race", "Organização da corrida");
    const related = await publishedCase(f, "case-race", "Case concorrente", "org-race");
    const draft = await article(f, "article-case-race", [related.contentId]);
    let intercepted = false;
    const racingDb: D1Database = {
      ...f.local.db,
      prepare: (sql) => f.local.db.prepare(sql),
      exec: (sql) => f.local.db.exec(sql),
      batch: async (statements) => {
        if (!intercepted) {
          intercepted = true;
          const withdrawn = await f.services.cases.publication.withdraw(
            related.contentId,
            related.version,
            "trusted",
            now,
          );
          assert.ok(withdrawn.ok);
        }
        return f.local.db.batch(statements);
      },
    };
    const result = await publishSavedDraft(
      racingDb,
      draft.contentId,
      draft.version,
      "trusted",
      now,
    );
    assert.ok(!result.ok && result.reason === "conflict");
    assert.deepEqual(await f.services.revisions.list(draft.contentId), []);
    assert.equal(await f.services.publication.getPublished(draft.contentId), null);
    assert.deepEqual(await f.services.publication.listEvents(draft.contentId), []);
  } finally {
    await f.local.close();
  }
});

test("Case draft edits stay private; withdrawal hides the card and republish restores it without mutating Article", async () => {
  const f = await fixture();
  try {
    await publishedOrganization(f, "org-availability", "Organização disponível");
    const caseDraft = await publishedCase(
      f,
      "case-availability",
      "Case originalmente publicado",
      "org-availability",
    );
    const draft = await article(f, "article-availability", [caseDraft.contentId]);
    assert.ok((await f.services.lifecycle.publish(draft.contentId, 1, "trusted", now)).ok);
    const articleHead = await f.services.publication.getPublished(draft.contentId);
    assert.ok(articleHead);
    const articleRevision = await f.services.revisions.get(articleHead.revisionId);

    const privateEdit = await f.services.cases.drafts.save({
      contentId: caseDraft.contentId,
      expectedVersion: caseDraft.version,
      metadata: { ...caseDraft.metadata, title: "Título ainda privado" },
      document: caseDraft.document,
      confirmations: [],
      now: "2026-09-11T14:00:00Z",
    });
    assert.ok(privateEdit.ok);
    if (!privateEdit.ok) return;
    assert.equal(
      (await f.publicRun(() => publicArticle("/releases/article-availability")))?.relatedCases[0]
        ?.title,
      "Case originalmente publicado",
    );
    assert.ok(
      (
        await f.services.cases.publication.withdraw(
          caseDraft.contentId,
          privateEdit.draft.version,
          "trusted",
          now,
        )
      ).ok,
    );
    const publicWhileWithdrawn = await f.publicRun(() =>
      publicArticle("/releases/article-availability"),
    );
    assert.ok(publicWhileWithdrawn);
    assert.deepEqual(publicWhileWithdrawn.relatedCases, []);
    const preview = value(
      await f.run(() => admin.preview({ id: draft.contentId, version: draft.version })),
    );
    assert.deepEqual(preview.caseIds, [caseDraft.contentId]);
    assert.equal(
      preview.caseOptions.find((item) => item.id === caseDraft.contentId)?.available,
      false,
    );
    assert.deepEqual(await f.services.revisions.get(articleHead.revisionId), articleRevision);
    assert.equal((await f.services.publication.listEvents(draft.contentId)).length, 1);

    const pendingArticle = value(
      await f.run(() =>
        admin.save({
          id: draft.contentId,
          expectedVersion: draft.version,
          title: "Artigo com alteração pendente",
          summary: draft.metadata.summary,
          caseIds: [caseDraft.contentId],
        }),
      ),
    );
    assert.ok(pendingArticle.saved);
    if (!pendingArticle.saved) return;
    const blocked = await f.services.lifecycle.publish(
      draft.contentId,
      pendingArticle.draft.version,
      "trusted",
      now,
    );
    assert.ok(!blocked.ok && blocked.reason === "blocked");
    assert.equal((await f.services.publication.listEvents(draft.contentId)).length, 1);
    assert.equal(
      (await f.services.publication.getPublished(draft.contentId))?.revisionId,
      articleHead.revisionId,
    );

    assert.ok(
      (
        await f.services.cases.publication.publish(
          caseDraft.contentId,
          privateEdit.draft.version,
          "trusted",
          now,
        )
      ).ok,
    );
    assert.equal(
      (await f.publicRun(() => publicArticle("/releases/article-availability")))?.relatedCases[0]
        ?.title,
      "Título ainda privado",
    );
    assert.ok(
      (
        await f.services.lifecycle.publish(
          draft.contentId,
          pendingArticle.draft.version,
          "trusted",
          now,
        )
      ).ok,
    );
    assert.equal(
      (await f.publicRun(() => publicArticle("/releases/article-availability")))?.title,
      "Artigo com alteração pendente",
    );
    assert.deepEqual(await f.services.revisions.get(articleHead.revisionId), articleRevision);
  } finally {
    await f.local.close();
  }
});

test("relationship snapshot diagnostics stay active and related Case UI omits empty sections", async () => {
  const f = await fixture();
  try {
    await publishedOrganization(f, "org-audit", "Organização auditada");
    await publishedCase(f, "case-audit", "Case auditado", "org-audit");
    const snapshot = await f.services.cases.articleRelations.getOptions(["case-audit"]);
    assert.equal(snapshot[0]?.available, true);
    const invalid = auditContentSnapshot({
      articles: [
        {
          type: "article",
          kind: "release",
          title: "Artigo inválido",
          organizationRefs: [],
          caseIds: ["case-audit", "case-audit"],
          eventIds: [],
          taxonomyRefs: [],
          revision: {
            identity: { contentId: "article-audit", revisionId: "revision-audit" },
            provenance: { system: "native" },
            availability: "active",
          },
        },
      ],
      organizations: [],
      cases: [],
      events: [],
      terms: [],
    });
    assert.equal(invalid.valid, false);
    if (!invalid.valid)
      assert.deepEqual(
        new Set(invalid.diagnostics.map((item) => item.code)),
        new Set(["missing-case", "duplicate-reference"]),
      );
    const component = readFileSync(
      new URL("../src/public-editorial/RelatedCases.tsx", import.meta.url),
      "utf8",
    );
    assert.match(component, /if \(!visible\.length\) return null/);
  } finally {
    await f.local.close();
  }
});

test("authentication rejects relationship mutation before D1 relationship lookup", async () => {
  let reads = 0;
  const env = {
    ...authEnv,
    get EDITORIAL_DB() {
      reads += 1;
      throw new Error("must not resolve persistence");
    },
  };
  const result = await runWithEditorialRuntimeEnv(
    env,
    () =>
      admin.save({
        id: "article-auth",
        expectedVersion: 1,
        title: "Artigo",
        summary: "Resumo",
        caseIds: ["case-publicado"],
      }),
    accessRequest(),
  );
  assert.ok(!result.ok && result.error.code === "authentication");
  assert.equal(reads, 0);
});
