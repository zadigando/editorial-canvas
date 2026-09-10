/**
 * Native media identity: "native-image:<sha256-hex-of-the-uploaded-bytes>".
 * Same bytes always produce the same mediaId; different bytes always
 * produce a different one — identity IS content, never a client-chosen or
 * filename-derived value. This is what makes identical-byte re-uploads a
 * safe, free no-op (see persistence/media-assets.ts) and what makes the
 * delivery route's immutable caching correct forever (see limits.ts).
 */
const NATIVE_MEDIA_ID_PREFIX = "native-image:";
const HEX_64 = /^[0-9a-f]{64}$/;

export function isValidContentHash(value: string): boolean {
  return HEX_64.test(value);
}

export function nativeMediaId(contentHashHex: string): string {
  if (!isValidContentHash(contentHashHex))
    throw new Error("Expected a 64-character lowercase hex SHA-256 digest");
  return `${NATIVE_MEDIA_ID_PREFIX}${contentHashHex}`;
}

/** The one check every caller accepting an external mediaId (the delivery
 * route, a future admin insert path) must run before doing anything else
 * with it — never pass an unvalidated string into a DB lookup or object key. */
export function isValidNativeMediaId(value: string): boolean {
  return (
    value.startsWith(NATIVE_MEDIA_ID_PREFIX) &&
    isValidContentHash(value.slice(NATIVE_MEDIA_ID_PREFIX.length))
  );
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  // A copy via the TypedArray constructor is always ArrayBuffer-backed
  // (never SharedArrayBuffer), satisfying crypto.subtle.digest()'s stricter
  // BufferSource typing regardless of the caller's own buffer type.
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * The R2 object key — always server-derived from the validated mediaId
 * itself, never from a client-supplied filename or any other request input.
 * Structurally immune to path traversal: the only characters that can ever
 * appear are the fixed "native/" prefix and 64 lowercase hex digits.
 */
export function mediaObjectKey(mediaId: string): string {
  if (!isValidNativeMediaId(mediaId)) throw new Error("Invalid native media id");
  return `native/${mediaId.slice(NATIVE_MEDIA_ID_PREFIX.length)}`;
}
