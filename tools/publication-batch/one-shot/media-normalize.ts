/**
 * MANIFEST-LOCKED media object-key normalization for the disposable
 * mm-editorial-publish-once Worker.
 *
 * Root cause (proven manually against production, see wp-post:10481): the
 * `wordpress-hydration-import` pipeline wrote media_assets.object_key as
 * `wordpress-public-archive/sha256/<sha>`, while mediaObjectKey() (the
 * contract mediaAssetMatchesUsage() checks against) requires `native/<sha>`.
 * This module copies the SAME BYTES from the legacy key to the contractual
 * native key — as a stream, straight from R2.get() to R2.put(), never
 * materialized into an ArrayBuffer/Blob/string in this Worker and never
 * hashed via crypto.subtle.digest() here. Integrity is instead proven by
 * R2's own put() `sha256` option: R2 streams and verifies the bytes
 * server-side against the expected hash (derived exclusively from the
 * already-validated mediaId/content_hash) and rejects the put on any
 * mismatch. Never deletes the legacy object; only updates
 * media_assets.object_key via a CAS-gated UPDATE after the put is confirmed.
 *
 * Only ever called for a contentId the caller has already resolved via
 * findEligibleReleaseCandidate() (manifest-guard.ts) — this module never
 * resolves a contentId itself and has no notion of "which Releases are
 * eligible".
 */
import type { D1Database } from "../../../src/server/editorial/db/d1-types.ts";
import type { R2Bucket } from "../../../src/server/editorial/db/r2-types.ts";
import { getArticleDraft } from "../../../src/server/editorial/persistence/article-drafts.ts";
import { getMediaAssets, type MediaAssetRow } from "../../../src/server/editorial/persistence/media-assets.ts";
import { articleNativeMediaUsages, type NativeMediaUsage } from "../../../src/content/article-media.ts";
import { mediaAssetMatchesUsage } from "../../../src/server/editorial/media-review.ts";
import { isValidNativeMediaId } from "../../../src/server/editorial/media/identity.ts";
import { getCanonicalPath } from "../../../src/server/editorial/persistence/canonical-urls.ts";
import { getPublishedArticle } from "../../../src/server/editorial/persistence/publication.ts";
import { listMediaReviewConfirmations } from "../../../src/server/editorial/persistence/media-review-confirmations.ts";
import { mediaReviewFingerprints } from "../../../src/server/editorial/media-review.ts";
import { confirmMediaReview, inspectCandidateReadiness, type ConfirmResult, type InspectionResult } from "./media-review-confirm.ts";

const NATIVE_PREFIX = "native/";
const LEGACY_PREFIX = "wordpress-public-archive/sha256/";

export type MediaTargetNormalizationInspection = {
  target: string;
  mediaId: string;
  objectKey: string;
  assetExists: boolean;
  matchesUsage: boolean;
  status: "already-native" | "legacy-needs-copy" | "unrecognized-key-shape" | "asset-missing";
};

export type NormalizationInspection =
  | { ok: true; contentId: string; media: readonly MediaTargetNormalizationInspection[] }
  | { ok: false; contentId: string; reason: string };

function shaFromMediaId(mediaId: string): string | null {
  return isValidNativeMediaId(mediaId) ? mediaId.slice("native-image:".length) : null;
}

function classify(asset: MediaAssetRow | undefined, usage: NativeMediaUsage): MediaTargetNormalizationInspection {
  if (!asset)
    return {
      target: usage.target,
      mediaId: usage.mediaId,
      objectKey: "",
      assetExists: false,
      matchesUsage: false,
      status: "asset-missing",
    };
  const status: MediaTargetNormalizationInspection["status"] = asset.objectKey.startsWith(NATIVE_PREFIX)
    ? "already-native"
    : asset.objectKey.startsWith(LEGACY_PREFIX)
      ? "legacy-needs-copy"
      : "unrecognized-key-shape";
  return {
    target: usage.target,
    mediaId: usage.mediaId,
    objectKey: asset.objectKey,
    assetExists: true,
    matchesUsage: mediaAssetMatchesUsage(asset, usage),
    status,
  };
}

