import { getRequestCloudflareEnv } from "./runtime/request-context.ts";
import { extractEditorialBinding, extractEditorialMediaBinding } from "./runtime/env.ts";
import { getMediaAsset } from "./persistence/media-assets.ts";
import { isValidNativeMediaId } from "./media/identity.ts";
import { IMMUTABLE_MEDIA_CACHE_CONTROL } from "./media/limits.ts";

const MEDIA_PATH_PREFIX = "/media/";

/**
 * Anonymous by design, same posture as every existing public <img> reference
 * in this app (legacy originalUrl values are already plain public URLs with
 * no per-asset secrecy — see src/server/editorial/README.md). Confidentiality
 * of unpublished/draft-only content comes entirely from the admin PAGE
 * boundary (Access + noindex + no-store), never from hiding asset bytes —
 * this route does not change that boundary in any way.
 *
 * Never accepts an R2 object key from the request itself. The key always
 * comes from the server-owned media_assets row, looked up by a
 * structurally-validated mediaId — a forged/malformed id is rejected before
 * any lookup happens at all, so it can never be used to probe or fetch an
 * arbitrary object key.
 */
export async function mediaDeliveryResponse(request: Request): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD")
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });

  const pathname = new URL(request.url).pathname;
  let mediaId: string;
  try {
    mediaId = decodeURIComponent(pathname.slice(MEDIA_PATH_PREFIX.length));
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!isValidNativeMediaId(mediaId)) return new Response(null, { status: 400 });

  // One boundary for every D1/R2-touching step below. A missing binding
  // (extractEditorial{,Media}Binding) and a genuine runtime failure from
  // either store are both the same "infrastructure unavailable" outcome to
  // the caller — never the application's generic HTML error page, and never
  // exception detail. Existing 400/404/503 semantics for legitimate
  // absence (unknown id, missing object) are untouched: those are plain
  // returns, not throws, so they pass through this boundary unchanged.
  try {
    const env = getRequestCloudflareEnv();
    const db = extractEditorialBinding(env);

    const asset = await getMediaAsset(db, mediaId);
    if (!asset) return new Response(null, { status: 404 });

    const bucket = extractEditorialMediaBinding(env);

    const etag = `"${mediaId}"`;
    if (request.headers.get("if-none-match") === etag)
      return new Response(null, {
        status: 304,
        headers: { ETag: etag, "Cache-Control": IMMUTABLE_MEDIA_CACHE_CONTROL },
      });

    const object = await bucket.get(asset.objectKey);
    if (!object) return new Response(null, { status: 404 });

    const headers = new Headers({
      "Content-Type": asset.mimeType,
      "Content-Length": String(asset.byteSize),
      "Cache-Control": IMMUTABLE_MEDIA_CACHE_CONTROL,
      ETag: etag,
    });
    if (request.method === "HEAD") return new Response(null, { status: 200, headers });
    return new Response(object.body, { status: 200, headers });
  } catch {
    return new Response(null, { status: 503 });
  }
}
