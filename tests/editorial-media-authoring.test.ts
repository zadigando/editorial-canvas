import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createAdminOperations } from "../src/server/editorial/admin/operations.ts";
import { createUploadMediaHandler } from "../src/server/editorial/admin/media-upload.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { publicArticle } from "../src/server/editorial/public.ts";
import { createNativeMediaResolver } from "../src/rendering/editorial-document/resolve-native-media.ts";
import { ArticleContent } from "../src/rendering/article/ArticleContent.ts";
import { articleMediaReviewTargets } from "../src/content/article-readiness.ts";
import { buildRevisionContent } from "../src/server/editorial/persistence/article-revisions.ts";
import { assembleNativeMediaReviewEvidence } from "../src/server/editorial/media-review.ts";
import { listMediaReviewConfirmations } from "../src/server/editorial/persistence/media-review-confirmations.ts";
import { getMediaAssets } from "../src/server/editorial/persistence/media-assets.ts";
import { reconcileMediaReview } from "../src/admin/media.ts";
import { publicArticleHead } from "../src/public-editorial/seo.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import type { AdminResult } from "../src/admin/contracts.ts";
import { withLocalMedia } from "./helpers/local-media.ts";
import { minimalPng } from "./helpers/image-fixtures.ts";
import { accessRequest, authEnv, signAccess, testAuth } from "./helpers/access-auth.ts";
import { legacyDocument } from "./helpers/authoring-document.ts";
import { saveArticleDraftWithMediaReview } from "../src/server/editorial/persistence/article-drafts.ts";
import { bodySchema, fromEditorDocument } from "../src/admin/body/document.ts";
import { editorialDocumentSchema } from "../src/content/validation/document.ts";

const admin = createAdminOperations(testAuth.requireEditorialContext);
const upload = createUploadMediaHandler(testAuth.requireEditorialActor);
const now = "2026-09-10T14:00:00Z";
type NativeDocument = Extract<EditorialDocument, { version: 2 }>;

function requestBody(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function value<T>(result: AdminResult<T>): T {
  assert.ok(result.ok, JSON.stringify(result));
  return result.data;
}

async function fixture() {
  const local = await withLocalMedia();
  const token = await signAccess();
  const request = accessRequest(token);
  const env = { ...authEnv, EDITORIAL_DB: local.db, EDITORIAL_MEDIA: local.bucket };
  const run = <T>(fn: () => T) => runWithEditorialRuntimeEnv(env, fn, request);
  const response = await run(() =>
    upload(
      new Request("https://mm.example.test/api/admin-media-upload", {
        method: "POST",
        headers: { "content-type": "image/png" },
        body: requestBody(minimalPng(640, 360)),
      }),
    ),
  );
  assert.equal(response.status, 201);
  const asset = (await response.json()) as { mediaId: string; width: number; height: number };
  return { local, env, request, run, services: createEditorialServices(local.db), asset };
}

function documentFor(mediaId: string, alt = "Equipe da MM em uma gravação"): NativeDocument {
  return {
    version: 2,
    blocks: [
      { type: "paragraph", content: [{ type: "text", text: "Texto editorial." }] },
      {
        type: "image",
        media: {
          role: "body",
          source: "native",
          mediaId,
          alt,
          caption: [{ type: "text", text: "Bastidores da produção." }],
          sourceDimensions: { width: 640, height: 360 },
        },
      },
    ],
  };
}

test("real 0003 migration is applied and stores server-authored review confirmations", async () => {
  const f = await fixture();
  try {
    assert.ok(f.local);
    const migrations = await f.local.db
      .prepare("SELECT filename FROM _migrations ORDER BY filename")
      .all<{ filename: string }>();
    assert.ok(
      migrations.results.some((row) => row.filename === "0003_media_review_confirmations.sql"),
    );
    const created = value(
      await f.run(() => admin.create({ kind: "release", title: "Mídia real" })),
    );
    const document = documentFor(f.asset.mediaId);
    const cover = {
      mediaId: f.asset.mediaId,
      alt: "Equipe da MM durante uma gravação",
      sourceDimensions: { width: 640, height: 360 },
    };
    const saved = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: created.version,
          title: created.title,
          summary: "Resumo pronto para publicação.",
          document,
          cover,
          mediaReview: [
            {
              target: "article.cover",
              mediaId: f.asset.mediaId,
              rightsConfirmed: true,
              accessibilityConfirmed: true,
            },
            {
              target: "body.blocks.1.media",
              mediaId: f.asset.mediaId,
              rightsConfirmed: true,
              accessibilityConfirmed: true,
            },
          ],
        }),
      ),
    );
    assert.ok(saved.saved);
    if (!saved.saved) return;
    assert.deepEqual(saved.draft.cover, cover);
    assert.ok(
      saved.draft.mediaReview.every((item) => item.rightsConfirmed && item.accessibilityConfirmed),
    );
    const rows = await listMediaReviewConfirmations(f.local.db, created.id);
    assert.equal(rows.length, 2);
    const actor = `cloudflare-access:${authEnv.EDITORIAL_ACCESS_ISSUER}#test-subject-a`;
    assert.ok(rows.every((row) => row.rightsConfirmedBy === actor));
    assert.ok(rows.every((row) => row.accessibilityConfirmedBy === actor));
    const resaved = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: 2,
          title: created.title,
          summary: "Resumo pronto para publicação.",
          document,
          cover,
          mediaReview: [
            {
              target: "article.cover",
              mediaId: f.asset.mediaId,
              rightsConfirmed: true,
              accessibilityConfirmed: true,
            },
            {
              target: "body.blocks.1.media",
              mediaId: f.asset.mediaId,
              rightsConfirmed: true,
              accessibilityConfirmed: true,
            },
          ],
        }),
      ),
    );
    assert.ok(resaved.saved);
    assert.deepEqual(await listMediaReviewConfirmations(f.local.db, created.id), rows);
  } finally {
    await f.local.close();
  }
});

