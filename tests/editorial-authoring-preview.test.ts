import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createAdminOperations } from "../src/server/editorial/admin/operations.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { parseContentFilters, defaultFilters, type AdminResult } from "../src/admin/contracts.ts";
import { ArticleContent } from "../src/rendering/article/ArticleContent.ts";
import { EditorialDocumentRenderer } from "../src/rendering/editorial-document/EditorialDocumentRenderer.ts";
import { previewAddress, previewMessage } from "../src/admin/preview.ts";
import { toEditorDocument, fromEditorDocument } from "../src/admin/body/document.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import {
  testAuth,
  signAccess,
  accessClaims,
  accessRequest,
  authEnv,
} from "./helpers/access-auth.ts";
import { authoringDocument, legacyDocument } from "./helpers/authoring-document.ts";

const admin = createAdminOperations(testAuth.requireEditorialContext);
const now = "2026-09-09T12:00:00Z";
const metadata = {
  title: "Artigo completo",
  summary: "Resumo editorial",
  organizationRefs: [{ organizationId: "org-existing", role: "mentioned" as const }],
  caseIds: ["case-existing"],
  eventIds: [],
  taxonomyRefs: [{ termId: "topic-existing", kind: "topic" as const }],
  mediaIds: ["managed-existing"],
  byline: { kind: "person" as const, name: "Assinatura editorial" },
};
function value<T>(result: AdminResult<T>): T {
  assert.ok(result.ok, JSON.stringify(result));
  return result.data;
}
async function fixture() {
  const local = await withEphemeralLocalD1();
  await local.db.batch([
    local.db
      .prepare("INSERT INTO organizations (content_id, created_at) VALUES (?, ?)")
      .bind("org-existing", now),
    local.db
      .prepare("INSERT INTO cases (content_id, created_at) VALUES (?, ?)")
      .bind("case-existing", now),
  ]);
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

test("authorized full-document load/save/reopen preserves hidden metadata and separates actor from byline", async () => {
  const f = await fixture();
  try {
    await f.services.drafts.create({
      contentId: "full",
      kind: "editorial",
      metadata,
      document: authoringDocument,
      now,
    });
    const opened = value(await f.run(() => admin.open({ id: "full" })));
    assert.deepEqual(opened.document, authoringDocument);
    assert.deepEqual(opened.byline, metadata.byline);
    const changed = structuredClone(opened.document);
    changed.blocks.unshift({
      type: "paragraph",
      content: [{ type: "text", text: "Novo parágrafo" }],
    });
    const result = value(
      await f.run(() =>
        admin.save({
          id: opened.id,
          expectedVersion: opened.version,
          title: "Novo título",
          summary: "Novo resumo",
          document: fromEditorDocument(toEditorDocument(changed), changed.version),
          byline: { kind: "institution", name: "Redação convidada" },
        }),
      ),
    );
    assert.ok(result.saved);
    const reopened = value(await f.run(() => admin.open({ id: "full" })));
    assert.deepEqual(reopened.document, changed);
    assert.deepEqual(reopened.byline, { kind: "institution", name: "Redação convidada" });
    const persisted = (await f.services.drafts.get("full"))!;
    for (const key of [
      "organizationRefs",
      "caseIds",
      "eventIds",
      "taxonomyRefs",
      "mediaIds",
    ] as const)
      assert.deepEqual(persisted.metadata[key], metadata[key]);
    assert.deepEqual(await f.services.publication.listEvents("full"), []);
    assert.equal(await f.services.publication.getPublished("full"), null);
    assert.doesNotMatch(
      JSON.stringify(persisted.metadata),
      /editor-a@example.test|cloudflare-access/,
    );
  } finally {
    await f.local.close();
  }
});

test("metadata-only edits preserve imported documents and all legacy evidence", async () => {
  const f = await fixture();
  try {
    await f.services.drafts.create({
      contentId: "legacy",
      kind: "release",
      metadata,
      document: legacyDocument,
      now,
    });
    const draft = value(await f.run(() => admin.open({ id: "legacy" })));
    const result = value(
      await f.run(() =>
        admin.save({
          id: draft.id,
          expectedVersion: draft.version,
          title: "Título corrigido",
          summary: draft.summary,
          document: fromEditorDocument(toEditorDocument(draft.document), draft.document.version),
        }),
      ),
    );
    assert.ok(result.saved);
    assert.deepEqual((await f.services.drafts.get("legacy"))?.document, legacyDocument);
    assert.deepEqual((await f.services.drafts.get("legacy"))?.metadata.byline, metadata.byline);
  } finally {
    await f.local.close();
  }
});

test("full-document optimistic conflict never overwrites a newer body or another metadata group", async () => {
  const f = await fixture();
  try {
    await f.services.drafts.create({
      contentId: "race",
      kind: "release",
      metadata,
      document: authoringDocument,
      now,
    });
    const save = {
      id: "race",
      expectedVersion: 1,
      title: "Primeiro editor",
      summary: "Resumo",
      document: authoringDocument,
    };
    assert.ok(value(await f.run(() => admin.save(save))).saved);
    const newer = await f.services.drafts.get("race");
    assert.deepEqual(
      value(
        await f.run(() =>
          admin.save({
            ...save,
            title: "Outro editor",
            document: { version: 2, blocks: [] },
            byline: { kind: "none" },
          }),
        ),
      ),
      { saved: false, conflict: true },
    );
    assert.deepEqual(await f.services.drafts.get("race"), newer);
  } finally {
    await f.local.close();
  }
});

test("authoring refuses forged media provenance, version conversion, unknown blocks, actor and kind inputs", async () => {
  const f = await fixture();
  try {
    await f.services.drafts.create({
      contentId: "safe",
      kind: "release",
      metadata,
      document: authoringDocument,
      now,
    });
    const input = {
      id: "safe",
      expectedVersion: 1,
      title: metadata.title,
      summary: metadata.summary,
    };
    const forged = structuredClone(authoringDocument);
    const image = forged.blocks.find((block) => block.type === "image")!;
    assert.ok("mediaId" in image.media);
    image.media.mediaId = "invented-media";
    for (const extra of [
      { actor: "browser" },
      { kind: "editorial" },
      { document: forged },
      { document: legacyDocument },
      { document: { version: 2, blocks: [{ type: "unknown" }] } },
      { byline: { kind: "person", name: "" } },
    ]) {
      const result = await f.run(() => admin.save({ ...input, ...extra }));
      assert.ok(!result.ok && result.error.code === "invalid");
    }
    assert.equal((await f.services.drafts.get("safe"))?.version, 1);
    assert.deepEqual((await f.services.drafts.get("safe"))?.document, authoringDocument);
  } finally {
    await f.local.close();
  }
});

test("existing image descriptions/captions are per-use edits and do not change another article", async () => {
  const f = await fixture();
  try {
    for (const id of ["a", "b"])
      await f.services.drafts.create({
        contentId: id,
        kind: "release",
        metadata,
        document: authoringDocument,
        now,
      });
    const document = structuredClone(authoringDocument);
    const image = document.blocks.find((block) => block.type === "image")!;
    image.media.alt = "Descrição neste artigo";
    image.media.caption = [{ type: "text", text: "Legenda deste uso" }];
    assert.ok(
      value(
        await f.run(() =>
          admin.save({
            id: "a",
            expectedVersion: 1,
            title: metadata.title,
            summary: metadata.summary,
            document,
          }),
        ),
      ).saved,
    );
    assert.deepEqual((await f.services.drafts.get("b"))?.document, authoringDocument);
  } finally {
    await f.local.close();
  }
});

test("preview authenticates and authorizes before any draft read; browser cannot supply actor or unsaved document", async () => {
  let reads = 0;
  const env = {
    ...authEnv,
    get EDITORIAL_DB() {
      reads++;
      throw new Error("No D1 access before auth");
    },
  };
  const input = { id: "private", version: 1 };
  const missing = await runWithEditorialRuntimeEnv(
    env,
    () => admin.preview(input),
    accessRequest(),
  );
  assert.ok(!missing.ok && missing.error.code === "authentication");
  const token = await signAccess(accessClaims({ email: "outsider@example.test" }));
  const denied = await runWithEditorialRuntimeEnv(
    env,
    () => admin.preview(input),
    accessRequest(token),
  );
  assert.ok(!denied.ok && denied.error.code === "authorization");
  assert.equal(reads, 0);
  const f = await fixture();
  try {
    for (const extra of [{ actor: "browser" }, { document: authoringDocument }]) {
      const result = await f.run(() => admin.preview({ ...input, ...extra }));
      assert.ok(!result.ok && result.error.code === "invalid");
    }
  } finally {
    await f.local.close();
  }
});

test("preview uses the real renderer and a saved version, never unsaved text or publication/revision writes", async () => {
  const f = await fixture();
  try {
    await f.services.drafts.create({
      contentId: "preview",
      kind: "editorial",
      metadata,
      document: authoringDocument,
      now,
    });
    const before = await f.services.drafts.get("preview");
    const saved = value(await f.run(() => admin.preview({ id: "preview", version: 1 })));
    const browserOnly = structuredClone(saved.document);
    browserOnly.blocks.unshift({
      type: "paragraph",
      content: [{ type: "text", text: "Texto não salvo" }],
    });
    const props = {
      document: saved.document,
      mediaResolver: () => null,
      renderUnavailableMedia: () => "Imagem indisponível",
    };
    const body = renderToStaticMarkup(createElement(EditorialDocumentRenderer, props));
    const article = renderToStaticMarkup(
      createElement(ArticleContent, {
        ...props,
        title: saved.title,
        summary: saved.summary,
        byline: saved.byline,
      }),
    );
    assert.ok(article.includes(body));
    for (const markup of [
      '<h2 class="mm-first-heading">Subtítulo</h2>',
      "<strong>",
      "<em>",
      "<blockquote>",
      '<ol start="4">',
      "youtube-nocookie.com",
      "Legenda contextual",
      "Assinatura editorial",
    ])
      assert.ok(article.includes(markup));
    assert.doesNotMatch(article, /Texto não salvo|managed-existing|cloudflare-access/);
    assert.deepEqual(await f.services.drafts.get("preview"), before);
    assert.deepEqual(await f.services.revisions.list("preview"), []);
    assert.deepEqual(await f.services.publication.listEvents("preview"), []);
    assert.equal(await f.services.publication.getPublished("preview"), null);
    assert.equal(previewAddress("preview", 1), "/admin/previa/preview?version=1");
    assert.ok(
      value(
        await f.run(() =>
          admin.save({
            id: "preview",
            expectedVersion: 1,
            title: "Título novo",
            summary: metadata.summary,
            document: browserOnly,
          }),
        ),
      ).saved,
    );
    const stale = await f.run(() => admin.preview({ id: "preview", version: 1 }));
    assert.ok(!stale.ok && stale.error.code === "preview-expired");
    // Already loaded tabs keep their saved snapshot; a reload cannot switch versions.
    assert.equal(saved.title, metadata.title);
    assert.deepEqual(saved.document, authoringDocument);
    assert.equal(
      value(await f.run(() => admin.preview({ id: "preview", version: 2 }))).title,
      "Título novo",
    );
  } finally {
    await f.local.close();
  }
});

test("incomplete drafts preview safely and situation language never implies saving publishes", async () => {
  const f = await fixture();
  try {
    const created = value(
      await f.run(() => admin.create({ title: "Provisório", kind: "release" })),
    );
    const preview = value(
      await f.run(() => admin.preview({ id: created.id, version: created.version })),
    );
    assert.deepEqual(preview.document, { version: 2, blocks: [] });
    assert.equal(preview.byline, null);
    // Returning from a preview must not submit its version as a list filter.
    const filters = parseContentFilters({ ...defaultFilters, version: 1 });
    assert.deepEqual(filters, defaultFilters);
    assert.equal(value(await f.run(() => admin.list(filters))).items.length, 1);
    assert.match(previewMessage(preview.situation), /ainda não foi publicado/);
    assert.match(previewMessage("changes"), /versão anterior/);
    assert.match(previewMessage("withdrawn"), /retirado do ar/);
    assert.match(previewMessage("published"), /corresponde à versão publicada/);
  } finally {
    await f.local.close();
  }
});
