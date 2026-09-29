import assert from "node:assert/strict";
import { test } from "node:test";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { createEditorialServices } from "../src/server/editorial/runtime/services.ts";
import { createMemoryR2Bucket } from "./helpers/memory-r2.ts";
import { reserveDraftCanonicalPath } from "../src/server/editorial/persistence/canonical-urls.ts";
import { getArticleDraft } from "../src/server/editorial/persistence/article-drafts.ts";
import { listMediaReviewConfirmations } from "../src/server/editorial/persistence/media-review-confirmations.ts";
import type { Env } from "../tools/publication-batch/one-shot/worker.ts";
import { handleFix14753Accessibility } from "../tools/publication-batch/one-shot/fix-14753-accessibility.ts";

const TOKEN = "synthetic-test-token";
const now = "2026-09-29T00:00:00Z";

const CONTENT_ID = "wp-post:14753";
const CLEAN_TITLE = "ZF Aftermarket lança novo servo embreagem para modelos Volkswagen de 08 a 13 toneladas";
const CLEAN_PATH =
  "/releases/zf-aftermarket-lanca-novo-servo-embreagem-para-modelos-volkswagen-de-08-a-13-toneladas";
const MEDIA_ID = "native-image:4c9120b87415d6c4e571c55ce08bf5e8e817a9d873738946c354f553a278ce61";

const document = {
  version: 2 as const,
  blocks: [{ type: "paragraph" as const, content: [{ type: "text" as const, text: "Corpo do release." }] }],
};

/** Builds the exact post-slug-repair state: v4 draft, clean title/alt/path,
 * a valid rights confirmation, and a STALE accessibility confirmation (its
 * fingerprint was computed against the OLD contaminated alt). */
async function fixture(options: { staleAccessibility?: boolean } = {}) {
  const { staleAccessibility = true } = options;
  const local = await withEphemeralLocalD1();
  const services = createEditorialServices(local.db);
  const bucket = createMemoryR2Bucket();
  const env: Env = {
    EDITORIAL_DB: local.db,
    EDITORIAL_MEDIA: bucket,
    PUBLISH_TOKEN: TOKEN,
    PUBLISH_MANIFEST_SHA256: "84673201e80a84e164cdee53c2adaa1bad718f87ba9c88a2b41b9459cf146057",
  };

  await local.db
    .prepare(
      `INSERT INTO media_assets (media_id, object_key, content_hash, mime_type, byte_size, width, height, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      MEDIA_ID,
      `native/${MEDIA_ID.slice("native-image:".length)}`,
      MEDIA_ID.slice("native-image:".length),
      "image/jpeg",
      54321,
      1084,
      971,
      "fixture",
      now,
    )
    .run();

  await services.drafts.create({
    contentId: CONTENT_ID,
    kind: "release",
    now,
    document,
    metadata: {
      title: CLEAN_TITLE,
      summary: "Resumo verificado",
      organizationRefs: [],
      caseIds: [],
      eventIds: [],
      taxonomyRefs: [],
      byline: { kind: "person", name: "Assinatura editorial" },
      cover: { mediaId: MEDIA_ID, alt: CLEAN_TITLE, sourceDimensions: { width: 1084, height: 971 } },
    },
  });
  await reserveDraftCanonicalPath(local.db, CONTENT_ID, CLEAN_PATH, 1, now);
  // v1 -> v2 -> v3 -> v4, matching the real slug-repair's resulting version.
  for (let i = 0; i < 3; i++) {
    const current = await getArticleDraft(local.db, CONTENT_ID);
    await services.drafts.save({
      contentId: CONTENT_ID,
      expectedVersion: current!.version,
      metadata: current!.metadata,
      document: current!.document,
      now,
    });
  }

  const { contentFingerprint } = await import("../src/content/fingerprint.ts");
  const rightsFingerprint = await contentFingerprint({ target: "article.cover", mediaId: MEDIA_ID });
  const accessibilityFingerprint = staleAccessibility
    ? await contentFingerprint({ target: "article.cover", mediaId: MEDIA_ID, alt: "the OLD contaminated alt, not this fixture's clean one" })
    : await contentFingerprint({ target: "article.cover", mediaId: MEDIA_ID, alt: CLEAN_TITLE });

  await local.db
    .prepare(
      `INSERT INTO media_review_confirmations
       (content_id, target, media_id, rights_fingerprint, rights_confirmed_by, rights_confirmed_at,
        accessibility_fingerprint, accessibility_confirmed_by, accessibility_confirmed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      CONTENT_ID,
      "article.cover",
      MEDIA_ID,
      rightsFingerprint,
      "migration-publication-user-confirmed",
      "2026-09-28T14:08:15.467Z",
      accessibilityFingerprint,
      "migration-publication-user-confirmed",
      "2026-09-28T14:08:15.467Z",
    )
    .run();

  return { local, services, env, close: local.close };
}

test("fix-14753-accessibility: v4 with stale accessibility reconfirms and reaches READY, v4 -> v5", async () => {
  const f = await fixture();
  try {
    const response = await handleFix14753Accessibility(f.env);
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      ok: boolean;
      previousVersion: number;
      newVersion: number;
      confirmedTarget: string;
      onlyConfirmationChanged: boolean;
      readiness: string;
      nowReady: boolean;
    };
    assert.equal(body.ok, true);
    assert.equal(body.previousVersion, 4);
    assert.equal(body.newVersion, 5);
    assert.equal(body.confirmedTarget, "article.cover");
    assert.equal(body.onlyConfirmationChanged, true);
    assert.equal(body.readiness, "READY");
    assert.equal(body.nowReady, true);

    const draft = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(draft!.version, 5);
    assert.equal(draft!.metadata.title, CLEAN_TITLE);
    assert.equal(draft!.metadata.cover?.alt, CLEAN_TITLE);
    assert.deepEqual(draft!.document, document);

    const confirmations = await listMediaReviewConfirmations(f.local.db, CONTENT_ID);
    assert.equal(confirmations.length, 1);
    assert.equal(confirmations[0]!.target, "article.cover");
    assert.ok(confirmations[0]!.accessibilityConfirmedAt);
    // Rights confirmation timestamp is PRESERVED, not re-signed, since its
    // fingerprint never depended on alt.
    assert.equal(confirmations[0]!.rightsConfirmedAt, "2026-09-28T14:08:15.467Z");
  } finally {
    await f.close();
  }
});

