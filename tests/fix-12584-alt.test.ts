// NOTE: /fix-12584-alt was REMOVED from tools/publication-batch/one-shot/
// worker.ts's active routing once the remediation completed successfully in
// production (see tests/manifest-v2-activation.test.ts, which proves the
// route now 404s). This suite is retained for audit only and now exercises
// handleFix12584Alt() directly (never through worker.fetch/the HTTP route),
// so the guard/save logic itself stays covered even though it is no longer
// remotely reachable.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { createEditorialServices } from "../src/server/editorial/runtime/services.ts";
import { createMemoryR2Bucket } from "./helpers/memory-r2.ts";
import { reserveDraftCanonicalPath } from "../src/server/editorial/persistence/canonical-urls.ts";
import { getArticleDraft } from "../src/server/editorial/persistence/article-drafts.ts";
import type { Env } from "../tools/publication-batch/one-shot/worker.ts";
import { handleFix12584Alt } from "../tools/publication-batch/one-shot/fix-12584-alt.ts";

const TOKEN = "synthetic-test-token";
// Unused by handleFix12584Alt() directly (that check lives in worker.ts's
// fetch() dispatcher, which this suite no longer goes through) — kept only
// because Env requires the field to be present.
const CANONICAL_MANIFEST_SHA256 =
  "84673201e80a84e164cdee53c2adaa1bad718f87ba9c88a2b41b9459cf146057";
const now = "2026-09-28T00:00:00Z";

const CONTENT_ID = "wp-post:12584";
const CANONICAL_PATH = "/releases/branded-content-nao-e-publieditorial";
const TITLE = "Branded Content não é Publieditorial";
const MEDIA_ID = "native-image:f0f0891e188f9fd453622673bb99d6a02573e94da2ac127d9ec2e7191f4ee92a";
const LINK = "https://www.linkedin.com/in/mauro-cassane-503550113/";
const APPROVED_ALT = "Foto de Mauro Cassane, Diretor Editorial da MM Editorial";

function baseDocument(alt: string) {
  return {
    version: 2 as const,
    blocks: [
      { type: "paragraph" as const, content: [{ type: "text" as const, text: "p0" }] },
      { type: "paragraph" as const, content: [{ type: "text" as const, text: "p1" }] },
      { type: "paragraph" as const, content: [{ type: "text" as const, text: "p2" }] },
      { type: "paragraph" as const, content: [{ type: "text" as const, text: "p3" }] },
      { type: "paragraph" as const, content: [{ type: "text" as const, text: "p4" }] },
      { type: "paragraph" as const, content: [{ type: "text" as const, text: "p5" }] },
      { type: "paragraph" as const, content: [{ type: "text" as const, text: "p6" }] },
      {
        type: "image" as const,
        media: {
          role: "body" as const,
          source: "native" as const,
          mediaId: MEDIA_ID,
          link: LINK,
          alt,
          caption: [],
          sourceDimensions: { width: 297, height: 299 },
        },
      },
      { type: "paragraph" as const, content: [{ type: "text" as const, text: "p8" }] },
    ],
  };
}

