import assert from "node:assert/strict";
import { test } from "node:test";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { createEditorialServices } from "../src/server/editorial/runtime/services.ts";
import { authoringDocument } from "./helpers/authoring-document.ts";
import worker, {
  type Env,
  checkGuards,
  handleDryRun,
  handlePublish,
  handleVerify,
  handleInspectMediaReview,
  handleConfirmMediaReview,
  handleInspectMediaNormalization,
  handlePrepareMediaReview,
} from "../tools/publication-batch/one-shot/worker.ts";
import {
  verifyManifestIntegrity,
  findEligibleReleaseCandidate,
  releaseCandidates,
  manifestSummary,
  type ManifestCandidate,
} from "../tools/publication-batch/one-shot/manifest-guard.ts";
import { createMemoryR2Bucket } from "./helpers/memory-r2.ts";

// The canonical re-serialization hash (see manifest-guard.ts's doc comment) —
// NOT the raw manifest.json file's own SHA-256 (4e9a7f4285...), which is
// verified separately, manually, against the on-disk manifest.json bytes.
// v2 (current, active) — the 1269-executable-Release manifest. Historical
// v1 (1281 Release + 1 Case) value: 750816da36839f6cec271e532563de35f474136352727f3afcff77cb70109df4
const CANONICAL_MANIFEST_SHA256 =
  "84673201e80a84e164cdee53c2adaa1bad718f87ba9c88a2b41b9459cf146057";

const TOKEN = "synthetic-test-token";
const now = "2026-09-27T00:00:00Z";
const document = {
  ...authoringDocument,
  blocks: authoringDocument.blocks.filter((b) => b.type !== "image"),
};

function candidate(overrides: Partial<ManifestCandidate> & { contentId: string; canonicalPath: string }): ManifestCandidate {
  return {
    contentKind: "article",
    title: overrides.contentId,
    sourceKey: `wordpress:post:${overrides.contentId}`,
    wordpressId: null,
    migrationPlanSha256: "test-plan-sha",
    ledgerOperationId: "test-ledger-op",
    currentDraftVersion: 1,
    revisionId: null,
    currentPublicationState: "unpublished",
    eligibilityResult: "ELIGIBLE",
    eligibilityReasoning: "synthetic test candidate",
    ...overrides,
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
  const create = (id: string, path?: string) =>
    services.drafts.create({
      contentId: id,
      kind: "release",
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
    }).then(async () => {
      if (path) {
        // Reserve the canonical path in advance, matching how migration-created
        // content already owns its path before this phase publishes it.
        const { reserveDraftCanonicalPath } = await import(
          "../src/server/editorial/persistence/canonical-urls.ts"
        );
        await reserveDraftCanonicalPath(local.db, id, path, 1, now);
      }
    });
  return { local, services, env, bucket, create, close: local.close };
}

// --- manifest-guard.ts: real bundled manifest ---

test("real embedded manifest hash matches the approved SHA-256", async () => {
  const reason = await verifyManifestIntegrity(CANONICAL_MANIFEST_SHA256);
  assert.equal(reason, null);
});

test("verifyManifestIntegrity fails closed against a wrong SHA", async () => {
  const reason = await verifyManifestIntegrity("0".repeat(64));
  assert.ok(reason);
});

test("Brasil Road Expo is never returned as an eligible Release candidate", () => {
  assert.equal(findEligibleReleaseCandidate("wp-portfolio-case:brasil-road-show"), null);
});

test("an arbitrary/unlisted contentId is not eligible", () => {
  assert.equal(findEligibleReleaseCandidate("not-in-any-manifest:12345"), null);
});

test("manifest summary reports 1269 eligible Release-phase candidates (v2 executable set)", () => {
  const summary = manifestSummary();
  assert.equal(summary.totalCandidates, 1269);
  assert.equal(summary.releaseCandidateCount, 1269);
  assert.equal(summary.caseCandidateCount, 0);
  assert.equal(summary.releasePhaseEligibleCount, 1269);
  assert.equal(releaseCandidates().length, 1269);
});

// --- worker.ts: auth + manifest lock, using synthetic candidates ---

test("invalid bearer token is denied before touching D1", async () => {
  const f = await fixture();
  try {
    const request = new Request("https://worker.test/dry-run", {
      method: "POST",
      headers: { authorization: "Bearer wrong-token", "content-type": "application/json" },
      body: JSON.stringify({ contentId: "anything" }),
    });
    const response = await worker.fetch(request, f.env);
    assert.equal(response.status, 401);
  } finally {
    await f.close();
  }
});

test("candidate outside the manifest is denied", async () => {
  const f = await fixture();
  try {
    const result = await checkGuards(f.env.EDITORIAL_DB, "wp-release:not-in-manifest", []);
    assert.equal(result.ok, false);
  } finally {
    await f.close();
  }
});

test("the Case candidate is denied during the Release phase even if requested directly", async () => {
  const f = await fixture();
  try {
    const source = [candidate({ contentId: "wp-portfolio-case:brasil-road-show", contentKind: "case", canonicalPath: "/cases/brasil-road-show" })];
    const result = await checkGuards(f.env.EDITORIAL_DB, "wp-portfolio-case:brasil-road-show", source);
    assert.equal(result.ok, false);
  } finally {
    await f.close();
  }
});

test("an unrelated draft not present in the manifest is denied", async () => {
  const f = await fixture();
  try {
    await f.create("unrelated-draft", "/releases/unrelated-draft");
    const result = await checkGuards(f.env.EDITORIAL_DB, "unrelated-draft", []);
    assert.equal(result.ok, false);
  } finally {
    await f.close();
  }
});

test("a reconciled (already-published) item is handled safely, not blindly republished", async () => {
  const f = await fixture();
  try {
    const id = "wp-release:reconciled";
    await f.create(id, "/releases/reconciled");
    const { publishSavedDraft } = await import(
      "../src/server/editorial/persistence/lifecycle.ts"
    );
    const outcome = await publishSavedDraft(f.local.db, id, 1, "test-setup", now);
    assert.equal(outcome.ok, true);
    const source = [candidate({ contentId: id, canonicalPath: "/releases/reconciled" })];
    const result = await checkGuards(f.env.EDITORIAL_DB, id, source);
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.reason, /already exists|already published/i);
  } finally {
    await f.close();
  }
});

