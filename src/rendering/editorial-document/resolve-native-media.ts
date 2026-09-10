import { isValidNativeMediaId } from "../../server/editorial/media/identity.ts";
import type { EditorialMediaResolver } from "./media.ts";

/**
 * The real, production EditorialMediaResolver for native (document v2)
 * media — the implementation the resolver contract (media.ts) has always
 * anticipated but never had one for. Stays exactly what that contract
 * requires: synchronous, deterministic, no D1/R2/network I/O. That is
 * possible at all because intrinsic dimensions are captured once, at
 * upload time (src/server/editorial/admin/media-upload.ts), directly into
 * NativeEditorialMediaReference.sourceDimensions — so resolving a reference
 * needs nothing beyond the reference itself and a same-origin base URL.
 *
 * Takes `origin` explicitly rather than hardcoding one: resolveBodyImage()
 * (media.ts) validates a resolver's `src` with isDocumentWebUrl(), which
 * requires an absolute http(s) URL — `new URL(path)` with no base throws
 * for a bare relative path, so a resolver cannot emit "/media/<id>" on its
 * own and still pass that existing boundary, which this change does not
 * touch. `origin` must be the real origin the current request is actually
 * being served from — this module does not invent or default one (see
 * src/server/editorial/README.md's Slice 4A section for why this resolver
 * is not yet wired into a live route, and what supplying a correct origin
 * there needs).
 *
 * Legacy (imported/WordPress) references are out of scope — resolving
 * those is a separate, future concern — so this always returns null for
 * anything that isn't a native reference, the same way every resolver in
 * this app already does for a reference family it doesn't handle.
 *
 * Also validates `mediaId` itself against the same canonical
 * isValidNativeMediaId() the upload/delivery routes already use, rather
 * than trusting a persisted reference's shape blindly — defense in depth,
 * not a new requirement: nothing today can write an unvalidated mediaId
 * into a document, and resolveBodyImage()/isDocumentWebUrl() already catch
 * a malformed result downstream, but failing here, before ever
 * constructing a URL, is clearer than relying solely on that later layer.
 */
export function createNativeMediaResolver(origin: string): EditorialMediaResolver {
  return (reference) => {
    if (!("mediaId" in reference)) return null;
    if (!isValidNativeMediaId(reference.mediaId)) return null;
    return {
      src: new URL(`/media/${encodeURIComponent(reference.mediaId)}`, origin).toString(),
      intrinsicDimensions: reference.sourceDimensions,
    };
  };
}