async function fixture() {
  const local = await withEphemeralLocalD1();
  const services = createEditorialServices(local.db);
  const bucket = createMemoryR2Bucket();
  const env: Env = {
    EDITORIAL_DB: local.db,
    EDITORIAL_MEDIA: bucket,
    PUBLISH_TOKEN: TOKEN,
    PUBLISH_MANIFEST_SHA256: CANONICAL_MANIFEST_SHA256,
  };

  await local.db
    .prepare(
      `INSERT INTO media_assets
       (media_id, object_key, content_hash, mime_type, byte_size, width, height, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      MEDIA_ID,
      `native/${MEDIA_ID.slice("native-image:".length)}`,
      MEDIA_ID.slice("native-image:".length),
      "image/jpeg",
      12093,
      297,
      299,
      "fixture",
      now,
    )
    .run();

  await services.drafts.create({
    contentId: CONTENT_ID,
    kind: "release",
    now,
    document: baseDocument(""),
    metadata: {
      title: TITLE,
      summary: "Resumo verificado",
      organizationRefs: [],
      caseIds: [],
      eventIds: [],
      taxonomyRefs: [],
      byline: { kind: "person", name: "Assinatura editorial" },
    },
  });
  // The canonical URL reservation is conditional on the draft still being at
  // version 1 at the moment of reservation (matching how every other test in
  // this suite reserves immediately after create) — do this before bumping
  // the version further below.
  await reserveDraftCanonicalPath(local.db, CONTENT_ID, CANONICAL_PATH, 1, now);

  // v1 -> v2 -> v3, matching production's "manifest v2, live v3" drift state.
  const v1 = await getArticleDraft(local.db, CONTENT_ID);
  await services.drafts.save({
    contentId: CONTENT_ID,
    expectedVersion: v1!.version,
    metadata: v1!.metadata,
    document: v1!.document,
    now,
  });
  const v2 = await getArticleDraft(local.db, CONTENT_ID);
  await services.drafts.save({
    contentId: CONTENT_ID,
    expectedVersion: v2!.version,
    metadata: v2!.metadata,
    document: v2!.document,
    now,
  });

  return { local, services, env, close: local.close };
}

function callFix(env: Env) {
  return handleFix12584Alt(env);
}

test("fix-12584-alt: v3 with empty alt saves to v4 with only the alt changed", async () => {
  const f = await fixture();
  try {
    const before = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(before!.version, 3);

    const response = await callFix(f.env);
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      ok: boolean;
      previousVersion: number;
      newVersion: number;
      newAlt: string;
      savedAltOk: boolean;
      onlyTargetChanged: boolean;
      readiness: string;
      mediaAllReady: boolean;
    };
    assert.equal(body.ok, true);
    assert.equal(body.previousVersion, 3);
    assert.equal(body.newVersion, 4);
    assert.equal(body.newAlt, APPROVED_ALT);
    assert.equal(body.savedAltOk, true);
    assert.equal(body.onlyTargetChanged, true);
    assert.equal(body.readiness, "READY");
    assert.equal(body.mediaAllReady, true);

    const after = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(after!.version, 4);
    const block = after!.document.blocks[7] as { type: string; media: { alt: string } };
    assert.equal(block.media.alt, APPROVED_ALT);
    // Every other block is byte-identical to the pre-fix document.
    for (let i = 0; i < after!.document.blocks.length; i++) {
      if (i === 7) continue;
      assert.deepEqual(after!.document.blocks[i], before!.document.blocks[i]);
    }
  } finally {
    await f.close();
  }
});

test("fix-12584-alt: reconfirms accessibility for the target through the official save path", async () => {
  const f = await fixture();
  try {
    const { listMediaReviewConfirmations } = await import(
      "../src/server/editorial/persistence/media-review-confirmations.ts"
    );
    const before = await listMediaReviewConfirmations(f.local.db, CONTENT_ID);
    assert.equal(before.length, 0);

    await callFix(f.env);

    const after = await listMediaReviewConfirmations(f.local.db, CONTENT_ID);
    assert.equal(after.length, 1);
    assert.equal(after[0]!.target, "body.blocks.7.media");
    assert.equal(after[0]!.mediaId, MEDIA_ID);
    assert.ok(after[0]!.accessibilityConfirmedBy);
    assert.ok(after[0]!.accessibilityConfirmedAt);
    assert.ok(after[0]!.rightsConfirmedBy);
    assert.ok(after[0]!.rightsConfirmedAt);
  } finally {
    await f.close();
  }
});

test("fix-12584-alt: second call after success is a no-op and stays v4", async () => {
  const f = await fixture();
  try {
    const first = await callFix(f.env);
    assert.equal(first.status, 200);

    const second = await callFix(f.env);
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

test("fix-12584-alt: wrong live version fails closed with zero writes", async () => {
  const f = await fixture();
  try {
    const before = await getArticleDraft(f.local.db, CONTENT_ID);
    await f.services.drafts.save({
      contentId: CONTENT_ID,
      expectedVersion: before!.version,
      metadata: before!.metadata,
      document: before!.document,
      now,
    });
    const bumped = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(bumped!.version, 4);

    const response = await callFix(f.env);
    assert.equal(response.status, 409);

    const after = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(after!.version, 4);
    const block = after!.document.blocks[7] as { type: string; media: { alt: string } };
    assert.equal(block.media.alt, "");
  } finally {
    await f.close();
  }
});

test("fix-12584-alt: non-empty current alt fails closed with zero writes", async () => {
  const f = await fixture();
  try {
    const before = await getArticleDraft(f.local.db, CONTENT_ID);
    const doc = baseDocument("already has some alt");
    await f.services.drafts.save({
      contentId: CONTENT_ID,
      expectedVersion: before!.version,
      metadata: before!.metadata,
      document: doc,
      now,
    });
    const versionNow = (await getArticleDraft(f.local.db, CONTENT_ID))!.version;

    const response = await callFix(f.env);
    assert.equal(response.status, 409);

    const after = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(after!.version, versionNow);
  } finally {
    await f.close();
  }
});

test("fix-12584-alt: wrong mediaId fails closed with zero writes", async () => {
  const f = await fixture();
  try {
    const before = await getArticleDraft(f.local.db, CONTENT_ID);
    const wrongDoc = {
      ...before!.document,
      blocks: before!.document.blocks.map((b, i) =>
        i === 7 && b.type === "image"
          ? { ...b, media: { ...(b.media as Record<string, unknown>), mediaId: "native-image:" + "0".repeat(64) } }
          : b,
      ),
    };
    // Bypass the readiness/asset guard by writing directly at the fixture
    // level only to construct the drifted scenario, not as part of the code
    // under test's own write path.
    await f.local.db
      .prepare("UPDATE article_drafts SET document_json = ? WHERE content_id = ?")
      .bind(JSON.stringify(wrongDoc), CONTENT_ID)
      .run();

    const response = await callFix(f.env);
    assert.equal(response.status, 409);
    const after = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(after!.version, 3);
  } finally {
    await f.close();
  }
});

test("fix-12584-alt: wrong link fails closed with zero writes", async () => {
  const f = await fixture();
  try {
    const before = await getArticleDraft(f.local.db, CONTENT_ID);
    const wrongDoc = {
      ...before!.document,
      blocks: before!.document.blocks.map((b, i) =>
        i === 7 && b.type === "image"
          ? { ...b, media: { ...(b.media as Record<string, unknown>), link: "https://example.com/someone-else" } }
          : b,
      ),
    };
    await f.local.db
      .prepare("UPDATE article_drafts SET document_json = ? WHERE content_id = ?")
      .bind(JSON.stringify(wrongDoc), CONTENT_ID)
      .run();

    const response = await callFix(f.env);
    assert.equal(response.status, 409);
    const after = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(after!.version, 3);
  } finally {
    await f.close();
  }
});

test("fix-12584-alt: an existing publication head refuses with zero writes", async () => {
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

    const response = await callFix(f.env);
    assert.equal(response.status, 409);
    const after = await getArticleDraft(f.local.db, CONTENT_ID);
    assert.equal(after!.version, 3);
  } finally {
    await f.close();
  }
});

test("fix-12584-alt: handleFix12584Alt() is unusable for any other contentId (takes only Env, no contentId parameter at all)", async () => {
  const f = await fixture();
  try {
    // handleFix12584Alt's signature is (env: Env) => Promise<Response> — there
    // is structurally no way to pass a different contentId in. Calling it
    // only ever touches wp-post:12584; confirm no other content is created
    // or mutated as a side effect.
    const response = await callFix(f.env);
    assert.equal(response.status, 200);
    const other = await getArticleDraft(f.local.db, "wp-post:99999999");
    assert.equal(other, null);
  } finally {
    await f.close();
  }
});
