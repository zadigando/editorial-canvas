/**
 * SINGLE-USE, HARD-SCOPED remediation for exactly `wp-post:12584`.
 *
 * This article's linked body image (block index 7) has an empty `alt`,
 * which `assessArticleReadiness` (src/content/article-readiness.ts) always
 * flags as ACCESSIBILITY_REVIEW_REQUIRED for a linked image, regardless of
 * any existing media-review confirmation. Every other readiness gate for
 * this candidate is already READY. The fix is exactly one field: setting
 * that block's `alt` to the approved text below, through the same official
 * `saveArticleDraftWithMediaReview()` the admin editor's media-review save
 * path uses — never a handwritten SQL update.
 *
 * Every identifying value below is hard-coded. There is no contentId, alt
 * text, block index or media identity accepted from the request. This
 * module is unusable for any other content or any other edit.
 */
import { getArticleDraft } from "../../../src/server/editorial/persistence/article-drafts.ts";
import { saveArticleDraftWithMediaReview } from "../../../src/server/editorial/persistence/article-drafts.ts";
import { getCanonicalPath } from "../../../src/server/editorial/persistence/canonical-urls.ts";
import { getPublishedArticle } from "../../../src/server/editorial/persistence/publication.ts";
import { getMediaAssets } from "../../../src/server/editorial/persistence/media-assets.ts";
import { listMediaReviewConfirmations } from "../../../src/server/editorial/persistence/media-review-confirmations.ts";
import { mediaAssetMatchesUsage, mediaReviewFingerprints } from "../../../src/server/editorial/media-review.ts";
import { articleNativeMediaUsages } from "../../../src/content/article-media.ts";
import type { Env } from "./worker.ts";
import { inspectCandidateReadiness } from "./media-review-confirm.ts";

const TARGET_CONTENT_ID = "wp-post:12584";
const EXPECTED_VERSION = 3;
const TARGET_BLOCK_INDEX = 7;
const EXPECTED_MEDIA_ID =
  "native-image:f0f0891e188f9fd453622673bb99d6a02573e94da2ac127d9ec2e7191f4ee92a";