test("a later D1 confirmation constraint failure rolls back the eligible draft update and prior evidence deletion", async () => {
  const f = await fixture();
  try {
    const created = value(
      await f.run(() => admin.create({ kind: "release", title: "Rollback de mídia" })),
    );
    const document = documentFor(f.asset.mediaId);
    const initial = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: created.version,
          title: created.title,
          summary: "Estado anterior preservado.",
          document,
          mediaReview: [
            {
              target: "body.blocks.1.media",
              mediaId: f.asset.mediaId,
              rightsConfirmed: true,
              accessibilityConfirmed: true,
            },
          ],
        }),
      ),
    );
    assert.ok(initial.saved);
    if (!initial.saved) return;

    type RawDraft = {
      version: number;
      metadata_json: string;
      document_json: string;
      updated_at: string;
      media_review_generation: string | null;
    };
    const beforeDraft = await f.local.db
      .prepare(
        `SELECT version, metadata_json, document_json, updated_at, media_review_generation
         FROM article_drafts WHERE content_id = ?`,
      )
      .bind(created.id)
      .first<RawDraft>();
    const beforeConfirmations = await listMediaReviewConfirmations(f.local.db, created.id);
    assert.ok(beforeDraft);
    assert.equal(beforeDraft.media_review_generation, null);
    assert.equal(beforeConfirmations.length, 1);

    const current = (await f.services.drafts.get(created.id))!;
    await assert.rejects(() =>
      saveArticleDraftWithMediaReview(f.local.db, {
        contentId: created.id,
        expectedVersion: current.version,
        metadata: { ...current.metadata, title: "Este título deve ser revertido" },
        document: current.document,
        now: "2026-09-10T16:00:00Z",
        confirmations: [
          {
            target: "body.blocks.1.media",
            mediaId: f.asset.mediaId,
            // A deliberately partial rights triple violates migration 0003's
            // real CHECK after UPDATE + DELETE have already run in the batch.
            rightsFingerprint: "constraint-failure",
            rightsConfirmedBy: null,
            rightsConfirmedAt: null,
            accessibilityFingerprint: null,
            accessibilityConfirmedBy: null,
            accessibilityConfirmedAt: null,
          },
        ],
      }),
    );

    const afterDraft = await f.local.db
      .prepare(
        `SELECT version, metadata_json, document_json, updated_at, media_review_generation
         FROM article_drafts WHERE content_id = ?`,
      )
      .bind(created.id)
      .first<RawDraft>();
    assert.deepEqual(afterDraft, beforeDraft);
    assert.deepEqual(
      await listMediaReviewConfirmations(f.local.db, created.id),
      beforeConfirmations,
    );
  } finally {
    await f.local.close();
  }
});

