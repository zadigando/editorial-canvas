import { requireEditorialActor, EditorialAuthorizationError } from "../auth/index.ts";
import { EditorialAuthenticationError } from "../auth/access-jwt.ts";
import { getRequestCloudflareEnv } from "../runtime/request-context.ts";
import { extractEditorialBinding, extractEditorialMediaBinding } from "../runtime/env.ts";
import {
  createMediaAsset,
  getMediaAsset,
  type MediaAssetRow,
} from "../persistence/media-assets.ts";
import {
  sniffImageType,
  parseImageDimensions,
  SUPPORTED_IMAGE_MIME_TYPES,
} from "../media/sniff.ts";
import { nativeMediaId, mediaObjectKey, sha256Hex } from "../media/identity.ts";
import { readBoundedBody, BodyTooLargeError } from "../media/body-limit.ts";
import { MAX_NATIVE_MEDIA_BYTES } from "../media/limits.ts";

const RESPONSE_HEADERS = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow",
};

type UploadResultBody = {
  mediaId: string;
  mimeType: string;
  byteSize: number;
  width: number;
  height: number;
};

function toUploadResult(asset: MediaAssetRow): UploadResultBody {
  return {
    mediaId: asset.mediaId,
    mimeType: asset.mimeType,
    byteSize: asset.byteSize,
    width: asset.width,
    height: asset.height,
  };
}

function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: RESPONSE_HEADERS });
}

/**
 * Authenticated, single-image upload. Dispatched as a raw src/server.ts
 * route (POST /api/admin-media-upload), deliberately NOT a createServerFn
 * RPC — confirmed by reading @tanstack/start-server-core's dispatch source
 * directly: every createServerFn input path (FormData or JSON) calls
 * `request.formData()`/`request.json()` and fully buffers the body BEFORE
 * any application code (handler or middleware) ever runs, which makes true
 * streaming size enforcement impossible there. This route reads the body
 * itself via readBoundedBody() so an oversized upload is rejected mid-stream,
 * never after being fully buffered first.
 *
 * This path is NOT yet covered by the Cloudflare Access application that
 * protects /admin and /_serverFn/* today. That is why calling `requireActor`
 * below is not merely defense in depth: it is the ONLY gate here, and it
 * fails closed by construction — Access only ever injects the
 * Cf-Access-Jwt-Assertion header for paths it is actually configured to
 * protect, so until /api/admin-media-upload is added to that application,
 * every request here simply arrives with no assertion header at all and is
 * rejected with 401, never silently allowed through. See
 * src/server/editorial/README.md's Slice 4A section for the exact manual
 * Cloudflare Access step this requires before deployment.
 *
 * Takes an injectable actor-resolver, mirroring
 * admin/operations.ts's `createAdminOperations(context = requireEditorialContext)`
 * — production wiring (src/server.ts, the exported `uploadMediaResponse`
 * below) uses the real requireEditorialActor(); tests inject a local,
 * network-free verifier (see tests/helpers/access-auth.ts's `testAuth`)
 * instead of hitting a real Cloudflare Access JWKS endpoint.
 */
export function createUploadMediaHandler(
  requireActor: typeof requireEditorialActor = requireEditorialActor,
) {
  return async function uploadMediaResponse(request: Request): Promise<Response> {
    if (request.method !== "POST")
      return new Response(null, { status: 405, headers: { ...RESPONSE_HEADERS, Allow: "POST" } });

    let actorId: string;
    try {
      actorId = (await requireActor()).id;
    } catch (error) {
      if (error instanceof EditorialAuthenticationError)
        return json({ error: "authentication" }, 401);
      if (error instanceof EditorialAuthorizationError)
        return json({ error: "authorization" }, 403);
      // EditorialAuthConfigurationError and anything else: a configuration
      // problem, not "this caller is unauthenticated" — same distinction
      // admin/operations.ts's run() already draws.
      return json({ error: "unavailable" }, 503);
    }

    const declaredLength = request.headers.get("content-length");
    if (declaredLength !== null) {
      const parsed = Number(declaredLength);
      if (!Number.isFinite(parsed) || parsed > MAX_NATIVE_MEDIA_BYTES)
        return json({ error: "too-large" }, 413);
    }

    const declaredType = request.headers.get("content-type");
    if (!declaredType || !SUPPORTED_IMAGE_MIME_TYPES.includes(declaredType as never))
      return json({ error: "unsupported-type" }, 415);

    let bytes: Uint8Array;
    try {
      bytes = await readBoundedBody(request, MAX_NATIVE_MEDIA_BYTES);
    } catch (error) {
      if (error instanceof BodyTooLargeError) return json({ error: "too-large" }, 413);
      return json({ error: "invalid" }, 400);
    }
    if (bytes.byteLength === 0) return json({ error: "invalid" }, 400);

    // Real magic-byte sniffing, cross-checked against the declared
    // Content-Type — defeats MIME spoofing and rejects SVG outright (it
    // never matches any of the three supported binary signatures).
    const sniffed = sniffImageType(bytes);
    if (!sniffed || sniffed !== declaredType) return json({ error: "invalid-image" }, 400);

    const dimensions = parseImageDimensions(bytes, sniffed);
    if (!dimensions) return json({ error: "invalid-image" }, 400);

    // One boundary for every remaining storage/persistence step. Nothing
    // above this point can throw in a way that should become 503 — each has
    // its own deliberate status code (auth, size, type, body-read). From
    // here on, any unexpected failure — a missing/malformed binding, a
    // genuine D1 read/write error, a genuine R2 write error — is the same
    // "infrastructure unavailable" outcome to the caller, so one boundary is
    // clearer than repeating the same catch at every call site. Never leaks
    // exception detail to the client.
    try {
      const contentHash = await sha256Hex(bytes);
      const mediaId = nativeMediaId(contentHash);
      const objectKey = mediaObjectKey(mediaId);

      const env = getRequestCloudflareEnv();
      const db = extractEditorialBinding(env);

      // Identical-byte re-upload: mediaId is a deterministic function of
      // the bytes, so an existing row means this exact image is already
      // stored — a safe, free dedup, no R2 write needed.
      const existing = await getMediaAsset(db, mediaId);
      if (existing) return json(toUploadResult(existing), 200);

      const bucket = extractEditorialMediaBinding(env);

      // R2 write BEFORE the D1 row, always. A D1 row must never claim a
      // valid native asset exists when the R2 write failed.
      await bucket.put(objectKey, bytes, { httpMetadata: { contentType: sniffed } });

      const asset = await createMediaAsset(db, {
        mediaId,
        objectKey,
        contentHash,
        mimeType: sniffed,
        byteSize: bytes.byteLength,
        width: dimensions.width,
        height: dimensions.height,
        uploadedBy: actorId,
        now: new Date().toISOString(),
      });
      return json(toUploadResult(asset), 201);
    } catch {
      return json({ error: "unavailable" }, 503);
    }
  };
}

export const uploadMediaResponse = createUploadMediaHandler();