const EXPECTED_LINK = "https://www.linkedin.com/in/mauro-cassane-503550113/";
const EXPECTED_TITLE = "Branded Content não é Publieditorial";
const EXPECTED_CANONICAL_PATH = "/releases/branded-content-nao-e-publieditorial";
const APPROVED_ALT = "Foto de Mauro Cassane, Diretor Editorial da MM Editorial";
const TARGET = `body.blocks.${TARGET_BLOCK_INDEX}.media` as const;
const ACTOR = "publication-batch:one-shot:fix-12584-alt";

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
export async function handleFix12584Alt(env: Env): Promise<Response> {
  const db = env.EDITORIAL_DB;

  const head = await getPublishedArticle(db, TARGET_CONTENT_ID);
  if (head) return fail("A publication head already exists — refusing to touch published content.");

  const draft = await getArticleDraft(db, TARGET_CONTENT_ID);
  if (!draft || draft.trashedAt !== null)
    return fail("No live, non-trashed draft found for wp-post:12584.");

  const canonicalPath = await getCanonicalPath(db, TARGET_CONTENT_ID);
  if (canonicalPath !== EXPECTED_CANONICAL_PATH)
    return fail(
      `Canonical path mismatch: live=${canonicalPath ?? "null"} expected=${EXPECTED_CANONICAL_PATH}.`,
    );
  if (draft.metadata.title !== EXPECTED_TITLE)
    return fail(`Title mismatch: live=${JSON.stringify(draft.metadata.title)}.`);
  if (draft.kind !== "release") return fail(`Unexpected content kind: ${draft.kind}.`);

  // Idempotence: if a prior successful call already landed, verify the live
  // state matches the post-fix shape exactly and report success with zero
  // writes, rather than either erroring or silently re-saving.
  const block = draft.document.blocks[TARGET_BLOCK_INDEX];
  const alreadyFixed =
    draft.version === EXPECTED_VERSION + 1 &&
    block?.type === "image" &&
    "mediaId" in block.media &&
    block.media.mediaId === EXPECTED_MEDIA_ID &&
    block.media.link === EXPECTED_LINK &&
    block.media.alt === APPROVED_ALT;
  if (alreadyFixed) {
    const readiness = await inspectCandidateReadiness(db, TARGET_CONTENT_ID);
    return jsonResponse({
      ok: true,
      contentId: TARGET_CONTENT_ID,
      alreadyFixed: true,
      version: draft.version,
      alt: APPROVED_ALT,
      readiness,
    });
  }

  if (draft.version !== EXPECTED_VERSION)
    return fail(`Version mismatch: live=${draft.version} expected=${EXPECTED_VERSION}.`);
  if (draft.document.version !== 2)
    return fail(`Unexpected document version: ${draft.document.version} (expected native v2).`);
  if (!block || block.type !== "image")
    return fail(`Block ${TARGET_BLOCK_INDEX} is not an image block.`);
  if (!("mediaId" in block.media))
    return fail(`Block ${TARGET_BLOCK_INDEX} has no native mediaId.`);
  if (block.media.mediaId !== EXPECTED_MEDIA_ID)
    return fail(`Unexpected mediaId at block ${TARGET_BLOCK_INDEX}: ${block.media.mediaId}.`);
  if (block.media.link !== EXPECTED_LINK)
    return fail(`Unexpected link at block ${TARGET_BLOCK_INDEX}: ${JSON.stringify(block.media.link)}.`);
  if (block.media.alt !== "")
    return fail(`Expected empty alt at block ${TARGET_BLOCK_INDEX}, found ${JSON.stringify(block.media.alt)}.`);

  const usages = articleNativeMediaUsages({ cover: draft.metadata.cover, document: draft.document });
  const targetUsage = usages.find((u) => u.target === TARGET);
  if (!targetUsage) return fail(`No native media usage resolved for ${TARGET}.`);

  const assets = await getMediaAssets(db, usages.map((u) => u.mediaId));
  const assetById = new Map(assets.map((a) => [a.mediaId, a]));
  if (!mediaAssetMatchesUsage(assetById.get(targetUsage.mediaId), targetUsage))
    return fail(`Media asset for ${TARGET} does not currently match usage — refusing.`);

  const existingConfirmations = await listMediaReviewConfirmations(db, TARGET_CONTENT_ID);
  const existingByTarget = new Map(existingConfirmations.map((c) => [c.target, c]));

  // Clone the document, changing exactly blocks[7].alt.
  const nextDocument = {
    ...draft.document,
    blocks: draft.document.blocks.map((b, i) =>
      i === TARGET_BLOCK_INDEX && b.type === "image"
        ? { ...b, media: { ...b.media, alt: APPROVED_ALT } }
        : b,
    ),
  };
  const nextUsages = articleNativeMediaUsages({ cover: draft.metadata.cover, document: nextDocument });

  const now = new Date().toISOString();
  const confirmations = await Promise.all(
    nextUsages.map(async (usage) => {
      const fingerprints = await mediaReviewFingerprints(usage);
      const previous = existingByTarget.get(usage.target);
      const keepRights =
        previous?.mediaId === usage.mediaId &&
        previous.rightsFingerprint === fingerprints.rights &&
        !!previous.rightsConfirmedBy &&
        !!previous.rightsConfirmedAt;
      // Accessibility for every OTHER target is preserved only if its
      // fingerprint (which includes alt) is unchanged; the target target
      // is explicitly reconfirmed against the new alt, unconditionally.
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

  const result = await saveArticleDraftWithMediaReview(db, {
    contentId: TARGET_CONTENT_ID,
    expectedVersion: EXPECTED_VERSION,
    metadata: draft.metadata,
    document: nextDocument,
    now,
    confirmations,
    requiredPublishedCases: [],
  });
  if (!result.ok)
    return fail(
      result.reason === "not-found"
        ? "Draft disappeared mid-write."
        : `Stale version at write time: currentVersion=${result.currentVersion}.`,
    );

  const savedBlock = result.draft.document.blocks[TARGET_BLOCK_INDEX];
  const savedAltOk =
    savedBlock?.type === "image" && "mediaId" in savedBlock.media && savedBlock.media.alt === APPROVED_ALT;
  const onlyTargetChanged =
    result.draft.document.blocks.length === draft.document.blocks.length &&
    result.draft.document.blocks.every((b, i) => i === TARGET_BLOCK_INDEX || JSON.stringify(b) === JSON.stringify(draft.document.blocks[i]));

  const readiness = await inspectCandidateReadiness(db, TARGET_CONTENT_ID);
  const mediaAllReady =
    readiness.ok &&
    readiness.media.every(
      (m) => m.source === "ready" && m.delivery === "ready" && m.rights === "ready" && m.accessibility === "ready",
    );

  return jsonResponse({
    ok: true,
    contentId: TARGET_CONTENT_ID,
    previousVersion: EXPECTED_VERSION,
    newVersion: result.draft.version,
    oldAlt: "",
    newAlt: APPROVED_ALT,
    savedAltOk,
    onlyTargetChanged,
    readiness: readiness.ok ? readiness.state : "inspection-failed",
    blockers: readiness.ok ? readiness.blockers : [],
    media: readiness.ok ? readiness.media : [],
    mediaAllReady,
  });
}