test("only persisted native uploads may enter drafts; forged native and new legacy identities fail", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ kind: "release", title: "Segurança" })));
    const forged = "native-image:" + "f".repeat(64);
    const rejected = await f.run(() =>
      admin.save({
        id: created.id,
        expectedVersion: 1,
        title: created.title,
        summary: "Resumo",
        document: documentFor(forged),
        mediaReview: [],
      }),
    );
    assert.ok(!rejected.ok && rejected.error.code === "invalid");
    assert.equal((await f.services.drafts.get(created.id))?.version, 1);

    const strict = await f.run(() =>
      admin.save({
        id: created.id,
        expectedVersion: 1,
        title: created.title,
        summary: "Resumo",
        document: documentFor(f.asset.mediaId),
        actor: "browser-forged",
      }),
    );
    assert.ok(!strict.ok && strict.error.code === "invalid");

    await f.services.drafts.create({
      contentId: "legacy",
      kind: "release",
      metadata: {
        title: "Legado",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
      document: legacyDocument,
      now,
    });
    const changedLegacy = structuredClone(legacyDocument);
    const image = changedLegacy.blocks[0];
    if (image?.type === "image" && !("source" in image.media))
      image.media.originalUrl = "https://example.test/forged.jpg";
    const legacyRejected = await f.run(() =>
      admin.save({
        id: "legacy",
        expectedVersion: 1,
        title: "Legado",
        summary: "Resumo",
        document: changedLegacy,
        mediaReview: [],
      }),
    );
    assert.ok(!legacyRejected.ok && legacyRejected.error.code === "invalid");
  } finally {
    await f.local.close();
  }
});

test("fingerprints reopen the exact review area and positional moves cannot inherit evidence", async () => {
  const f = await fixture();
  try {
    const metadata = {
      title: "Evidência",
      summary: "Resumo",
      organizationRefs: [],
      caseIds: [],
      eventIds: [],
      taxonomyRefs: [],
    };
    const original = documentFor(f.asset.mediaId);
    const revision = await buildRevisionContent({
      contentId: "evidence",
      revisionId: "revision-evidence",
      kind: "release",
      metadata,
      document: original,
      now,
    });
    const assets = await getMediaAssets(f.local.db, [f.asset.mediaId]);
    const empty = await assembleNativeMediaReviewEvidence(revision, assets, []);
    assert.equal(empty.media[0]?.accessibility, "review-required");
    assert.equal(empty.media[0]?.rights, "review-required");

    const previous = [
      {
        target: "body.blocks.1.media",
        mediaId: f.asset.mediaId,
        alt: "Equipe da MM em uma gravação",
        rightsConfirmed: true,
        accessibilityConfirmed: true,
      },
    ];
    const changedAlt = reconcileMediaReview(
      documentFor(f.asset.mediaId, "Nova descrição"),
      null,
      previous,
    );
    assert.equal(changedAlt[0]?.rightsConfirmed, true);
    assert.equal(changedAlt[0]?.accessibilityConfirmed, false);
    const moved: NativeDocument = {
      version: 2,
      blocks: [original.blocks[1]!, original.blocks[0]!],
    };
    assert.deepEqual(
      reconcileMediaReview(moved, null, previous).map((item) => [
        item.target,
        item.rightsConfirmed,
      ]),
      [["body.blocks.0.media", false]],
    );
    const coverPrevious = [
      {
        target: "article.cover",
        mediaId: f.asset.mediaId,
        alt: "Capa anterior",
        rightsConfirmed: true,
        accessibilityConfirmed: true,
      },
    ];
    const coverChanged = reconcileMediaReview(
      { version: 2, blocks: [] },
      {
        mediaId: f.asset.mediaId,
        alt: "Capa atualizada",
        sourceDimensions: { width: 640, height: 360 },
      },
      coverPrevious,
    )[0]!;
    assert.equal(coverChanged.rightsConfirmed, true);
    assert.equal(coverChanged.accessibilityConfirmed, false);
    const coverSwapped = reconcileMediaReview(
      { version: 2, blocks: [] },
      {
        mediaId: "native-image:" + "b".repeat(64),
        alt: "Capa anterior",
        sourceDimensions: { width: 640, height: 360 },
      },
      coverPrevious,
    )[0]!;
    assert.equal(coverSwapped.rightsConfirmed, false);
    assert.equal(coverSwapped.accessibilityConfirmed, false);
  } finally {
    await f.local.close();
  }
});

