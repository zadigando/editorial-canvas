import type {
  ArticleReviewEvidence,
  ArticleRevisionContent,
} from "../../content/domain/article-revision.ts";
import { contentFingerprint } from "../../content/fingerprint.ts";
import { nativeUsagesForRevision, type NativeMediaUsage } from "../../content/article-media.ts";
import { isValidNativeMediaId, mediaObjectKey } from "./media/identity.ts";
import type { MediaAssetRow } from "./persistence/media-assets.ts";
import type { MediaReviewConfirmationRow } from "./persistence/media-review-confirmations.ts";

export async function mediaReviewFingerprints(usage: NativeMediaUsage) {
  return {
    rights: await contentFingerprint({ target: usage.target, mediaId: usage.mediaId }),
    accessibility: await contentFingerprint({
      target: usage.target,
      mediaId: usage.mediaId,
      alt: usage.alt,
    }),
  };
}

export function mediaAssetMatchesUsage(asset: MediaAssetRow | undefined, usage: NativeMediaUsage) {
  return !!(
    asset &&
    isValidNativeMediaId(usage.mediaId) &&
    asset.mediaId === usage.mediaId &&
    asset.objectKey === mediaObjectKey(usage.mediaId) &&
    asset.contentHash === usage.mediaId.slice("native-image:".length) &&
    ["image/jpeg", "image/png", "image/webp"].includes(asset.mimeType) &&
    Number.isInteger(asset.byteSize) &&
    asset.byteSize > 0 &&
    Number.isInteger(asset.width) &&
    asset.width > 0 &&
    Number.isInteger(asset.height) &&
    asset.height > 0 &&
    !!asset.uploadedBy &&
    !!asset.createdAt &&
    usage.sourceDimensions &&
    asset.width === usage.sourceDimensions.width &&
    asset.height === usage.sourceDimensions.height
  );
}

/** Pure evidence assembly: callers supply persisted assets/confirmations;
 * this function performs no D1, R2, request or actor lookup. */
export async function assembleNativeMediaReviewEvidence(
  value: ArticleRevisionContent,
  assets: readonly MediaAssetRow[],
  confirmations: readonly MediaReviewConfirmationRow[],
): Promise<ArticleReviewEvidence> {
  const assetById = new Map(assets.map((asset) => [asset.mediaId, asset]));
  const confirmationByTarget = new Map(confirmations.map((item) => [item.target, item]));
  const media = [];
  for (const usage of nativeUsagesForRevision(value)) {
    const validAsset = mediaAssetMatchesUsage(assetById.get(usage.mediaId), usage);
    const fingerprints = await mediaReviewFingerprints(usage);
    const confirmation = confirmationByTarget.get(usage.target);
    media.push({
      target: usage.target,
      source: validAsset ? ("ready" as const) : ("blocked" as const),
      delivery: validAsset ? ("ready" as const) : ("blocked" as const),
      rights:
        confirmation?.mediaId === usage.mediaId &&
        confirmation.rightsFingerprint === fingerprints.rights &&
        !!confirmation.rightsConfirmedBy &&
        !!confirmation.rightsConfirmedAt
          ? ("ready" as const)
          : ("review-required" as const),
      accessibility:
        confirmation?.mediaId === usage.mediaId &&
        confirmation.accessibilityFingerprint === fingerprints.accessibility &&
        !!confirmation.accessibilityConfirmedBy &&
        !!confirmation.accessibilityConfirmedAt
          ? ("ready" as const)
          : ("review-required" as const),
    });
  }
  return { assemblyId: value.assemblyId, media, checks: [] };
}
