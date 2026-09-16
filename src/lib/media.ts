/** Builds the public delivery URL for a native media asset (see
 * src/server/editorial/media-delivery.ts). Shared (not Admin-only) — Admin
 * cover/body-image editors and the public Case/Event archive/detail pages
 * all need the same, pure URL construction with zero upload/browser
 * side effects. */
export function nativeMediaUrl(origin: string, mediaId: string) {
  if (!origin) return `/media/${encodeURIComponent(mediaId)}`;
  return new URL(`/media/${encodeURIComponent(mediaId)}`, origin).toString();
}