test("saved confirmation state invalidates on alt, media swap and block movement; stale saves cannot touch evidence", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ kind: "release", title: "Revisões" })));
    const confirmed = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: 1,
          title: created.title,
          summary: "Resumo",
          document: documentFor(f.asset.mediaId),
          mediaReview: [
            {
              target: "body.blocks.1.media",
              mediaId: f.asset.mediaId,
              rightsConfirmed: true,
              accessibilityConfirmed: true,
            },
          ],
        }),
      ),
    );
    assert.ok(confirmed.saved);
    const altChanged = documentFor(f.asset.mediaId, "Descrição modificada");
    const changed = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: 2,
          title: created.title,
          summary: "Resumo",
          document: altChanged,
        }),
      ),
    );
    assert.ok(changed.saved);
    const reopened = value(await f.run(() => admin.open({ id: created.id }))).mediaReview[0]!;
    assert.equal(reopened.rightsConfirmed, true);
    assert.equal(reopened.accessibilityConfirmed, false);

    const moved: NativeDocument = {
      version: 2,
      blocks: [altChanged.blocks[1]!, altChanged.blocks[0]!],
    };
    const movedSave = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: 3,
          title: created.title,
          summary: "Resumo",
          document: moved,
        }),
      ),
    );
    assert.ok(movedSave.saved);
    const movedReview = value(await f.run(() => admin.open({ id: created.id }))).mediaReview[0]!;
    assert.equal(movedReview.target, "body.blocks.0.media");
    assert.equal(movedReview.rightsConfirmed, false);
    assert.equal(movedReview.accessibilityConfirmed, false);

    const secondUpload = await f.run(() =>
      upload(
        new Request("https://mm.example.test/api/admin-media-upload", {
          method: "POST",
          headers: { "content-type": "image/png" },
          body: requestBody(minimalPng(641, 360)),
        }),
      ),
    );
    const second = (await secondUpload.json()) as { mediaId: string };
    const swapped = structuredClone(moved);
    const swappedImage = swapped.blocks[0];
    if (swappedImage?.type === "image" && "mediaId" in swappedImage.media) {
      swappedImage.media.mediaId = second.mediaId;
      swappedImage.media.sourceDimensions = { width: 641, height: 360 };
    }
    const swappedSave = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: 4,
          title: created.title,
          summary: "Resumo",
          document: swapped,
        }),
      ),
    );
    assert.ok(swappedSave.saved);
    const swappedReview = value(await f.run(() => admin.open({ id: created.id }))).mediaReview[0]!;
    assert.equal(swappedReview.mediaId, second.mediaId);
    assert.equal(swappedReview.rightsConfirmed, false);
    assert.equal(swappedReview.accessibilityConfirmed, false);

    const before = await listMediaReviewConfirmations(f.local.db, created.id);
    const current = (await f.services.drafts.get(created.id))!;
    const stale = await saveArticleDraftWithMediaReview(f.local.db, {
      contentId: created.id,
      expectedVersion: current.version - 1,
      metadata: current.metadata,
      document: current.document,
      now: "2026-09-10T15:00:00Z",
      confirmations: [],
    });
    assert.ok(!stale.ok && stale.reason === "stale-version");
    assert.deepEqual(await listMediaReviewConfirmations(f.local.db, created.id), before);
  } finally {
    await f.local.close();
  }
});

