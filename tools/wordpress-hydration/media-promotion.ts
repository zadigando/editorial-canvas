/**
 * Featured-image (cover) resolution. Separate from inline-image resolution
 * (body-transform.ts) because the CMS's cover representation is a
 * `metadata_json.cover` object, not a document block, and because policy
 * differs: a cover should prefer the preservation MASTER over any smaller
 * rendition ("do not use a thumbnail when the full-size original is
 * available"), whereas inline body images intentionally prefer the
 * historically-embedded rendition size (`full-size`) over the raw master.
 */
import type { EditorialBlockV2, EditorialDocument } from "../../src/content/domain/document.ts";
import { nativeMediaId } from "../../src/server/editorial/media/identity.ts";
import type { ArchiveAssetCandidate } from "./body-transform.ts";
import { SUPPORTED_IMAGE_MIME_TYPES, type SupportedImageMimeType } from "../../src/server/editorial/media/sniff.ts";
import type { HydrationDiagnostic, PromotedMediaAsset } from "./core.ts";

function isPromotableMime(mime: string): mime is SupportedImageMimeType {
  return (SUPPORTED_IMAGE_MIME_TYPES as readonly string[]).includes(mime);
}

export type CoverDecision =
  | { decision: "cover"; asset: PromotedMediaAsset; alt: string }
  | { decision: "no-cover"; reason: "no-featured-media-in-source" }
  | { decision: "no-cover"; reason: "unresolved" }
  | { decision: "no-cover"; reason: "unsupported-mime"; mimeType: string }
  | { decision: "no-cover"; reason: "decorative-duplicate-of-first-inline-image"; suppressedAsset: PromotedMediaAsset }
  | { decision: "no-cover"; reason: "too-small-for-cover-presentation"; width: number; height: number };

/**
 * The public Release cover is rendered at a fixed, prominent container width
 * (`ArticleContent.tsx`'s `w-full` cover `<img>`, inside an ~880px `figure`)
 * — a deliberate, unconditional stretch that is correct and intentional for
 * genuine editorial photography, but was never designed to accommodate a
 * tiny legacy asset. A real production audit of every currently-hydrated and
 * still-pending WordPress cover (see final report) found: (a) the smallest
 * cover on ANY existing NATIVE, non-imported Release is 748×499 — nothing
 * currently in production is smaller than that; (b) the dominant small
 * legacy asset is a client-logo template image at exactly 200×150, reused as
 * the cover across dozens of unrelated Releases, with a cluster of similar
 * small/banner-shaped legacy assets (down to ~250px in their smaller
 * dimension). 400px sits with a wide, deliberate safety margin below every
 * real native cover ever observed (499px), so this can never reclassify an
 * existing native cover — while cleanly excluding the legacy logo/banner
 * cluster that would otherwise be stretched ~3-4x into an absurdly large,
 * blurry hero image. This is intentionally conservative: images in the
 * ambiguous 400-748px range (genuinely smaller but plausible real photos,
 * e.g. 661×441, seen reused across several Releases) are NOT excluded —
 * a modest ~1.3x stretch is ordinary responsive-image behavior, not the
 * "absurd" upscaling this rule targets. Fixing this at the CSS/renderer
 * layer instead was deliberately rejected: `ArticleContent.tsx`'s cover
 * class is shared with every native, non-imported Release, and changing it
 * would have altered the presentation of 2 existing native covers (the
 * corpus's own smallest, at 748×499) — an unintended regression to current
 * content this fix must never cause. Restricting the fix to cover
 * ELIGIBILITY in the hydration transformer, instead, touches zero shared
 * rendering code and can only ever affect WordPress-imported covers.
 */
export const MIN_COVER_DIMENSION_PX = 400;

/** `featuredMediaId` is the WordPress post's own `featured_media` field
 * (0 means "no featured image set", per the WP REST API convention already
 * relied on elsewhere in this codebase's WordPress ingestion code).
 * `titleFallback` (the Release's own real, already-frozen title) is used as
 * `alt` only when the archived asset carries no usable alt text of its own —
 * `articleDraftMetadataSchema.cover.alt` requires a non-empty string, and the
 * Release's own title is real data, never a fabrication. */
export function resolveCover(input: {
  featuredMediaId: number;
  titleFallback: string;
  candidates: readonly ArchiveAssetCandidate[]; // pre-filtered to this wordpressMediaId by the caller
}): CoverDecision {
  if (!input.featuredMediaId) return { decision: "no-cover", reason: "no-featured-media-in-source" };
  const renderable = input.candidates.filter((c) => c.disposition === "renderable");
  if (!renderable.length) return { decision: "no-cover", reason: "unresolved" };
  // Preservation-master preference for covers: the raw uploaded original
  // ("source") before any WordPress-side downscaling, then the registered
  // "full-size" rendition, and only then a directly-linked (non-attachment)
  // image — the opposite ranking body-transform.ts uses for inline images.
  // 'derived' (a locally re-encoded, resized rendition of an oversized
  // 'source' master — see oversized-cover-derivative-cli.ts) ranks after
  // the two genuinely-archived renditions and before a bare external
  // 'direct' link: it exists ONLY because 'source' itself wasn't
  // renderable, so a real WordPress-provided 'full-size' rendition (if one
  // also happens to be renderable) is preferred over our own mechanical
  // resize.
  const rank: Record<ArchiveAssetCandidate["variantRole"], number> = { source: 0, "full-size": 1, derived: 2, direct: 3 };
  const ordered = [...renderable].sort((a, b) => rank[a.variantRole] - rank[b.variantRole]);
  const best = ordered.find(
    (c) => isPromotableMime(c.mimeType) && c.width !== null && c.height !== null && c.width > 0 && c.height > 0,
  );
  if (!best) return { decision: "no-cover", reason: "unsupported-mime", mimeType: ordered[0]!.mimeType };
  if (best.width! < MIN_COVER_DIMENSION_PX || best.height! < MIN_COVER_DIMENSION_PX)
    return { decision: "no-cover", reason: "too-small-for-cover-presentation", width: best.width!, height: best.height! };
  const asset: PromotedMediaAsset = {
    mediaId: nativeMediaId(best.sha256),
    objectKey: `wordpress-public-archive/sha256/${best.sha256}`,
    contentHash: best.sha256,
    mimeType: best.mimeType as PromotedMediaAsset["mimeType"],
    byteSize: best.byteSize,
    width: best.width!,
    height: best.height!,
  };
  const alt = best.metadataAlt?.trim() ? best.metadataAlt.trim() : input.titleFallback;
  return { decision: "cover", asset, alt };
}

