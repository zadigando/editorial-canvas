/** Slice 4A's only tunable constants — kept in one place, imported by both
 * the upload handler and its tests so a future size-limit change can never
 * drift between the two. */
export const MAX_NATIVE_MEDIA_BYTES = 10 * 1024 * 1024;

/** Correct forever: the URL is content-addressed (see identity.ts) and
 * native media objects are never mutated in place once written. */
export const IMMUTABLE_MEDIA_CACHE_CONTROL = "public, max-age=31536000, immutable";
