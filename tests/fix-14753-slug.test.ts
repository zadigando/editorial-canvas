import assert from "node:assert/strict";
import { test } from "node:test";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { createEditorialServices } from "../src/server/editorial/runtime/services.ts";
import { createMemoryR2Bucket } from "./helpers/memory-r2.ts";
import { reserveDraftCanonicalPath, resolvePath } from "../src/server/editorial/persistence/canonical-urls.ts";
import { getArticleDraft } from "../src/server/editorial/persistence/article-drafts.ts";
import type { Env } from "../tools/publication-batch/one-shot/worker.ts";
import { handleFix14753Slug } from "../tools/publication-batch/one-shot/fix-14753-slug.ts";

const TOKEN = "synthetic-test-token";
const now = "2026-09-29T00:00:00Z";

const CONTENT_ID = "wp-post:14753";
const CONTAMINATED_TITLE =
  "ZF Aftermarket lança novo servo embreagem para modelos Volkswagen de 08 a 13 toneladas ￼";
const CLEAN_TITLE = "ZF Aftermarket lança novo servo embreagem para modelos Volkswagen de 08 a 13 toneladas";
const CONTAMINATED_PATH =
  "/releases/zf-aftermarket-lanca-novo-servo-embreagem-para-modelos-volkswagen-de-08-a-13-toneladas-%ef%bf%bc";
const CLEAN_PATH =
  "/releases/zf-aftermarket-lanca-novo-servo-embreagem-para-modelos-volkswagen-de-08-a-13-toneladas";

const document = {
  version: 2 as const,
  blocks: [{ type: "paragraph" as const, content: [{ type: "text" as const, text: "Corpo do release." }] }],
};

async function fixture() {
  const local = await withEphemeralLocalD1();
  const services = createEditorialServices(local.db);
  const bucket = createMemoryR2Bucket();
  const env: Env = {
    EDITORIAL_DB: local.db,
    EDITORIAL_MEDIA: bucket,
    PUBLISH_TOKEN: TOKEN,
    PUBLISH_MANIFEST_SHA256: "84673201e80a84e164cdee53c2adaa1bad718f87ba9c88a2b41b9459cf146057",
  };

  await services.drafts.create({
    contentId: CONTENT_ID,
    kind: "release",
    now,
    document,
    metadata: {
      title: CONTAMINATED_TITLE,
      summary: "Resumo verificado",
      organizationRefs: [],
      caseIds: [],
      eventIds: [],
      taxonomyRefs: [],
      byline: { kind: "person", name: "Assinatura editorial" },
      cover: {
        mediaId: "native-image:4c9120b87415d6c4e571c55ce08bf5e8e817a9d873738946c354f553a278ce61",
        alt: CONTAMINATED_TITLE,
        sourceDimensions: { width: 1084, height: 971 },
      },
    },
  });
  // The contaminated path is registered as the reserved primary path at v1,
  // then the draft is saved twice more to reach the expected live version
  // (3), matching production's actual state.
  await reserveDraftCanonicalPath(local.db, CONTENT_ID, CONTAMINATED_PATH, 1, now);
  for (let i = 0; i < 2; i++) {
    const current = await getArticleDraft(local.db, CONTENT_ID);
    await services.drafts.save({
      contentId: CONTENT_ID,
      expectedVersion: current!.version,
      metadata: current!.metadata,
      document: current!.document,
      now,
    });
  }

  return { local, services, env, close: local.close };
}