test("a trashed draft is denied", async () => {
  const f = await fixture();
  try {
    const id = "wp-release:trashed";
    await f.create(id, "/releases/trashed");
    await f.services.trash.articles.trash({ contentId: id, expectedVersion: 1, actor: "test-setup", now });
    const source = [candidate({ contentId: id, canonicalPath: "/releases/trashed" })];
    const result = await checkGuards(f.env.EDITORIAL_DB, id, source);
    assert.equal(result.ok, false);
  } finally {
    await f.close();
  }
});

test("path drift since manifest generation is denied", async () => {
  const f = await fixture();
  try {
    const id = "wp-release:path-drift";
    await f.create(id, "/releases/actual-path");
    const source = [candidate({ contentId: id, canonicalPath: "/releases/manifest-expected-path" })];
    const result = await checkGuards(f.env.EDITORIAL_DB, id, source);
    assert.equal(result.ok, false);
  } finally {
    await f.close();
  }
});

test("version/revision drift since manifest generation is denied", async () => {
  const f = await fixture();
  try {
    const id = "wp-release:version-drift";
    await f.create(id, "/releases/version-drift");
    // A later, unrelated save bumps the draft to v2 — simulating the
    // hydration pipeline's post-import edit that changed the live version.
    await f.services.drafts.save({
      contentId: id,
      expectedVersion: 1,
      now,
      document,
      metadata: {
        title: id,
        summary: "Resumo atualizado",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
        byline: { kind: "person", name: "Assinatura editorial" },
      },
    });
    const source = [candidate({ contentId: id, canonicalPath: "/releases/version-drift", currentDraftVersion: 1 })];
    const result = await checkGuards(f.env.EDITORIAL_DB, id, source);
    assert.equal(result.ok, false);
  } finally {
    await f.close();
  }
});

test("a valid manifest Release publishes through real publication semantics end to end", async () => {
  const f = await fixture();
  try {
    const id = "wp-release:valid-eligible";
    await f.create(id, "/releases/valid-eligible");
    const source = [candidate({ contentId: id, canonicalPath: "/releases/valid-eligible" })];

    const dryRun = await handleDryRun(f.env, id, source);
    assert.equal(dryRun.status, 200);

    const publish = await handlePublish(f.env, id, source);
    assert.equal(publish.status, 200);
    const publishBody = (await publish.json()) as { status: string };
    assert.equal(publishBody.status, "published");

    const verify = await handleVerify(f.env, id, source);
    assert.equal(verify.status, 200);
    const verifyBody = (await verify.json()) as { canonicalPath: string };
    assert.equal(verifyBody.canonicalPath, "/releases/valid-eligible");

    const head = await f.services.publication.getPublished(id);
    assert.ok(head);
  } finally {
    await f.close();
  }
});

test("publication cannot affect another contentId", async () => {
  const f = await fixture();
  try {
    const id = "wp-release:target";
    const bystander = "wp-release:bystander";
    await f.create(id, "/releases/target");
    await f.create(bystander, "/releases/bystander");
    const source = [candidate({ contentId: id, canonicalPath: "/releases/target" })];

    await handlePublish(f.env, id, source);

    const bystanderHead = await f.services.publication.getPublished(bystander);
    assert.equal(bystanderHead, null);
  } finally {
    await f.close();
  }
});

test("rerunning publish on an already-published candidate is idempotent/safe", async () => {
  const f = await fixture();
  try {
    const id = "wp-release:rerun";
    await f.create(id, "/releases/rerun");
    const source = [candidate({ contentId: id, canonicalPath: "/releases/rerun" })];

    const first = await handlePublish(f.env, id, source);
    assert.equal(first.status, 200);

    // A second attempt against the SAME (now-drifted, since draft.version
    // didn't change but a publication head now exists) candidate must fail
    // closed via the "already published" guard, never double-publish or throw.
    const second = await handlePublish(f.env, id, source);
    assert.equal(second.status, 409);
    const secondBody = (await second.json()) as { reason: string };
    assert.match(secondBody.reason, /already exists|already published/i);
  } finally {
    await f.close();
  }
});

// --- media review inspect/confirm: manifest-locked, real assessArticleProduction flow ---