test("confirmed body image and cover publish, render with request origin, and feed social/JSON-LD metadata", async () => {
  const f = await fixture();
  try {
    const created = value(
      await f.run(() => admin.create({ kind: "release", title: "Imagem publicada" })),
    );
    const cover = {
      mediaId: f.asset.mediaId,
      alt: "Capa com a equipe da MM",
      sourceDimensions: { width: 640, height: 360 },
    };
    const saved = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: 1,
          title: created.title,
          summary: "Resumo publicado com imagem.",
          document: documentFor(f.asset.mediaId),
          cover,
          mediaReview: [
            {
              target: "article.cover",
              mediaId: f.asset.mediaId,
              rightsConfirmed: true,
              accessibilityConfirmed: true,
            },
            {
              target: "body.blocks.1.media",
              mediaId: f.asset.mediaId,
              rightsConfirmed: true,
              accessibilityConfirmed: true,
            },
          ],
        }),
      ),
    );
    assert.ok(saved.saved);
    const preview = value(await f.run(() => admin.preview({ id: created.id, version: 2 })));
    assert.deepEqual(preview.cover, cover);
    assert.deepEqual(preview.document, documentFor(f.asset.mediaId));
    assert.deepEqual(
      value(await f.run(() => admin.publish({ id: created.id, expectedVersion: 2 }))),
      { ok: true, changed: true },
    );
    const revisionCount = (await f.services.revisions.list(created.id)).length;
    const eventCount = (await f.services.publication.listEvents(created.id)).length;
    assert.deepEqual(
      value(await f.run(() => admin.publish({ id: created.id, expectedVersion: 2 }))),
      { ok: true, changed: false },
    );
    assert.equal((await f.services.revisions.list(created.id)).length, revisionCount);
    assert.equal((await f.services.publication.listEvents(created.id)).length, eventCount);
    const article = await runWithEditorialRuntimeEnv(
      { EDITORIAL_DB: f.local.db },
      () => publicArticle("/releases/imagem-publicada"),
      new Request("https://current-worker.example/releases/imagem-publicada"),
    );
    assert.ok(article);
    assert.equal(article.servingOrigin, "https://current-worker.example");
    const forwarded = await runWithEditorialRuntimeEnv(
      { EDITORIAL_DB: f.local.db },
      () => publicArticle("/releases/imagem-publicada"),
      new Request("https://current-worker.example/releases/imagem-publicada", {
        headers: { "x-forwarded-host": "attacker.example", "x-forwarded-proto": "http" },
      }),
    );
    assert.equal(forwarded?.servingOrigin, "https://current-worker.example");
    const html = renderToStaticMarkup(
      createElement(ArticleContent, {
        title: article.title,
        summary: article.summary,
        byline: article.byline,
        cover: article.cover ?? null,
        document: article.document,
        mediaResolver: createNativeMediaResolver(article.servingOrigin!),
        renderUnavailableMedia: () => "unavailable",
      }),
    );
    const mediaUrl = `https://current-worker.example/media/${encodeURIComponent(f.asset.mediaId)}`;
    assert.ok(html.split(mediaUrl).length - 1 >= 2);
    assert.doesNotMatch(html, /mmeditorial\.com\.br\/media/);
    const head = publicArticleHead(article, { staging: false, presentation: false });
    assert.ok(
      head.meta.some(
        (item) =>
          !("title" in item) &&
          !("script:ld+json" in item) &&
          item["property"] === "og:image" &&
          item["content"] === mediaUrl,
      ),
    );
    assert.ok(
      head.meta.some(
        (item) =>
          !("title" in item) &&
          !("script:ld+json" in item) &&
          item["name"] === "twitter:image" &&
          item["content"] === mediaUrl,
      ),
    );
    const headMeta = head.meta as unknown as Array<Record<string, unknown>>;
    const jsonLd = headMeta.find((item) => "script:ld+json" in item);
    assert.ok(jsonLd);
    assert.match(
      JSON.stringify(jsonLd["script:ld+json"]),
      new RegExp(mediaUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
    );

    assert.ok(value(await f.run(() => admin.withdraw({ id: created.id, expectedVersion: 2 }))).ok);
    assert.equal(
      await runWithEditorialRuntimeEnv(
        { EDITORIAL_DB: f.local.db },
        () => publicArticle("/releases/imagem-publicada"),
        new Request("https://current-worker.example/releases/imagem-publicada"),
      ),
      null,
    );
    assert.ok(value(await f.run(() => admin.publish({ id: created.id, expectedVersion: 2 }))).ok);
    assert.ok(
      await runWithEditorialRuntimeEnv(
        { EDITORIAL_DB: f.local.db },
        () => publicArticle("/releases/imagem-publicada"),
        new Request("https://current-worker.example/releases/imagem-publicada"),
      ),
    );
  } finally {
    await f.local.close();
  }
});