/** Read-only. Loads the current draft's native media usages and reports,
 * per target, whether its asset is already at the contractual native/ key,
 * still at the legacy wordpress-public-archive/sha256/ key, or something
 * unrecognized/missing. Never touches R2 or D1 beyond SELECTs. */
export async function inspectMediaNormalization(
  db: D1Database,
  contentId: string,
): Promise<NormalizationInspection> {
  const draft = await getArticleDraft(db, contentId);
  if (!draft || draft.trashedAt !== null)
    return { ok: false, contentId, reason: "No live, non-trashed draft found." };
  const usages = articleNativeMediaUsages({ cover: draft.metadata.cover, document: draft.document });
  const assets = await getMediaAssets(db, usages.map((u) => u.mediaId));
  const assetById = new Map(assets.map((a) => [a.mediaId, a]));
  return { ok: true, contentId, media: usages.map((usage) => classify(assetById.get(usage.mediaId), usage)) };
}

function bufferToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
}

export type AlreadyPreparedProof =
  | { ok: true; confirmedTargets: readonly string[]; currentVersion: number; readiness: InspectionResult }
  | { ok: false; reason: string };

/**
 * Called ONLY when live draft.version !== manifest.currentDraftVersion,
 * i.e. the plain drift guard is about to refuse the request. Resuming an
 * interrupted batch legitimately produces exactly this drift (our own prior
 * successful prepare-media-review call bumped the version by +1) — this
 * function decides whether THAT is provably the only thing that happened,
 * or whether the drift might instead be a real, unrelated edit.
 *
 * Every check below must pass for a positive result; on ANY ambiguity this
 * returns { ok: false } and the caller must keep failing closed with the
 * ordinary version-drift 409 — this function only ever WIDENS what counts
 * as a refusal reason, never narrows the drift guard itself.
 *
 * Known, deliberate limitation: a live edit that changes ONLY prose in the
 * document body — touching no title, no canonical path, no image block,
 * no cover — is not distinguishable from our own idempotent state using
 * data available in article_drafts/media_review_confirmations today (no
 * stored body fingerprint exists prior to our own write, and adding one
 * would require a schema migration, deliberately out of scope for a
 * disposable Worker). Every check that IS checkable — version delta,
 * title, canonical path, every current media target's asset/fingerprints/
 * confirming-actor, publication head, and a real assessArticleProduction
 * READY — is verified before granting idempotent success.
 */
