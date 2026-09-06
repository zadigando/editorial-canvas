import type { EditorialMediaResolver } from "../../rendering/editorial-document/media.ts";

/** Explicit legacy review passthrough, never a public-media migration strategy. */
export const originalSourceReviewResolver: EditorialMediaResolver = (reference) => ({
  src: reference.originalUrl,
  intrinsicDimensions: reference.sourceDimensions,
});