export function coverDiagnostic(decision: CoverDecision): HydrationDiagnostic {
  switch (decision.decision) {
    case "cover":
      return { code: "FEATURED_MEDIA_PROMOTED", detail: decision.asset.mediaId };
    case "no-cover":
      switch (decision.reason) {
        case "no-featured-media-in-source":
          return { code: "FEATURED_MEDIA_NONE_IN_SOURCE", detail: "post had no featured_media" };
        case "unresolved":
          return { code: "FEATURED_MEDIA_UNRESOLVED", detail: "no matching archived asset" };
        case "unsupported-mime":
          return { code: "FEATURED_MEDIA_UNSUPPORTED_MIME", detail: `mime=${decision.mimeType}` };
        case "decorative-duplicate-of-first-inline-image":
          return { code: "FEATURED_MEDIA_SUPPRESSED_DECORATIVE_DUPLICATE", detail: decision.suppressedAsset.mediaId };
        case "too-small-for-cover-presentation":
          return { code: "FEATURED_MEDIA_SUPPRESSED_TOO_SMALL", detail: `${decision.width}x${decision.height}` };
      }
  }
}

/**
 * LEADING-DECORATIVE-IMAGE POLICY — calibrated against real production data
 * (see final report), not invented from a single post. Two independent,
 * both real, signals suppress the very first block of a body when it is an
 * image:
 *
 *  1. It is the SAME asset (`mediaId` equality — byte-identical content, not
 *     merely "the same logical WordPress attachment at a different size")
 *     the featured-media resolution ALSO landed on. Across all 1,255
 *     hydration candidates surveyed, exactly 11 had this exact shape —
 *     always with a short, generic/filename-like alt (`zf`, `cl_ftp_01`,
 *     `cl_cbc_01`, a bare client name) — this agency's own convention of
 *     pasting a small client-logo image as both the featured image AND the
 *     lead body image for text-only press releases that never got a
 *     designed hero photo.
 *  2. It is smaller than `MIN_COVER_DIMENSION_PX` in either dimension — the
 *     exact same, separately-justified threshold `resolveCover` uses (see
 *     its own doc comment). This fires independently of the cover decision:
 *     a real production case proved why independence matters — a tiny
 *     unrelated "ma8" logo (251×51) opened one body while a perfectly good,
 *     appropriately-sized 1457×918 photo was the (unrelated) cover; removing
 *     the leading logo must never also strip that unrelated, valid cover.
 *     The cover decision is withdrawn ONLY when the suppressed leading image
 *     IS that same cover asset (signal 1); a too-small leading image that
 *     differs from the cover leaves the cover exactly as it already was —
 *     a real photo cover, or no-cover for its own separate, unrelated reason.
 *
 * Only the exact first block is ever considered (the structural signal both
 * rules are built on); a logo appearing later in the body, or a genuine
 * photo that happens to also serve as the cover, is left untouched — this
 * policy never blindly removes an inline image merely because it equals (or
 * resembles) the cover.
 */
export function applyDecorativeDuplicatePolicy(
  coverDecision: CoverDecision,
  document: EditorialDocument,
): { coverDecision: CoverDecision; document: EditorialDocument; suppressed: boolean } {
  const first = document.blocks[0] as EditorialBlockV2 | undefined;
  if (!first || first.type !== "image") return { coverDecision, document, suppressed: false };
  const dims = first.media.sourceDimensions;
  const tooSmall = dims !== null && (dims.width < MIN_COVER_DIMENSION_PX || dims.height < MIN_COVER_DIMENSION_PX);
  const matchesCover = coverDecision.decision === "cover" && first.media.mediaId === coverDecision.asset.mediaId;
  if (!tooSmall && !matchesCover) return { coverDecision, document, suppressed: false };
  // Withdrawing the cover is ONLY correct when the suppressed leading image
  // IS the cover (matchesCover): showing it as a hero while removing it from
  // the body would be an inconsistent half-fix. A small leading image that
  // is a DIFFERENT asset from a perfectly valid, already-appropriately-sized
  // cover must NOT drag that unrelated cover down with it — a real
  // production case proved this: a small "ma8" logo (251×51) opening the
  // body, entirely unrelated to a legitimate 1457×918 cover photo elsewhere
  // in the source. Whatever the cover decision already was (a real cover, or
  // no-cover for its own separate reason) is always preserved unchanged
  // unless the leading image IS that exact cover asset.
  const nextCoverDecision: CoverDecision = matchesCover && coverDecision.decision === "cover"
    ? { decision: "no-cover", reason: "decorative-duplicate-of-first-inline-image", suppressedAsset: coverDecision.asset }
    : coverDecision;
  return {
    coverDecision: nextCoverDecision,
    document: { ...document, blocks: document.blocks.slice(1) } as EditorialDocument,
    suppressed: true,
  };
}