export async function verifyAlreadyPrepared(
  db: D1Database,
  contentId: string,
  candidate: { title: string; canonicalPath: string; currentDraftVersion: number },
  expectedActor: string,
): Promise<AlreadyPreparedProof> {
  const draft = await getArticleDraft(db, contentId);
  if (!draft || draft.trashedAt !== null) return { ok: false, reason: "No live, non-trashed draft found." };

  if (draft.version !== candidate.currentDraftVersion + 1)
    return {
      ok: false,
      reason: `Version delta is not exactly +1 (live=${draft.version}, manifest=${candidate.currentDraftVersion}) — cannot prove this is solely our own prior prepare-media-review write.`,
    };
  if (draft.metadata.title !== candidate.title)
    return { ok: false, reason: "Title differs from the manifest — a real edit happened, not just our confirmation." };

  const canonicalPath = await getCanonicalPath(db, contentId);
  if (canonicalPath !== candidate.canonicalPath)
    return { ok: false, reason: "Canonical path differs from the manifest." };

  const head = await getPublishedArticle(db, contentId);
  if (head) return { ok: false, reason: "A publication head already exists for this contentId." };

  const usages = articleNativeMediaUsages({ cover: draft.metadata.cover, document: draft.document });

  if (!usages.length) {
    const readiness = await inspectCandidateReadiness(db, contentId);
    if (!readiness.ok || readiness.state !== "READY")
      return { ok: false, reason: "Current assessment is not READY." };
    return { ok: true, confirmedTargets: [], currentVersion: draft.version, readiness };
  }

  const assets = await getMediaAssets(db, usages.map((u) => u.mediaId));
  const assetById = new Map(assets.map((a) => [a.mediaId, a]));
  for (const usage of usages)
    if (!mediaAssetMatchesUsage(assetById.get(usage.mediaId), usage))
      return { ok: false, reason: `Asset for target ${usage.target} is not native/valid.` };

  const confirmations = await listMediaReviewConfirmations(db, contentId);
  const byTarget = new Map(confirmations.map((c) => [c.target, c]));
  const confirmedTargets: string[] = [];
  for (const usage of usages) {
    const fingerprints = await mediaReviewFingerprints(usage);
    const row = byTarget.get(usage.target);
    if (
      !row ||
      row.mediaId !== usage.mediaId ||
      row.rightsFingerprint !== fingerprints.rights ||
      row.accessibilityFingerprint !== fingerprints.accessibility ||
      row.rightsConfirmedBy !== expectedActor ||
      row.accessibilityConfirmedBy !== expectedActor ||
      !row.rightsConfirmedAt ||
      !row.accessibilityConfirmedAt
    )
      return {
        ok: false,
        reason: `Target ${usage.target} is not confirmed, by our own actor, with the CURRENT fingerprints.`,
      };
    confirmedTargets.push(usage.target);
  }

  // Final overall sanity confirmation — everything checkable above matched,
  // and the real production pipeline independently agrees this is READY.
  const readiness = await inspectCandidateReadiness(db, contentId);
  if (!readiness.ok || readiness.state !== "READY")
    return { ok: false, reason: "Current assessment is not READY." };

  return { ok: true, confirmedTargets, currentVersion: draft.version, readiness };
}

export type NormalizeMediaEntry = {
  target: string;
  mediaId: string;
  action: "already-native" | "copied-legacy-to-native" | "pending-legacy";
};

export type NormalizeResult =
  | {
      ok: true;
      contentId: string;
      /** Bounded/checkpointed protocol: a request that copied one legacy
       * asset to R2 NEVER also runs the confirmation write in the same
       * request — even if that copy was the last remaining one. The caller
       * (client-cli.ts) must call again; the next call either finds more
       * legacy assets (repeats this state) or finds none and confirms. */
      state: "MEDIA_PREPARATION_IN_PROGRESS";
      normalizedThisRequest: 1;
      remainingLegacy: number;
      alreadyNative: number;
      media: readonly NormalizeMediaEntry[];
    }
  | {
      ok: true;
      contentId: string;
      state: "READY";
      media: readonly NormalizeMediaEntry[];
      legacyNormalized: 0;
      alreadyNative: number;
      confirm: ConfirmResult;
    }
  | { ok: false; contentId: string; reason: string };

type MediaClassification =
  | { mediaId: string; sha: string; asset: MediaAssetRow; kind: "already-native" }
  | { mediaId: string; sha: string; asset: MediaAssetRow; kind: "legacy" };

/** For every DISTINCT mediaId among the current draft's native media usages
 * (cover and body targets sharing the same mediaId are normalized ONCE,
 * not once per target): normalizes media_assets.object_key from the legacy
 * wordpress-public-archive/sha256/ key to the contractual native/ key
 * (streaming copy, SHA-256-verified by R2 itself, never deleting the
 * legacy object) — but only ONE legacy mediaId's R2 copy per call, to keep
 * each request's CPU/R2 work bounded regardless of how many media a
 * Release has. Only once EVERY distinct mediaId is already native does a
 * call proceed to the already-authorized rights/accessibility confirmation
 * via saveArticleDraftWithMediaReview() (confirmMediaReview(), itself
 * idempotent against an already-fully-confirmed draft) — so a request
 * either does R2 copy work OR the confirmation write, never both. Fails
 * closed, before any write, on: missing asset, SHA mismatch, missing legacy
 * object, size/mime mismatch, unrecognized object_key shape, or a lost CAS
 * race. */