test("cover alone blocks publication until both per-usage confirmations are saved", async () => {
  const f = await fixture();
  try {
    const created = value(
      await f.run(() => admin.create({ kind: "editorial", title: "Capa revisada" })),
    );
    const cover = {
      mediaId: f.asset.mediaId,
      alt: "Retrato editorial da equipe",
      sourceDimensions: { width: 640, height: 360 },
    };
    const text: EditorialDocument = {
      version: 2,
      blocks: [{ type: "paragraph", content: [{ type: "text", text: "Conteúdo do artigo." }] }],
    };
    assert.ok(
      value(
        await f.run(() =>
          admin.save({
            id: created.id,
            expectedVersion: 1,
            title: created.title,
            summary: "Resumo",
            document: text,
            cover,
            mediaReview: [],
          }),
        ),
      ).saved,
    );
    const blocked = value(await f.run(() => admin.publish({ id: created.id, expectedVersion: 2 })));
    assert.ok(!blocked.ok && blocked.reason === "blocked");
    assert.ok(
      value(
        await f.run(() =>
          admin.save({
            id: created.id,
            expectedVersion: 2,
            title: created.title,
            summary: "Resumo",
            document: text,
            cover,
            mediaReview: [
              {
                target: "article.cover",
                mediaId: f.asset.mediaId,
                rightsConfirmed: true,
                accessibilityConfirmed: true,
              },
            ],
          }),
        ),
      ).saved,
    );
    assert.ok(value(await f.run(() => admin.publish({ id: created.id, expectedVersion: 3 }))).ok);
    assert.ok(
      value(
        await f.run(() =>
          admin.save({
            id: created.id,
            expectedVersion: 3,
            title: created.title,
            summary: "Resumo",
            document: text,
            cover: null,
            mediaReview: [],
          }),
        ),
      ).saved,
    );
    assert.equal(value(await f.run(() => admin.open({ id: created.id }))).cover, null);
    const stillPublic = await runWithEditorialRuntimeEnv(
      { EDITORIAL_DB: f.local.db },
      () => publicArticle("/blog/capa-revisada"),
      new Request("https://mm.example.test/blog/capa-revisada"),
    );
    assert.deepEqual(stillPublic?.cover, cover);
    assert.ok(value(await f.run(() => admin.publish({ id: created.id, expectedVersion: 4 }))).ok);
    const updated = await runWithEditorialRuntimeEnv(
      { EDITORIAL_DB: f.local.db },
      () => publicArticle("/blog/capa-revisada"),
      new Request("https://mm.example.test/blog/capa-revisada"),
    );
    assert.equal(updated?.cover ?? null, null);
  } finally {
    await f.local.close();
  }
});