test("fix-14753-accessibility: second call after success is a no-op and stays v5", async () => {
  const f = await fixture();
  try {
    const first = await handleFix14753Accessibility(f.env);
    assert.equal(first.status, 200);

    const second = await handleFix14753Accessibility(f.env);
    assert.equal(second.status, 200);
    const body = (await second.json()) as { ok: boolean; alreadyFixed: boolean; version: number };
    assert.equal(body.ok, true);
    assert.equal(body.alreadyFixed, true);
    assert.equal(body.version, 5);

    const draft = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(draft!.version, 5);
  } finally {
    await f.close();
  }
});

test("fix-14753-accessibility: wrong live version fails closed with zero writes", async () => {
  const f = await fixture();
  try {
    const current = await getArticleDraft(f.local.db, CONTENT_ID);
    await f.services.drafts.save({
      contentId: CONTENT_ID,
      expectedVersion: current!.version,
      metadata: current!.metadata,
      document: current!.document,
      now,
    });
    const response = await handleFix14753Accessibility(f.env);
    assert.equal(response.status, 409);
    const draft = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(draft!.version, 5);
  } finally {
    await f.close();
  }
});

test("fix-14753-accessibility: already-valid accessibility (nothing stale) refuses rather than re-signing unnecessarily", async () => {
  const f = await fixture({ staleAccessibility: false });
  try {
    const response = await handleFix14753Accessibility(f.env);
    assert.equal(response.status, 409);
    const draft = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(draft!.version, 4, "no write occurred");
  } finally {
    await f.close();
  }
});

test("fix-14753-accessibility: an existing publication head refuses with zero writes", async () => {
  const f = await fixture();
  try {
    await f.local.db
      .prepare(
        `INSERT INTO article_revisions
         (revision_id, content_id, article_json, document_json, trace_json, binding_json, normalization_status, metadata_fingerprint, body_fingerprint, created_at)
         VALUES (?, ?, '{}', '{}', '{}', '{}', 'complete', 'fp', 'fp', ?)`,
      )
      .bind("fake-revision", CONTENT_ID, now)
      .run();
    await f.local.db
      .prepare(
        `INSERT INTO article_publication_head (content_id, revision_id, assembly_id, published_at, editorial_date)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(CONTENT_ID, "fake-revision", "fake-assembly", now, null)
      .run();

    const response = await handleFix14753Accessibility(f.env);
    assert.equal(response.status, 409);
    const draft = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(draft!.version, 4);
  } finally {
    await f.close();
  }
});