test("fix-14753-slug: v3 with the contaminated title/path corrects both atomically, v3 -> v4", async () => {
  const f = await fixture();
  try {
    const response = await handleFix14753Slug(f.env);
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      ok: boolean;
      previousVersion: number;
      newVersion: number;
      newTitle: string;
      newCoverAlt: string;
      newCanonicalPath: string;
      titleOk: boolean;
      coverAltOk: boolean;
      pathOk: boolean;
      onlyTitleAndCoverAltChanged: boolean;
      oldPathNoLongerOwnedByThisContent: boolean;
      addressBlockerGone: boolean;
    };
    assert.equal(body.ok, true);
    assert.equal(body.previousVersion, 3);
    assert.equal(body.newVersion, 4);
    assert.equal(body.newTitle, CLEAN_TITLE);
    assert.equal(body.newCoverAlt, CLEAN_TITLE);
    assert.equal(body.newCanonicalPath, CLEAN_PATH);
    assert.equal(body.titleOk, true);
    assert.equal(body.coverAltOk, true);
    assert.equal(body.pathOk, true);
    assert.equal(body.onlyTitleAndCoverAltChanged, true);
    assert.equal(body.oldPathNoLongerOwnedByThisContent, true);
    assert.equal(body.addressBlockerGone, true);

    const draft = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(draft!.version, 4);
    assert.equal(draft!.metadata.title, CLEAN_TITLE);
    assert.equal(draft!.metadata.cover?.alt, CLEAN_TITLE);
    assert.deepEqual(draft!.document, document);
    // Only one save happened for the whole fix: title 3->4, never a second
    // draft write for the cover alt.
    assert.equal(draft!.version, 4);

    assert.equal(await resolvePath(f.local.db, CLEAN_PATH), CONTENT_ID);
    assert.equal(await resolvePath(f.local.db, CONTAMINATED_PATH), null);
  } finally {
    await f.close();
  }
});

test("fix-14753-slug: second call after success is a no-op and stays v4", async () => {
  const f = await fixture();
  try {
    const first = await handleFix14753Slug(f.env);
    assert.equal(first.status, 200);

    const second = await handleFix14753Slug(f.env);
    assert.equal(second.status, 200);
    const body = (await second.json()) as { ok: boolean; alreadyFixed: boolean; version: number };
    assert.equal(body.ok, true);
    assert.equal(body.alreadyFixed, true);
    assert.equal(body.version, 4);

    const draft = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(draft!.version, 4);
  } finally {
    await f.close();
  }
});

test("fix-14753-slug: wrong live version fails closed with zero writes", async () => {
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
    const response = await handleFix14753Slug(f.env);
    assert.equal(response.status, 409);
    const draft = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(draft!.version, 4);
    assert.equal(draft!.metadata.title, CONTAMINATED_TITLE);
  } finally {
    await f.close();
  }
});

test("fix-14753-slug: unexpected current title fails closed with zero writes", async () => {
  const f = await fixture();
  try {
    const current = await getArticleDraft(f.local.db, CONTENT_ID);
    await f.services.drafts.save({
      contentId: CONTENT_ID,
      expectedVersion: current!.version,
      metadata: { ...current!.metadata, title: "Some other title entirely" },
      document: current!.document,
      now,
    });
    const response = await handleFix14753Slug(f.env);
    assert.equal(response.status, 409);
    const draft = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(draft!.metadata.title, "Some other title entirely");
  } finally {
    await f.close();
  }
});

test("fix-14753-slug: unexpected current cover alt fails closed with zero writes", async () => {
  const f = await fixture();
  try {
    const current = await getArticleDraft(f.local.db, CONTENT_ID);
    await f.services.drafts.save({
      contentId: CONTENT_ID,
      expectedVersion: current!.version,
      metadata: { ...current!.metadata, cover: { ...current!.metadata.cover!, alt: "Some other alt" } },
      document: current!.document,
      now,
    });
    const response = await handleFix14753Slug(f.env);
    assert.equal(response.status, 409);
    const draft = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(draft!.metadata.cover?.alt, "Some other alt");
    assert.equal(draft!.metadata.title, CONTAMINATED_TITLE, "title guard is untouched by this failure");
  } finally {
    await f.close();
  }
});

test("fix-14753-slug: clean target path already occupied by other content fails closed", async () => {
  const f = await fixture();
  try {
    await f.services.drafts.create({
      contentId: "wp-post:other",
      kind: "release",
      now,
      document,
      metadata: {
        title: "Outro conteúdo",
        summary: "Resumo",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
    });
    await reserveDraftCanonicalPath(f.local.db, "wp-post:other", CLEAN_PATH, 1, now);

    const response = await handleFix14753Slug(f.env);
    assert.equal(response.status, 409);
    const draft = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(draft!.version, 3);
    assert.equal(await resolvePath(f.local.db, CONTAMINATED_PATH), CONTENT_ID);
  } finally {
    await f.close();
  }
});

test("fix-14753-slug: an existing publication head refuses with zero writes", async () => {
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

    const response = await handleFix14753Slug(f.env);
    assert.equal(response.status, 409);
    const draft = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(draft!.version, 3);
  } finally {
    await f.close();
  }
});