export async function normalizeAndConfirmMediaReview(
  db: D1Database,
  bucket: R2Bucket,
  contentId: string,
  actor: string,
): Promise<NormalizeResult> {
  const draft = await getArticleDraft(db, contentId);
  if (!draft || draft.trashedAt !== null)
    return { ok: false, contentId, reason: "No live, non-trashed draft found." };

  const usages = articleNativeMediaUsages({ cover: draft.metadata.cover, document: draft.document });
  if (!usages.length) {
    // Not an error: this Release (one of the 113 with no cover/body images
    // at all) never needed a media review in the first place. No-op —
    // never touches R2, media_review_confirmations, or the draft version.
    const readiness = await inspectCandidateReadiness(db, contentId);
    return {
      ok: true,
      contentId,
      state: "READY",
      media: [],
      legacyNormalized: 0,
      alreadyNative: 0,
      confirm: { ok: true, contentId, changed: false, reason: "no-media", readiness },
    };
  }

  // Dedup by mediaId, preserving first-seen order (cover first, then body
  // in document order) — deterministic across calls, so "the one legacy
  // mediaId this request normalizes" is stable and never skips around.
  const usagesByMediaId = new Map<string, NativeMediaUsage[]>();
  for (const usage of usages) {
    const existing = usagesByMediaId.get(usage.mediaId);
    if (existing) existing.push(usage);
    else usagesByMediaId.set(usage.mediaId, [usage]);
  }
  const distinctMediaIds = [...usagesByMediaId.keys()];

  const assets = await getMediaAssets(db, distinctMediaIds);
  const assetById = new Map(assets.map((a) => [a.mediaId, a]));

  // Cheap, D1-only shape validation for EVERY distinct mediaId up front —
  // fails closed before ever touching R2, regardless of which one (if any)
  // ends up being this request's single copy.
  const classifications: MediaClassification[] = [];
  for (const mediaId of distinctMediaIds) {
    const asset = assetById.get(mediaId);
    if (!asset) return { ok: false, contentId, reason: `No media_assets row for ${mediaId}.` };
    const sha = shaFromMediaId(mediaId);
    if (!sha || asset.contentHash !== sha)
      return { ok: false, contentId, reason: `mediaId/contentHash mismatch for ${mediaId}.` };
    if (asset.objectKey === `${NATIVE_PREFIX}${sha}`) classifications.push({ mediaId, sha, asset, kind: "already-native" });
    else if (asset.objectKey === `${LEGACY_PREFIX}${sha}`) classifications.push({ mediaId, sha, asset, kind: "legacy" });
    else
      return {
        ok: false,
        contentId,
        reason: `Unrecognized object_key shape for ${mediaId}: "${asset.objectKey}".`,
      };
  }

  const legacy = classifications.filter((c): c is Extract<MediaClassification, { kind: "legacy" }> => c.kind === "legacy");

  if (legacy.length > 0) {
    const target = legacy[0]!;

    // Streaming copy: the legacy object's bytes are never buffered into an
    // ArrayBuffer/Blob/string in this Worker, and crypto.subtle.digest() is
    // never run over them here. `source.body` (a ReadableStream) is handed
    // straight to R2's put(); R2 itself streams and verifies the bytes
    // server-side against the `sha256` option (the expected hash, derived
    // EXCLUSIVELY from the already-validated mediaId/content_hash — never
    // recomputed from the object's actual bytes), rejecting the put on any
    // mismatch. This is strictly stronger than a client-side digest check:
    // it can never diverge from what R2 actually persisted.
    const source = await bucket.get(target.asset.objectKey);
    if (!source)
      return { ok: false, contentId, reason: `Legacy R2 object missing: "${target.asset.objectKey}".` };
    if (source.size !== target.asset.byteSize)
      return {
        ok: false,
        contentId,
        reason: `Legacy object size mismatch for ${target.asset.objectKey}: R2 size=${source.size}, media_assets.byte_size=${target.asset.byteSize}.`,
      };
    const sourceContentType = source.httpMetadata?.contentType;
    if (sourceContentType !== undefined && sourceContentType !== target.asset.mimeType)
      return {
        ok: false,
        contentId,
        reason: `Legacy object mime mismatch for ${target.asset.objectKey}: R2 contentType=${sourceContentType}, media_assets.mime_type=${target.asset.mimeType}.`,
      };

    const nativeKey = `${NATIVE_PREFIX}${target.sha}`;
    let put: Awaited<ReturnType<typeof bucket.put>>;
    try {
      put = await bucket.put(nativeKey, source.body, {
        httpMetadata: { contentType: sourceContentType ?? target.asset.mimeType },
        sha256: target.sha,
      });
    } catch (error) {
      // R2 itself rejected the put — almost always the sha256 integrity
      // check failing against the streamed bytes. Fail closed exactly as
      // a client-side digest mismatch would have.
      return {
        ok: false,
        contentId,
        reason: `R2 put failed copying ${target.asset.objectKey} to ${nativeKey} (expected sha256=${target.sha}): ${error instanceof Error ? error.message : String(error)}.`,
      };
    }
    if (!put || put.key !== nativeKey)
      return { ok: false, contentId, reason: `R2 put did not confirm for "${nativeKey}".` };
    if (put.size !== target.asset.byteSize)
      return {
        ok: false,
        contentId,
        reason: `R2 put returned unexpected size for "${nativeKey}": got ${put.size}, expected ${target.asset.byteSize}.`,
      };
    const returnedSha = put.checksums?.sha256 ? bufferToHex(put.checksums.sha256) : undefined;
    if (returnedSha !== undefined && returnedSha !== target.sha)
      return {
        ok: false,
        contentId,
        reason: `R2-reported checksum for "${nativeKey}" does not match the expected sha256: got ${returnedSha}, expected ${target.sha}.`,
      };

    const cas = await db
      .prepare("UPDATE media_assets SET object_key = ? WHERE media_id = ? AND object_key = ?")
      .bind(nativeKey, target.mediaId, target.asset.objectKey)
      .run();
    if (Number(cas.meta["changes"] ?? 0) !== 1)
      return {
        ok: false,
        contentId,
        reason: `CAS update lost the race for ${target.mediaId} (object_key changed concurrently) — legacy object preserved, no confirmation attempted.`,
      };

    // Bounded per request: exactly ONE legacy mediaId copied here, and the
    // confirmation write is DEFERRED to a later request even if this was
    // the last remaining legacy asset (see NormalizeResult's doc comment).
    const media: NormalizeMediaEntry[] = usages.map((usage) => ({
      target: usage.target,
      mediaId: usage.mediaId,
      action:
        usage.mediaId === target.mediaId
          ? "copied-legacy-to-native"
          : classifications.find((c) => c.mediaId === usage.mediaId)!.kind === "already-native"
            ? "already-native"
            : "pending-legacy",
    }));
    return {
      ok: true,
      contentId,
      state: "MEDIA_PREPARATION_IN_PROGRESS",
      normalizedThisRequest: 1,
      remainingLegacy: legacy.length - 1,
      alreadyNative: classifications.length - legacy.length,
      media,
    };
  }

  // Every distinct mediaId is already native — safe to validate + confirm
  // in THIS request (no R2 copy happened here, so no risk of also paying
  // for a confirmation write in the same CPU budget as a copy).
  const stillInvalid = usages.filter((u) => !mediaAssetMatchesUsage(assetById.get(u.mediaId), u));
  if (stillInvalid.length)
    return {
      ok: false,
      contentId,
      reason: `mediaAssetMatchesUsage still false for: ${stillInvalid.map((u) => u.target).join(", ")}.`,
    };

  const confirm = await confirmMediaReview(db, contentId, actor);
  if (!confirm.ok) return { ok: false, contentId, reason: `confirm-media-review failed: ${confirm.reason}` };

  const media: NormalizeMediaEntry[] = usages.map((usage) => ({
    target: usage.target,
    mediaId: usage.mediaId,
    action: "already-native",
  }));
  return {
    ok: true,
    contentId,
    state: "READY",
    media,
    legacyNormalized: 0,
    alreadyNative: distinctMediaIds.length,
    confirm,
  };
}

export { inspectCandidateReadiness };
