/**
 * SINGLE-USE, HARD-SCOPED follow-up for exactly `wp-post:14753`.
 *
 * The prior title/canonical-path repair (fix-14753-slug.ts, now retired from
 * routing) changed `metadata.cover.alt` as part of its single save. Because
 * accessibility confirmations are fingerprinted on (target, mediaId, alt),
 * that alt change made the existing `article.cover` accessibility
 * confirmation fingerprint-stale — source/delivery/rights remained `ready`
 * (rights is fingerprinted without alt), only accessibility reverted to
 * `review-required`. This performs exactly ONE official
 * `saveArticleDraftWithMediaReview()` call reconfirming ONLY that target's
 * accessibility against the CURRENT (already-clean) alt — rights is carried
 * forward unchanged via the same idempotent-preservation logic the real
 * admin save path and confirmMediaReview() already use, never blindly
 * re-signed. No title/summary/body/canonical path/mediaId is touched.
 *
 * Every identifying value below is hard-coded. There is no contentId
 * accepted from the request. This module is unusable for any other content.
 */
import { getArticleDraft, saveArticleDraftWithMediaReview } from "../../../src/server/editorial/persistence/article-drafts.ts";
import { getCanonicalPath } from "../../../src/server/editorial/persistence/canonical-urls.ts";
import { getPublishedArticle } from "../../../src/server/editorial/persistence/publication.ts";
import { getMediaAssets } from "../../../src/server/editorial/persistence/media-assets.ts";
import { listMediaReviewConfirmations } from "../../../src/server/editorial/persistence/media-review-confirmations.ts";
import { mediaAssetMatchesUsage, mediaReviewFingerprints } from "../../../src/server/editorial/media-review.ts";
import { articleNativeMediaUsages } from "../../../src/content/article-media.ts";
import type { Env } from "./worker.ts";
import { inspectCandidateReadiness } from "./media-review-confirm.ts";

const TARGET_CONTENT_ID = "wp-post:14753";
const EXPECTED_VERSION = 4;
const CLEAN_TITLE = "ZF Aftermarket lança novo servo embreagem para modelos Volkswagen de 08 a 13 toneladas";
const CLEAN_PATH =
  "/releases/zf-aftermarket-lanca-novo-servo-embreagem-para-modelos-volkswagen-de-08-a-13-toneladas";
const EXPECTED_MEDIA_ID = "native-image:4c9120b87415d6c4e571c55ce08bf5e8e817a9d873738946c354f553a278ce61";
const TARGET = "article.cover" as const;
const ACTOR = "publication-batch:one-shot:fix-14753-accessibility";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "private, no-store" },
  });
}

function fail(reason: string) {
  return jsonResponse({ ok: false, contentId: TARGET_CONTENT_ID, reason }, 409);
}