async function createDraftWithNativeImage(
  local: Awaited<ReturnType<typeof withEphemeralLocalD1>>,
  services: ReturnType<typeof createEditorialServices>,
  contentId: string,
  path: string,
) {
  const bytes = new TextEncoder().encode(`fixture-image-bytes:${contentId}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const contentHash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  const mediaId = `native-image:${contentHash}`;
  await local.db
    .prepare(
      `INSERT INTO media_assets
       (media_id, object_key, content_hash, mime_type, byte_size, width, height, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(mediaId, `native/${contentHash}`, contentHash, "image/jpeg", 12345, 800, 600, "fixture", now)
    .run();
  const imageDocument = {
    version: 2 as const,
    blocks: [
      {
        type: "image" as const,
        media: {
          role: "body" as const,
          source: "native" as const,
          mediaId,
          alt: "Imagem de origem WordPress",
          caption: [],
          sourceDimensions: { width: 800, height: 600 },
        },
      },
    ],
  };
  await services.drafts.create({
    contentId,
    kind: "release",
    now,
    document: imageDocument,
    metadata: {
      title: contentId,
      summary: "Resumo verificado",
      organizationRefs: [],
      caseIds: [],
      eventIds: [],
      taxonomyRefs: [],
      byline: { kind: "person", name: "Assinatura editorial" },
    },
  });
  const { reserveDraftCanonicalPath } = await import(
    "../src/server/editorial/persistence/canonical-urls.ts"
  );
  await reserveDraftCanonicalPath(local.db, contentId, path, 1, now);
  return mediaId;
}

test("inspect-media-review is manifest-locked: denies a contentId outside the manifest", async () => {
  const f = await fixture();
  try {
    const response = await handleInspectMediaReview(f.env, "not-in-any-manifest:1", []);
    assert.equal(response.status, 409);
  } finally {
    await f.close();
  }
});

test("confirm-media-review is manifest-locked: denies the Case during the Release phase", async () => {
  const f = await fixture();
  try {
    const source = [
      candidate({
        contentId: "wp-portfolio-case:brasil-road-show",
        contentKind: "case",
        canonicalPath: "/cases/brasil-road-show",
      }),
    ];
    const response = await handleConfirmMediaReview(
      f.env,
      "wp-portfolio-case:brasil-road-show",
      source,
    );
    assert.equal(response.status, 409);
  } finally {
    await f.close();
  }
});

test("inspect-media-review reports BLOCKED for a native image lacking rights/accessibility confirmation", async () => {
  const f = await fixture();
  try {
    const id = "wp-release:needs-media-review";
    await createDraftWithNativeImage(f.local, f.services, id, "/releases/needs-media-review");
    const source = [candidate({ contentId: id, canonicalPath: "/releases/needs-media-review" })];
    const result = await inspectCandidateReadinessDirect(f.env, id);
    assert.equal(result.state, "BLOCKED");
    assert.equal(result.media.length, 1);
    assert.equal(result.media[0]!.rights, "review-required");
    assert.equal(result.media[0]!.accessibility, "review-required");
    void source; // manifest lock exercised via handleInspectMediaReview elsewhere
  } finally {
    await f.close();
  }
});

test("confirm-media-review refuses when the underlying media asset is missing/invalid", async () => {
  const f = await fixture();
  try {
    const id = "wp-release:missing-asset";
    const imageDocument = {
      version: 2 as const,
      blocks: [
        {
          type: "image" as const,
          media: {
            role: "body" as const,
            source: "native" as const,
            mediaId: "native-image:0000000000000000000000000000000000000000000000000000000000000000",
            alt: "Sem asset correspondente",
            caption: [],
            sourceDimensions: { width: 800, height: 600 },
          },
        },
      ],
    };
    await f.services.drafts.create({
      contentId: id,
      kind: "release",
      now,
      document: imageDocument,
      metadata: {
        title: id,
        summary: "Resumo verificado",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
        byline: { kind: "person", name: "Assinatura editorial" },
      },
    });
    const source = [candidate({ contentId: id, canonicalPath: "/releases/missing-asset" })];
    const response = await handleConfirmMediaReview(f.env, id, source);
    assert.equal(response.status, 409);
    const body = (await response.json()) as { reason: string };
    assert.match(body.reason, /source\/delivery/i);
  } finally {
    await f.close();
  }
});

test("confirm-media-review confirms rights+accessibility through the real flow and flips readiness to READY, bumping the draft version", async () => {
  const f = await fixture();
  try {
    const id = "wp-release:media-review-confirmed";
    await createDraftWithNativeImage(f.local, f.services, id, "/releases/media-review-confirmed");
    const source = [
      candidate({ contentId: id, canonicalPath: "/releases/media-review-confirmed" }),
    ];

    const before = await handleInspectMediaReview(f.env, id, source);
    assert.equal(before.status, 200);
    const beforeBody = (await before.json()) as { state: string };
    assert.equal(beforeBody.state, "BLOCKED");

    const confirm = await handleConfirmMediaReview(f.env, id, source);
    assert.equal(confirm.status, 200);
    const confirmBody = (await confirm.json()) as {
      previousVersion: number;
      newVersion: number;
      confirmedTargets: string[];
      readiness: { state: string };
    };
    assert.equal(confirmBody.previousVersion, 1);
    assert.equal(confirmBody.newVersion, 2);
    assert.deepEqual(confirmBody.confirmedTargets, ["body.blocks.0.media"]);
    assert.equal(confirmBody.readiness.state, "READY");

    // Publishing now must use the manifest's ORIGINAL version (1) — a stale
    // manifest row must fail closed on version drift, exactly like any other
    // post-hydration edit. This is why a new manifest/SHA is required before
    // publishing anything that went through media review confirmation.
    const staleDryRun = await handleDryRun(f.env, id, source);
    assert.equal(staleDryRun.status, 409);
    const staleBody = (await staleDryRun.json()) as { reason: string };
    assert.match(staleBody.reason, /version drift/i);
  } finally {
    await f.close();
  }
});

// --- media-normalize.ts: legacy object_key -> native/, then confirm ---

async function createDraftWithLegacyImage(
  local: Awaited<ReturnType<typeof withEphemeralLocalD1>>,
  services: ReturnType<typeof createEditorialServices>,
  bucket: ReturnType<typeof createMemoryR2Bucket>,
  contentId: string,
  path: string,
) {
  const bytes = new TextEncoder().encode(`legacy-image-bytes:${contentId}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const contentHash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  const mediaId = `native-image:${contentHash}`;
  const legacyKey = `wordpress-public-archive/sha256/${contentHash}`;
  bucket.seed(legacyKey, bytes, "image/jpeg");
  await local.db
    .prepare(
      `INSERT INTO media_assets
       (media_id, object_key, content_hash, mime_type, byte_size, width, height, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(mediaId, legacyKey, contentHash, "image/jpeg", bytes.byteLength, 800, 600, "wordpress-hydration-import", now)
    .run();
  const imageDocument = {
    version: 2 as const,
    blocks: [
      {
        type: "image" as const,
        media: {
          role: "body" as const,
          source: "native" as const,
          mediaId,
          alt: "Imagem legada do WordPress",
          caption: [],
          sourceDimensions: { width: 800, height: 600 },
        },
      },
    ],
  };
  await services.drafts.create({
    contentId,
    kind: "release",
    now,
    document: imageDocument,
    metadata: {
      title: contentId,
      summary: "Resumo verificado",
      organizationRefs: [],
      caseIds: [],
      eventIds: [],
      taxonomyRefs: [],
      byline: { kind: "person", name: "Assinatura editorial" },
    },
  });
  const { reserveDraftCanonicalPath } = await import(
    "../src/server/editorial/persistence/canonical-urls.ts"
  );
  await reserveDraftCanonicalPath(local.db, contentId, path, 1, now);
  return { mediaId, contentHash, legacyKey, bytes };
}

/** `distinctCount` distinct legacy media assets, referenced as `distinctCount`
 * body image blocks PLUS a cover that reuses the FIRST body asset's mediaId
 * (so the resulting draft has `distinctCount + 1` media TARGETS but only
 * `distinctCount` distinct mediaIds — exercising the dedup-by-mediaId path). */
async function createDraftWithLegacyImages(
  local: Awaited<ReturnType<typeof withEphemeralLocalD1>>,
  services: ReturnType<typeof createEditorialServices>,
  bucket: ReturnType<typeof createMemoryR2Bucket>,
  contentId: string,
  path: string,
  distinctCount: number,
) {
  const assets: { mediaId: string; contentHash: string; legacyKey: string }[] = [];
  for (let i = 0; i < distinctCount; i++) {
    const bytes = new TextEncoder().encode(`legacy-multi:${contentId}:${i}`);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const contentHash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    const mediaId = `native-image:${contentHash}`;
    const legacyKey = `wordpress-public-archive/sha256/${contentHash}`;
    bucket.seed(legacyKey, bytes, "image/jpeg");
    await local.db
      .prepare(
        `INSERT INTO media_assets
         (media_id, object_key, content_hash, mime_type, byte_size, width, height, uploaded_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(mediaId, legacyKey, contentHash, "image/jpeg", bytes.byteLength, 800, 600, "wordpress-hydration-import", now)
      .run();
    assets.push({ mediaId, contentHash, legacyKey });
  }
  const document = {
    version: 2 as const,
    blocks: assets.map((a) => ({
      type: "image" as const,
      media: {
        role: "body" as const,
        source: "native" as const,
        mediaId: a.mediaId,
        alt: `Imagem legada ${a.mediaId}`,
        caption: [],
        sourceDimensions: { width: 800, height: 600 },
      },
    })),
  };
  await services.drafts.create({
    contentId,
    kind: "release",
    now,
    document,
    metadata: {
      title: contentId,
      summary: "Resumo verificado",
      organizationRefs: [],
      caseIds: [],
      eventIds: [],
      taxonomyRefs: [],
      byline: { kind: "person", name: "Assinatura editorial" },
      // Reuses assets[0]'s mediaId — cover + body.blocks.0.media both point
      // at the SAME asset, on purpose.
      cover: { mediaId: assets[0]!.mediaId, alt: "Cover reaproveitando o primeiro mediaId", sourceDimensions: { width: 800, height: 600 } },
    },
  });
  const { reserveDraftCanonicalPath } = await import(
    "../src/server/editorial/persistence/canonical-urls.ts"
  );
  await reserveDraftCanonicalPath(local.db, contentId, path, 1, now);
  return assets;
}

test("inspect-media-normalization reports legacy-needs-copy for a legacy object_key", async () => {
  const f = await fixture();
  try {
    const id = "wp-post:legacy-1";
    await createDraftWithLegacyImage(f.local, f.services, f.bucket, id, "/releases/legacy-1");
    const source = [candidate({ contentId: id, canonicalPath: "/releases/legacy-1" })];
    const response = await handleInspectMediaNormalization(f.env, id, source);
    assert.equal(response.status, 200);
    const body = (await response.json()) as { media: { status: string }[] };
    assert.equal(body.media.length, 1);
    assert.equal(body.media[0]!.status, "legacy-needs-copy");
  } finally {
    await f.close();
  }
});

test("inspect-media-normalization is manifest-locked: denies a contentId outside the manifest", async () => {
  const f = await fixture();
  try {
    const response = await handleInspectMediaNormalization(f.env, "not-in-any-manifest:1", []);
    assert.equal(response.status, 409);
  } finally {
    await f.close();
  }
});

test("prepare-media-review is manifest-locked: denies the Case during the Release phase", async () => {
  const f = await fixture();
  try {
    const source = [
      candidate({
        contentId: "wp-portfolio-case:brasil-road-show",
        contentKind: "case",
        canonicalPath: "/cases/brasil-road-show",
      }),
    ];
    const response = await handlePrepareMediaReview(f.env, "wp-portfolio-case:brasil-road-show", source);
    assert.equal(response.status, 409);
  } finally {
    await f.close();
  }
});

test("prepare-media-review copies legacy bytes to native/<sha>, preserves the legacy object, and confirms media review end to end", async () => {
  const f = await fixture();
  try {
    const id = "wp-post:legacy-2";
    const { mediaId, contentHash, legacyKey, bytes } = await createDraftWithLegacyImage(
      f.local,
      f.services,
      f.bucket,
      id,
      "/releases/legacy-2",
    );
    const source = [candidate({ contentId: id, canonicalPath: "/releases/legacy-2" })];

    // First request: bounded protocol — copies the ONE legacy asset to R2,
    // reports progress, and deliberately does NOT confirm in this same
    // request (see media-normalize.ts's NormalizeResult doc comment).
    const first = await handlePrepareMediaReview(f.env, id, source);
    assert.equal(first.status, 200);
    const firstBody = (await first.json()) as {
      state: string;
      normalizedThisRequest: number;
      remainingLegacy: number;
    };
    assert.equal(firstBody.state, "MEDIA_PREPARATION_IN_PROGRESS");
    assert.equal(firstBody.normalizedThisRequest, 1);
    assert.equal(firstBody.remainingLegacy, 0);

    // Draft version must NOT have moved yet — no confirmation write happened.
    const draftAfterCopy = await f.services.drafts.get(id);
    assert.equal(draftAfterCopy?.version, 1);

    // Second request: zero legacy assets remain, so THIS request confirms
    // rights/accessibility and reaches READY.
    const second = await handlePrepareMediaReview(f.env, id, source);
    assert.equal(second.status, 200);
    const body = (await second.json()) as {
      state: string;
      legacyNormalized: number;
      alreadyNative: number;
      confirm: { previousVersion: number; newVersion: number; readiness: { state: string } };
    };
    assert.equal(body.state, "READY");
    assert.equal(body.legacyNormalized, 0);
    assert.equal(body.alreadyNative, 1);
    assert.equal(body.confirm.previousVersion, 1);
    assert.equal(body.confirm.newVersion, 2);
    assert.equal(body.confirm.readiness.state, "READY");

    // Native copy exists with the exact same bytes.
    const native = await f.bucket.get(`native/${contentHash}`);
    assert.ok(native);
    const nativeBytes = new Uint8Array(await new Response(native!.body).arrayBuffer());
    assert.deepEqual(nativeBytes, bytes);

    // Legacy object was NEVER deleted.
    const legacy = await f.bucket.get(legacyKey);
    assert.ok(legacy);

    const assetRow = await f.local.db
      .prepare("SELECT object_key FROM media_assets WHERE media_id = ?")
      .bind(mediaId)
      .first<{ object_key: string }>();
    assert.equal(assetRow?.object_key, `native/${contentHash}`);

    // No publication head was created by this operation.
    const head = await f.services.publication.getPublished(id);
    assert.equal(head, null);
  } finally {
    await f.close();
  }
});

test("cover and a body block sharing the same mediaId are normalized ONCE, not twice", async () => {
  const f = await fixture();
  try {
    const id = "wp-post:shared-mediaid";
    // distinctCount=1: one legacy asset, referenced by BOTH the cover and
    // the single body block (see createDraftWithLegacyImages's doc comment).
    const assets = await createDraftWithLegacyImages(f.local, f.services, f.bucket, id, "/releases/shared-mediaid", 1);
    const source = [candidate({ contentId: id, canonicalPath: "/releases/shared-mediaid" })];

    const first = await handlePrepareMediaReview(f.env, id, source);
    assert.equal(first.status, 200);
    const firstBody = (await first.json()) as {
      state: string;
      normalizedThisRequest: number;
      remainingLegacy: number;
      media: { target: string; mediaId: string; action: string }[];
    };
    assert.equal(firstBody.state, "MEDIA_PREPARATION_IN_PROGRESS");
    assert.equal(firstBody.normalizedThisRequest, 1);
    assert.equal(firstBody.remainingLegacy, 0); // only ONE distinct mediaId, now none legacy left
    // Both targets (cover + body block) report the copy, but only ONE put() happened.
    assert.equal(firstBody.media.length, 2);
    assert.ok(firstBody.media.every((m) => m.mediaId === assets[0]!.mediaId));
    const nativeKey = `native/${assets[0]!.contentHash}`;
    assert.equal(f.bucket.putCalls.filter((c) => c.key === nativeKey).length, 1);

    const second = await handlePrepareMediaReview(f.env, id, source);
    assert.equal(second.status, 200);
    const secondBody = (await second.json()) as { state: string; alreadyNative: number; confirm: { newVersion: number } };
    assert.equal(secondBody.state, "READY");
    assert.equal(secondBody.alreadyNative, 1); // 1 DISTINCT mediaId, not 2 targets
    assert.equal(secondBody.confirm.newVersion, 2);

    // put() was never called a second time for the same key.
    assert.equal(f.bucket.putCalls.filter((c) => c.key === nativeKey).length, 1);
  } finally {
    await f.close();
  }
});

test("a Release with 5 distinct legacy media IDs requires multiple bounded requests: each copies at most 1 asset, the last copy never confirms in the same request, and version only bumps at final confirmation", async () => {
  const f = await fixture();
  try {
    const id = "wp-post:five-legacy";
    // distinctCount=5, plus the cover reuses assets[0] — 6 targets, 5 distinct mediaIds.
    const assets = await createDraftWithLegacyImages(f.local, f.services, f.bucket, id, "/releases/five-legacy", 5);
    const source = [candidate({ contentId: id, canonicalPath: "/releases/five-legacy" })];

    const seenCopiedMediaIds = new Set<string>();
    for (let i = 0; i < 5; i++) {
      const response = await handlePrepareMediaReview(f.env, id, source);
      assert.equal(response.status, 200);
      const body = (await response.json()) as {
        state: string;
        normalizedThisRequest: number;
        remainingLegacy: number;
        media: { mediaId: string; action: string }[];
      };
      assert.equal(body.state, "MEDIA_PREPARATION_IN_PROGRESS", `expected in-progress on request #${i + 1}`);
      assert.equal(body.normalizedThisRequest, 1, `expected exactly 1 copy on request #${i + 1}`);
      assert.equal(body.remainingLegacy, 4 - i, `expected remainingLegacy=${4 - i} after request #${i + 1}`);

      // The number of TARGETS marked copied can be >1 (e.g. cover + a body
      // block sharing the same mediaId), but the number of DISTINCT
      // mediaIds copied must be exactly 1 per request — that's the actual
      // bound being enforced (one R2 put() per request).
      const copiedThisRequest = body.media.filter((m) => m.action === "copied-legacy-to-native");
      const distinctCopiedMediaIds = new Set(copiedThisRequest.map((m) => m.mediaId));
      assert.equal(distinctCopiedMediaIds.size, 1, `expected exactly 1 distinct mediaId copied on request #${i + 1}`);
      const mediaId = [...distinctCopiedMediaIds][0]!;
      assert.ok(!seenCopiedMediaIds.has(mediaId), `mediaId ${mediaId} was copied more than once`);
      seenCopiedMediaIds.add(mediaId);

      // Draft version must not have moved — no confirmation write yet, even
      // on the request that copied the LAST remaining legacy asset.
      const draft = await f.services.drafts.get(id);
      assert.equal(draft?.version, 1, `draft version must stay 1 after request #${i + 1}`);
    }
    assert.equal(seenCopiedMediaIds.size, 5);
    assert.deepEqual(seenCopiedMediaIds, new Set(assets.map((a) => a.mediaId)));

    // Every distinct mediaId's key was put() exactly once across the whole sequence.
    for (const asset of assets) {
      const key = `native/${asset.contentHash}`;
      assert.equal(f.bucket.putCalls.filter((c) => c.key === key).length, 1, `put() for ${key} must have happened exactly once`);
    }

    // The 6th request: zero legacy remain — THIS request confirms and reaches READY.
    const final = await handlePrepareMediaReview(f.env, id, source);
    assert.equal(final.status, 200);
    const finalBody = (await final.json()) as { state: string; alreadyNative: number; confirm: { previousVersion: number; newVersion: number; readiness: { state: string } } };
    assert.equal(finalBody.state, "READY");
    assert.equal(finalBody.alreadyNative, 5);
    assert.equal(finalBody.confirm.previousVersion, 1);
    assert.equal(finalBody.confirm.newVersion, 2); // version bumps by exactly +1, only here
    assert.equal(finalBody.confirm.readiness.state, "READY");

    const draftFinal = await f.services.drafts.get(id);
    assert.equal(draftFinal?.version, 2);

    const head = await f.services.publication.getPublished(id);
    assert.equal(head, null);
  } finally {
    await f.close();
  }
});

test("a 503 lost response AFTER the CAS landed: the next call sees that mediaId as already-native and does not re-copy it", async () => {
  const f = await fixture();
  try {
    const id = "wp-post:cas-then-lost-response";
    const { mediaId, contentHash } = await createDraftWithLegacyImage(f.local, f.services, f.bucket, id, "/releases/cas-then-lost-response");

    const { normalizeAndConfirmMediaReview } = await import(
      "../tools/publication-batch/one-shot/media-normalize.ts"
    );
    // Simulates the real production scenario: the write succeeded (R2 put +
    // D1 CAS both landed) but the HTTP response back to the operator was
    // lost to a 503/1102 — the underlying operation itself is unaffected;
    // only the caller never saw the result. Calling again must find the
    // asset already native and do no R2 work for it a second time.
    const first = await normalizeAndConfirmMediaReview(f.env.EDITORIAL_DB, f.env.EDITORIAL_MEDIA, id, MEDIA_REVIEW_ACTOR);
    assert.ok(first.ok);
    if (first.ok) assert.equal(first.state, "MEDIA_PREPARATION_IN_PROGRESS");

    const nativeKey = `native/${contentHash}`;
    assert.equal(f.bucket.putCalls.filter((c) => c.key === nativeKey).length, 1);

    const second = await normalizeAndConfirmMediaReview(f.env.EDITORIAL_DB, f.env.EDITORIAL_MEDIA, id, MEDIA_REVIEW_ACTOR);
    assert.ok(second.ok);
    if (second.ok) assert.equal(second.state, "READY");

    // Still exactly ONE put() for that key across both calls.
    assert.equal(f.bucket.putCalls.filter((c) => c.key === nativeKey).length, 1);

    const assetRow = await f.local.db
      .prepare("SELECT object_key FROM media_assets WHERE media_id = ?")
      .bind(mediaId)
      .first<{ object_key: string }>();
    assert.equal(assetRow?.object_key, nativeKey);
  } finally {
    await f.close();
  }
});

test("prepare-media-review streams the legacy object straight to R2.put(): the body passed is a ReadableStream, never a buffered ArrayBuffer/Blob/string, and the expected sha256 is sent to put()", async () => {
  const f = await fixture();
  try {
    const id = "wp-post:streaming-proof";
    const { contentHash } = await createDraftWithLegacyImage(f.local, f.services, f.bucket, id, "/releases/streaming-proof");
    const source = [candidate({ contentId: id, canonicalPath: "/releases/streaming-proof" })];

    const response = await handlePrepareMediaReview(f.env, id, source);
    assert.equal(response.status, 200);

    const nativeKey = `native/${contentHash}`;
    const putCall = f.bucket.putCalls.find((c) => c.key === nativeKey);
    assert.ok(putCall, "expected a put() call for the native key");
    assert.equal(putCall!.wasStream, true, "the value passed to put() must be the ReadableStream from get(), not buffered bytes");
    assert.equal(putCall!.sha256, contentHash, "the expected sha256 must be sent to R2's put() sha256 option");
  } finally {
    await f.close();
  }
});

test("prepare-media-review fails closed on a legacy object size mismatch against media_assets.byte_size", async () => {
  const f = await fixture();
  try {
    const id = "wp-post:size-mismatch";
    const { legacyKey } = await createDraftWithLegacyImage(f.local, f.services, f.bucket, id, "/releases/size-mismatch");
    // Same-prefix bytes, but a different (shorter) length than what
    // media_assets.byte_size records — must fail BEFORE any put() attempt.
    f.bucket.seed(legacyKey, new TextEncoder().encode("short"), "image/jpeg");
    const source = [candidate({ contentId: id, canonicalPath: "/releases/size-mismatch" })];

    const response = await handlePrepareMediaReview(f.env, id, source);
    assert.equal(response.status, 409);
    const body = (await response.json()) as { reason: string };
    assert.match(body.reason, /size mismatch/i);

    // No put() was attempted at all for this contentId.
    assert.equal(f.bucket.putCalls.filter((c) => c.key.startsWith("native/")).length, 0);
    const assetRow = await f.local.db
      .prepare("SELECT object_key FROM media_assets WHERE object_key = ?")
      .bind(legacyKey)
      .first();
    assert.ok(assetRow);
  } finally {
    await f.close();
  }
});

test("prepare-media-review resuming an interrupted batch: manifest v1/live v2 caused by our own prior call is a 200 idempotent no-op", async () => {
  const f = await fixture();
  try {
    const id = "wp-post:already-confirmed";
    await createDraftWithNativeImage(f.local, f.services, id, "/releases/already-confirmed");
    const source = [candidate({ contentId: id, canonicalPath: "/releases/already-confirmed" })];

    const first = await handlePrepareMediaReview(f.env, id, source);
    assert.equal(first.status, 200);
    const firstBody = (await first.json()) as { confirm: { newVersion: number } };
    assert.equal(firstBody.confirm.newVersion, 2);

    // Re-running against the SAME stale manifest row (still says
    // currentDraftVersion: 1, live is now 2) must succeed as an idempotent
    // no-op — this is exactly what resuming an interrupted batch looks like.
    const second = await handlePrepareMediaReview(f.env, id, source);
    assert.equal(second.status, 200);
    const secondBody = (await second.json()) as {
      ok: boolean;
      alreadyPrepared: boolean;
      legacyNormalized: number;
      confirmedTargets: string[];
      previousVersion: number;
      currentVersion: number;
      readiness: { state: string };
    };
    assert.equal(secondBody.ok, true);
    assert.equal(secondBody.alreadyPrepared, true);
    assert.equal(secondBody.legacyNormalized, 0);
    assert.deepEqual(secondBody.confirmedTargets, ["body.blocks.0.media"]);
    assert.equal(secondBody.previousVersion, 1);
    assert.equal(secondBody.currentVersion, 2);
    assert.equal(secondBody.readiness.state, "READY");

    // And repeating it again (still the same stale manifest row) keeps
    // returning 200 without ever bumping the draft version further.
    const third = await handlePrepareMediaReview(f.env, id, source);
    assert.equal(third.status, 200);
    const draft = await f.services.drafts.get(id);
    assert.equal(draft?.version, 2);
  } finally {
    await f.close();
  }
});

const MEDIA_REVIEW_ACTOR = "migration-publication-user-confirmed";

/** Directly inserts a valid media_review_confirmations row for `usage`, as
 * if a prior prepare-media-review had already run — without going through
 * the real flow, so tests can isolate exactly one subsequent version bump. */
async function insertValidConfirmation(
  local: Awaited<ReturnType<typeof withEphemeralLocalD1>>,
  contentId: string,
  usage: { target: string; mediaId: string; alt: string | null; sourceDimensions: { width: number; height: number } | null },
) {
  const { mediaReviewFingerprints } = await import("../src/server/editorial/media-review.ts");
  const fingerprints = await mediaReviewFingerprints(usage);
  await local.db
    .prepare(
      `INSERT INTO media_review_confirmations
       (content_id, target, media_id, rights_fingerprint, rights_confirmed_by, rights_confirmed_at,
        accessibility_fingerprint, accessibility_confirmed_by, accessibility_confirmed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      contentId,
      usage.target,
      usage.mediaId,
      fingerprints.rights,
      MEDIA_REVIEW_ACTOR,
      now,
      fingerprints.accessibility,
      MEDIA_REVIEW_ACTOR,
      now,
    )
    .run();
}

test("prepare-media-review refuses (409) idempotency when the live title diverged from the manifest, despite an exact +1 version delta", async () => {
  const f = await fixture();
  try {
    const id = "wp-post:title-drift";
    const mediaId = await createDraftWithNativeImage(f.local, f.services, id, "/releases/title-drift");
    const source = [candidate({ contentId: id, canonicalPath: "/releases/title-drift", title: id })];

    await insertValidConfirmation(f.local, id, {
      target: "body.blocks.0.media",
      mediaId,
      alt: "Imagem de origem WordPress",
      sourceDimensions: { width: 800, height: 600 },
    });

    // ONE real, unrelated admin edit — changes only the title, via a plain
    // drafts.save(), never touching media_review_confirmations. This is the
    // exact same version delta (+1) a genuine prepare-media-review would
    // have produced, so only the title check can catch it.
    const current = await f.services.drafts.get(id);
    await f.services.drafts.save({
      contentId: id,
      expectedVersion: current!.version,
      now,
      document: current!.document,
      metadata: { ...current!.metadata, title: "Título editado por um humano" },
    });

    const response = await handlePrepareMediaReview(f.env, id, source);
    assert.equal(response.status, 409);
    const body = (await response.json()) as { reason: string };
    assert.match(body.reason, /Title differs/i);
  } finally {
    await f.close();
  }
});

test("prepare-media-review refuses (409) idempotency when the image alt changed after confirmation, despite an exact +1 version delta", async () => {
  const f = await fixture();
  try {
    const id = "wp-post:alt-drift";
    const mediaId = await createDraftWithNativeImage(f.local, f.services, id, "/releases/alt-drift");
    const source = [candidate({ contentId: id, canonicalPath: "/releases/alt-drift" })];

    await insertValidConfirmation(f.local, id, {
      target: "body.blocks.0.media",
      mediaId,
      alt: "Imagem de origem WordPress",
      sourceDimensions: { width: 800, height: 600 },
    });

    // ONE real, unrelated admin edit — changes only the image's alt text
    // (same mediaId, same target/position), via a plain drafts.save() that
    // never touches media_review_confirmations. The stored confirmation's
    // fingerprints were computed for the OLD alt, so they no longer match.
    const current = await f.services.drafts.get(id);
    const editedDocument = {
      version: 2 as const,
      blocks: [
        {
          type: "image" as const,
          media: {
            role: "body" as const,
            source: "native" as const,
            mediaId,
            alt: "Texto alternativo alterado por um humano",
            caption: [],
            sourceDimensions: { width: 800, height: 600 },
          },
        },
      ],
    };
    await f.services.drafts.save({
      contentId: id,
      expectedVersion: current!.version,
      now,
      document: editedDocument,
      metadata: current!.metadata,
    });

    const response = await handlePrepareMediaReview(f.env, id, source);
    assert.equal(response.status, 409);
    const body = (await response.json()) as { reason: string };
    assert.match(body.reason, /not confirmed, by our own actor, with the CURRENT fingerprints/i);
  } finally {
    await f.close();
  }
});

test("prepare-media-review refuses (409) idempotency when a confirmation is missing/stale for a current target, despite an exact +1 version delta", async () => {
  const f = await fixture();
  try {
    const id = "wp-post:stale-confirmation";
    await createDraftWithNativeImage(f.local, f.services, id, "/releases/stale-confirmation");
    const source = [candidate({ contentId: id, canonicalPath: "/releases/stale-confirmation" })];
    // Deliberately never insert a confirmation row.

    // ONE unrelated edit (summary only, never touching media) to produce the
    // exact same +1 version delta a genuine prepare-media-review would.
    const current = await f.services.drafts.get(id);
    await f.services.drafts.save({
      contentId: id,
      expectedVersion: current!.version,
      now,
      document: current!.document,
      metadata: { ...current!.metadata, summary: "Resumo atualizado sem revisão de mídia" },
    });

    const response = await handlePrepareMediaReview(f.env, id, source);
    assert.equal(response.status, 409);
    const body = (await response.json()) as { reason: string };
    assert.match(body.reason, /not confirmed/i);
  } finally {
    await f.close();
  }
});

test("prepare-media-review idempotency for a no-media candidate: version drift from an unrelated edit that preserved title/path is a 200 no-op", async () => {
  const f = await fixture();
  try {
    const id = "wp-release:no-media-drift";
    await f.create(id, "/releases/no-media-drift");
    const source = [candidate({ contentId: id, canonicalPath: "/releases/no-media-drift", title: id })];

    // Bump the version via an ordinary save that changes nothing meaningful
    // (title/path preserved) — there is no media to confirm either way, so
    // this must still resolve as an idempotent no-op, not a drift refusal.
    const current = await f.services.drafts.get(id);
    await f.services.drafts.save({
      contentId: id,
      expectedVersion: current!.version,
      now,
      document: current!.document,
      metadata: current!.metadata,
    });

    const response = await handlePrepareMediaReview(f.env, id, source);
    assert.equal(response.status, 200);
    const body = (await response.json()) as { ok: boolean; alreadyPrepared: boolean; confirmedTargets: string[] };
    assert.equal(body.ok, true);
    assert.equal(body.alreadyPrepared, true);
    assert.deepEqual(body.confirmedTargets, []);
  } finally {
    await f.close();
  }
});

test("prepare-media-review keeps refusing (409) when a publication head exists, even with a matching version delta", async () => {
  const f = await fixture();
  try {
    const id = "wp-post:published-after-prepare";
    await createDraftWithNativeImage(f.local, f.services, id, "/releases/published-after-prepare");
    const source = [candidate({ contentId: id, canonicalPath: "/releases/published-after-prepare" })];

    const first = await handlePrepareMediaReview(f.env, id, source);
    assert.equal(first.status, 200);
    const firstBody = (await first.json()) as { confirm: { newVersion: number } };

    const { publishSavedDraft } = await import(
      "../src/server/editorial/persistence/lifecycle.ts"
    );
    const publish = await publishSavedDraft(
      f.env.EDITORIAL_DB,
      id,
      firstBody.confirm.newVersion,
      "test-setup",
      now,
    );
    assert.equal(publish.ok, true);

    const second = await handlePrepareMediaReview(f.env, id, source);
    assert.equal(second.status, 409);
  } finally {
    await f.close();
  }
});

test("prepare-media-review fails closed on SHA-256 mismatch (legacy bytes don't match the claimed hash)", async () => {
  const f = await fixture();
  try {
    const id = "wp-post:sha-mismatch";
    const { legacyKey } = await createDraftWithLegacyImage(f.local, f.services, f.bucket, id, "/releases/sha-mismatch");
    // Corrupt ONE byte of the legacy object in R2 — same length (so the
    // size check still passes) but different content, so only R2's own
    // streamed sha256 integrity check (never a local digest) can catch it.
    const corrupted = new TextEncoder().encode(`legacy-image-bytes:${id}`);
    corrupted[corrupted.length - 1] = (corrupted[corrupted.length - 1]! + 1) % 256;
    f.bucket.seed(legacyKey, corrupted, "image/jpeg");
    const source = [candidate({ contentId: id, canonicalPath: "/releases/sha-mismatch" })];

    const response = await handlePrepareMediaReview(f.env, id, source);
    assert.equal(response.status, 409);
    const body = (await response.json()) as { reason: string };
    assert.match(body.reason, /R2 put failed/i);
    assert.match(body.reason, /checksum mismatch/i);

    // Proves the rejection came from R2's own streamed sha256 verification
    // (the `sha256` option on put()), not a local digest computed by the
    // Worker.
    const failedPut = f.bucket.putCalls.find((c) => c.key === `native/${legacyKey.slice("wordpress-public-archive/sha256/".length)}`);
    assert.ok(failedPut);
    assert.equal(failedPut!.wasStream, true);
    assert.ok(failedPut!.sha256);

    // Nothing was written: object_key must still be the legacy key.
    const assetRow = await f.local.db
      .prepare("SELECT object_key FROM media_assets WHERE object_key = ?")
      .bind(legacyKey)
      .first();
    assert.ok(assetRow);
  } finally {
    await f.close();
  }
});

test("prepare-media-review fails closed when the legacy R2 object is missing", async () => {
  const f = await fixture();
  try {
    const id = "wp-post:legacy-missing";
    const bytes = new TextEncoder().encode(`missing-legacy:${id}`);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const contentHash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    const mediaId = `native-image:${contentHash}`;
    const legacyKey = `wordpress-public-archive/sha256/${contentHash}`;
    // Deliberately never seed the bucket — the legacy object simply doesn't exist.
    await f.local.db
      .prepare(
        `INSERT INTO media_assets
         (media_id, object_key, content_hash, mime_type, byte_size, width, height, uploaded_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(mediaId, legacyKey, contentHash, "image/jpeg", bytes.byteLength, 800, 600, "wordpress-hydration-import", now)
      .run();
    await f.services.drafts.create({
      contentId: id,
      kind: "release",
      now,
      document: {
        version: 2,
        blocks: [
          {
            type: "image",
            media: {
              role: "body",
              source: "native",
              mediaId,
              alt: "Sem objeto legado",
              caption: [],
              sourceDimensions: { width: 800, height: 600 },
            },
          },
        ],
      },
      metadata: {
        title: id,
        summary: "Resumo verificado",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
        byline: { kind: "person", name: "Assinatura editorial" },
      },
    });
    const { reserveDraftCanonicalPath } = await import(
      "../src/server/editorial/persistence/canonical-urls.ts"
    );
    await reserveDraftCanonicalPath(f.local.db, id, "/releases/legacy-missing", 1, now);
    const source = [candidate({ contentId: id, canonicalPath: "/releases/legacy-missing" })];

    const response = await handlePrepareMediaReview(f.env, id, source);
    assert.equal(response.status, 409);
    const body = (await response.json()) as { reason: string };
    assert.match(body.reason, /Legacy R2 object missing/i);
  } finally {
    await f.close();
  }
});

test("prepare-media-review on a Release with zero native media usages is a successful no-op, not an error", async () => {
  const f = await fixture();
  try {
    const id = "wp-release:no-media";
    await f.create(id, "/releases/no-media");
    const source = [candidate({ contentId: id, canonicalPath: "/releases/no-media" })];

    const response = await handlePrepareMediaReview(f.env, id, source);
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      ok: boolean;
      media: unknown[];
      legacyNormalized: number;
      alreadyNative: number;
      confirm: { changed: boolean; reason: string; readiness: { state: string } };
    };
    assert.equal(body.ok, true);
    assert.deepEqual(body.media, []);
    assert.equal(body.legacyNormalized, 0);
    assert.equal(body.alreadyNative, 0);
    assert.equal(body.confirm.changed, false);
    assert.equal(body.confirm.reason, "no-media");
    assert.equal(body.confirm.readiness.state, "READY");

    // Draft version never bumped.
    const draft = await f.services.drafts.get(id);
    assert.equal(draft?.version, 1);

    // No media_review_confirmations rows were written.
    const { listMediaReviewConfirmations } = await import(
      "../src/server/editorial/persistence/media-review-confirmations.ts"
    );
    const confirmations = await listMediaReviewConfirmations(f.local.db, id);
    assert.deepEqual(confirmations, []);

    // No publication head was created.
    const head = await f.services.publication.getPublished(id);
    assert.equal(head, null);
  } finally {
    await f.close();
  }
});

test("prepare-media-review is manifest-locked: denies a contentId outside the manifest before touching R2/D1", async () => {
  const f = await fixture();
  try {
    const response = await handlePrepareMediaReview(f.env, "not-in-any-manifest:1", []);
    assert.equal(response.status, 409);
  } finally {
    await f.close();
  }
});

async function inspectCandidateReadinessDirect(env: Env, contentId: string) {
  const { inspectCandidateReadiness } = await import(
    "../tools/publication-batch/one-shot/media-review-confirm.ts"
  );
  const result = await inspectCandidateReadiness(env.EDITORIAL_DB, contentId);
  if (!result.ok) throw new Error(result.reason);
  return result;
}
