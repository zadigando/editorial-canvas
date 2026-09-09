import type { EditorialMediaResolver } from "../../rendering/editorial-document/media.ts";

/**
 * Explicit legacy review passthrough, never a public-media migration
 * strategy. This review pathway is WP-only by construction (compose.ts
 * requires `provenance.system === "wordpress"`), so a native reference here
 * would be a caller error, not something to guess a delivery URL for.
 */
export const originalSourceReviewResolver: EditorialMediaResolver = (reference) =>
  "originalUrl" in reference
    ? { src: reference.originalUrl, intrinsicDimensions: reference.sourceDimensions }
    : null;