/** Zero writes on any path except the single expected happy path. */
export async function handleFix14753Accessibility(env: Env): Promise<Response> {
  const db = env.EDITORIAL_DB;

  const head = await getPublishedArticle(db, TARGET_CONTENT_ID);
  if (head) return fail("A publication head already exists — refusing to touch published content.");

  const draft = await getArticleDraft(db, TARGET_CONTENT_ID);
  if (!draft || draft.trashedAt !== null)
    return fail("No live, non-trashed draft found for wp-post:14753.");

  const currentPath = await getCanonicalPath(db, TARGET_CONTENT_ID);

  // Idempotence: if a prior successful call already landed, verify and
  // report success with zero writes. Version alone is not sufficient proof
  // (an unrelated save could coincidentally land on v5) — require the
  // content to still match the expected post-slug-repair shape AND
  // readiness to actually be READY.
  if (
    draft.version === EXPECTED_VERSION + 1 &&
    draft.metadata.title === CLEAN_TITLE &&
    draft.metadata.cover?.alt === CLEAN_TITLE &&
    draft.metadata.cover?.mediaId === EXPECTED_MEDIA_ID &&
    currentPath === CLEAN_PATH
  ) {
    const readiness = await inspectCandidateReadiness(db, TARGET_CONTENT_ID);
    if (readiness.ok && readiness.state === "READY") {
      return jsonResponse({
        ok: true,
        contentId: TARGET_CONTENT_ID,
        alreadyFixed: true,
        version: draft.version,
        readiness,
      });
    }
  }

  if (draft.version !== EXPECTED_VERSION)
    return fail(`Version mismatch: live=${draft.version} expected=${EXPECTED_VERSION}.`);
  if (draft.metadata.title !== CLEAN_TITLE)
    return fail(`Title mismatch: live=${JSON.stringify(draft.metadata.title)}.`);
  if (draft.metadata.cover?.alt !== CLEAN_TITLE)
    return fail(`Cover alt mismatch: live=${JSON.stringify(draft.metadata.cover?.alt)}.`);
  if (draft.metadata.cover?.mediaId !== EXPECTED_MEDIA_ID)
    return fail(`Cover mediaId mismatch: live=${JSON.stringify(draft.metadata.cover?.mediaId)}.`);
  if (currentPath !== CLEAN_PATH)
    return fail(`Canonical path mismatch: live=${JSON.stringify(currentPath)}.`);
  if (!/^\/releases\/[a-z0-9-]+\/?$/.test(currentPath))
    return fail(`Canonical path does not satisfy the publish address guard: ${currentPath}.`);

  const usages = articleNativeMediaUsages({ cover: draft.metadata.cover, document: draft.document });
  const targetUsage = usages.find((u) => u.target === TARGET);
  if (!targetUsage) return fail(`No native media usage resolved for ${TARGET}.`);
  if (targetUsage.mediaId !== EXPECTED_MEDIA_ID)
    return fail(`Usage mediaId mismatch for ${TARGET}: ${targetUsage.mediaId}.`);

  const assets = await getMediaAssets(db, usages.map((u) => u.mediaId));
  const assetById = new Map(assets.map((a) => [a.mediaId, a]));
  const targetAsset = assetById.get(EXPECTED_MEDIA_ID);
  if (!mediaAssetMatchesUsage(targetAsset, targetUsage))
    return fail(`Media asset for ${TARGET} does not currently match usage (source/delivery not ready) — refusing.`);

  const existingConfirmations = await listMediaReviewConfirmations(db, TARGET_CONTENT_ID);
  const existingByTarget = new Map(existingConfirmations.map((c) => [c.target, c]));
  const targetPrevious = existingByTarget.get(TARGET);
  const targetFingerprints = await mediaReviewFingerprints(targetUsage);
  if (!targetPrevious || targetPrevious.mediaId !== EXPECTED_MEDIA_ID)
    return fail(`No existing confirmation row found for ${TARGET} to compare against.`);
  const rightsAlreadyValid =
    targetPrevious.rightsFingerprint === targetFingerprints.rights &&
    !!targetPrevious.rightsConfirmedBy &&
    !!targetPrevious.rightsConfirmedAt;
  if (!rightsAlreadyValid)
    return fail(`Rights gate for ${TARGET} is not currently valid — refusing (expected already-ready rights).`);
  const accessibilityAlreadyValid =
    targetPrevious.accessibilityFingerprint === targetFingerprints.accessibility &&
    !!targetPrevious.accessibilityConfirmedBy &&
    !!targetPrevious.accessibilityConfirmedAt;
  if (accessibilityAlreadyValid)
    return fail(`Accessibility for ${TARGET} is already valid — nothing to reconfirm (unexpected state).`);

  const now = new Date().toISOString();

  // Exactly one official save — confirmations only. Every usage's
  // confirmation is carried through: rights (and, for any other target,
  // accessibility too) preserved verbatim wherever its fingerprint already
  // matches; ONLY this target's accessibility is freshly (re)signed.
  const confirmations = await Promise.all(
    usages.map(async (usage) => {
      const fingerprints = await mediaReviewFingerprints(usage);
      const previous = existingByTarget.get(usage.target);
      const keepRights =
        previous?.mediaId === usage.mediaId &&
        previous.rightsFingerprint === fingerprints.rights &&
        !!previous.rightsConfirmedBy &&
        !!previous.rightsConfirmedAt;
      const keepAccessibility =
        usage.target !== TARGET &&
        previous?.mediaId === usage.mediaId &&
        previous.accessibilityFingerprint === fingerprints.accessibility &&
        !!previous.accessibilityConfirmedBy &&
        !!previous.accessibilityConfirmedAt;
      return {
        target: usage.target,
        mediaId: usage.mediaId,
        rightsFingerprint: fingerprints.rights,
        rightsConfirmedBy: keepRights ? previous!.rightsConfirmedBy : ACTOR,
        rightsConfirmedAt: keepRights ? previous!.rightsConfirmedAt : now,
        accessibilityFingerprint: fingerprints.accessibility,
        accessibilityConfirmedBy: keepAccessibility ? previous!.accessibilityConfirmedBy : ACTOR,
        accessibilityConfirmedAt: keepAccessibility ? previous!.accessibilityConfirmedAt : now,
      };
    }),
  );

  const saveResult = await saveArticleDraftWithMediaReview(db, {
    contentId: TARGET_CONTENT_ID,
    expectedVersion: EXPECTED_VERSION,
    metadata: draft.metadata,
    document: draft.document,
    now,
    confirmations,
    requiredPublishedCases: [],
  });
  if (!saveResult.ok)
    return fail(
      saveResult.reason === "not-found"
        ? "Draft disappeared mid-write."
        : `Stale version at write time: currentVersion=${saveResult.currentVersion}.`,
    );

  const afterDraft = await getArticleDraft(db, TARGET_CONTENT_ID);
  const onlyConfirmationChanged =
    afterDraft !== null &&
    JSON.stringify(afterDraft.metadata) === JSON.stringify(draft.metadata) &&
    JSON.stringify(afterDraft.document) === JSON.stringify(draft.document);

  const readiness = await inspectCandidateReadiness(db, TARGET_CONTENT_ID);
  const nowReady = readiness.ok && readiness.state === "READY";

  return jsonResponse({
    ok: true,
    contentId: TARGET_CONTENT_ID,
    previousVersion: EXPECTED_VERSION,
    newVersion: afterDraft?.version ?? null,
    confirmedTarget: TARGET,
    onlyConfirmationChanged,
    readiness: readiness.ok ? readiness.state : "inspection-failed",
    blockers: readiness.ok ? readiness.blockers : [],
    media: readiness.ok ? readiness.media : [],
    nowReady,
  });
}