test("unconfirmed media blocks publication; removal never deletes bytes and old immutable revision still resolves", async () => {
  const f = await fixture();
  try {
    const created = value(
      await f.run(() => admin.create({ kind: "release", title: "Ciclo da imagem" })),
    );
    const first = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: 1,
          title: created.title,
          summary: "Resumo",
          document: documentFor(f.asset.mediaId),
          mediaReview: [],
        }),
      ),
    );
    assert.ok(first.saved);
    const blocked = value(await f.run(() => admin.publish({ id: created.id, expectedVersion: 2 })));
    assert.ok(!blocked.ok && blocked.reason === "blocked");
    const confirmed = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: 2,
          title: created.title,
          summary: "Resumo",
          document: documentFor(f.asset.mediaId),
          mediaReview: [
            {
              target: "body.blocks.1.media",
              mediaId: f.asset.mediaId,
              rightsConfirmed: true,
              accessibilityConfirmed: true,
            },
          ],
        }),
      ),
    );
    assert.ok(confirmed.saved);
    assert.ok(value(await f.run(() => admin.publish({ id: created.id, expectedVersion: 3 }))).ok);
    const head = (await f.services.publication.getPublished(created.id))!;
    const oldRevision = await f.services.revisions.get(head.revisionId);
    const withoutImage: NativeDocument = {
      version: 2,
      blocks: [documentFor(f.asset.mediaId).blocks[0]!],
    };
    const removed = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: 3,
          title: created.title,
          summary: "Resumo",
          document: withoutImage,
          mediaReview: [],
        }),
      ),
    );
    assert.ok(removed.saved);
    assert.deepEqual(
      (await f.services.revisions.get(head.revisionId))?.body.document,
      oldRevision?.body.document,
    );
    const delivered = await runWithEditorialRuntimeEnv(
      { EDITORIAL_DB: f.local.db, EDITORIAL_MEDIA: f.local.bucket },
      async () => {
        const { mediaDeliveryResponse } = await import("../src/server/editorial/media-delivery.ts");
        return mediaDeliveryResponse(
          new Request(`https://mm.example.test/media/${encodeURIComponent(f.asset.mediaId)}`),
        );
      },
    );
    assert.equal(delivered.status, 200);
    await f.run(() => admin.withdraw({ id: created.id, expectedVersion: 4 }));
    assert.equal(
      (await f.local.bucket.get(`native/${f.asset.mediaId.slice("native-image:".length)}`)) !==
        null,
      true,
    );
  } finally {
    await f.local.close();
  }
});

test("cover is an additive review target and Articles without cover retain their prior assembly identity", async () => {
  const metadata = {
    title: "Sem capa",
    summary: "Resumo",
    organizationRefs: [],
    caseIds: [],
    eventIds: [],
    taxonomyRefs: [],
  };
  const document: EditorialDocument = {
    version: 2,
    blocks: [{ type: "paragraph", content: [{ type: "text", text: "Texto" }] }],
  };
  const before = await buildRevisionContent({
    contentId: "stable",
    revisionId: "r1",
    kind: "release",
    metadata,
    document,
    now,
  });
  const again = await buildRevisionContent({
    contentId: "stable",
    revisionId: "r1",
    kind: "release",
    metadata,
    document,
    now,
  });
  assert.equal(before.assemblyId, again.assemblyId);
  assert.deepEqual(articleMediaReviewTargets(before), []);
  const withCover = await buildRevisionContent({
    contentId: "stable",
    revisionId: "r2",
    kind: "release",
    metadata: {
      ...metadata,
      cover: {
        mediaId: "native-image:" + "a".repeat(64),
        alt: "Capa",
        sourceDimensions: { width: 1, height: 1 },
      },
    },
    document,
    now,
  });
  assert.deepEqual(articleMediaReviewTargets(withCover), ["article.cover"]);
});

test("the ProseMirror image node serializes to canonical EditorialDocument, never editor JSON or HTML", () => {
  const media = {
    role: "body" as const,
    source: "native" as const,
    mediaId: "native-image:" + "b".repeat(64),
    alt: "Equipe em entrevista",
    caption: [],
    sourceDimensions: { width: 1200, height: 800 },
  };
  const editorDocument = bodySchema.node("doc", null, [
    bodySchema.node("paragraph", null, bodySchema.text("Abertura")),
    bodySchema.node("image", { media }, bodySchema.text("Legenda")),
  ]);
  const canonical = fromEditorDocument(editorDocument, 2);
  assert.equal(editorialDocumentSchema.safeParse(canonical).success, true);
  assert.deepEqual(canonical.blocks[1], {
    type: "image",
    media: { ...media, caption: [{ type: "text", text: "Legenda" }] },
  });
  assert.equal("type" in canonical, false);
});
