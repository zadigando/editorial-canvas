import { PRESSMANAGER_IMAGE_HOST } from "./source.ts";
import { MAX_NATIVE_MEDIA_BYTES } from "../../src/server/editorial/media/limits.ts";

/** Injectable so tests never make a real network call — mirrors the actor/
 * services injection pattern already used throughout admin/operations.ts
 * and admin/media-upload.ts. */
export type FetchImpl = typeof fetch;

export type PressManagerFetchFailureReason =
  "invalid-url" | "wrong-host" | "http-error" | "too-large" | "empty-body" | "network-error";

export type PressManagerFetchResult =
  | { ok: true; bytes: Uint8Array; contentType: string | null }
  | { ok: false; reason: PressManagerFetchFailureReason; detail: string };

class BoundedResponseTooLargeError extends Error {}

/**
 * True streaming enforcement over a fetch Response body — the same
 * discipline src/server/editorial/media/body-limit.ts's readBoundedBody
 * applies to an inbound upload Request, adapted for an outbound fetch
 * Response instead (kept as a small local duplicate rather than reaching
 * into that production module from tooling — the two have different
 * trust postures: an inbound admin upload vs an outbound fetch to a third
 * party this codebase has never talked to before). Aborts the instant the
 * running byte count exceeds maxBytes, regardless of what Content-Length
 * claimed or omitted.
 */
async function readBoundedResponseBody(response: Response, maxBytes: number): Promise<Uint8Array> {
  const body = response.body;
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes)
        throw new BoundedResponseTooLargeError(`Response exceeds ${maxBytes} bytes`);
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

/**
 * Downloads a single PressManager-hosted cover image, bounded to the same
 * MAX_NATIVE_MEDIA_BYTES cap the real native-media upload pipeline already
 * enforces. This function ONLY fetches and bounds bytes — it never sniffs
 * MIME type, parses dimensions, hashes content, or writes anything; the
 * downloaded bytes are handed to the EXISTING createUploadMediaHandler
 * pipeline (see apply-core.ts) for all of that, so an HTML/error page, a
 * MIME/bytes mismatch, an unsupported format, or an oversized real image
 * all fail there, identically to a browser-driven upload, never here.
 *
 * Only accepts https://imagens.pressmanager.net/download URLs — the exact
 * host+path pair parse-pressmanager.ts/source.ts's own pressManagerImageUrls
 * already restricts related-image extraction to. This function does not
 * trust that a caller-supplied URL genuinely came from that extraction; it
 * re-validates independently rather than assuming.
 */
export async function fetchPressManagerImage(
  url: string,
  fetchImpl: FetchImpl = fetch,
  maxBytes: number = MAX_NATIVE_MEDIA_BYTES,
): Promise<PressManagerFetchResult> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, reason: "invalid-url", detail: `Not a valid URL: ${url}` };
  }
  if (parsed.protocol !== "https:")
    return { ok: false, reason: "invalid-url", detail: "Only https:// URLs are accepted." };
  if (parsed.hostname !== PRESSMANAGER_IMAGE_HOST || parsed.pathname !== "/download")
    return {
      ok: false,
      reason: "wrong-host",
      detail: `Expected ${PRESSMANAGER_IMAGE_HOST}/download, got ${parsed.hostname}${parsed.pathname}`,
    };

  let response: Response;
  try {
    response = await fetchImpl(parsed.toString(), { redirect: "follow" });
  } catch (error) {
    return {
      ok: false,
      reason: "network-error",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
  if (!response.ok)
    return {
      ok: false,
      reason: "http-error",
      detail: `HTTP ${response.status} ${response.statusText}`,
    };

  const declaredLength = response.headers.get("content-length");
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes)
      return {
        ok: false,
        reason: "too-large",
        detail: `Declared Content-Length ${parsedLength} exceeds ${maxBytes} bytes.`,
      };
  }

  let bytes: Uint8Array;
  try {
    bytes = await readBoundedResponseBody(response, maxBytes);
  } catch (error) {
    if (error instanceof BoundedResponseTooLargeError)
      return { ok: false, reason: "too-large", detail: error.message };
    return {
      ok: false,
      reason: "network-error",
      detail: error instanceof Error ? error.message : String(error),
    };
  }
  if (bytes.byteLength === 0)
    return { ok: false, reason: "empty-body", detail: "Response body was empty." };

  // Declared type only — never trusted as fact. The real upload handler
  // cross-checks this against a magic-byte sniff of the bytes themselves.
  return { ok: true, bytes, contentType: response.headers.get("content-type") };
}
