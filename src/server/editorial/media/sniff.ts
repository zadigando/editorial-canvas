/**
 * Identifies an image's real type and intrinsic dimensions from its own
 * bytes — never from a client-declared Content-Type or filename extension,
 * both of which are untrusted (see admin/media-upload.ts, which cross-checks
 * the declared Content-Type against this module's sniffed result and
 * rejects any mismatch). Every function here is pure, synchronous and
 * bounds-checked against truncated/malformed input: a short, corrupt or
 * unrecognized buffer returns null, it is never thrown and never read out
 * of range.
 *
 * Deliberately hand-written rather than a dependency: the three supported
 * formats' container headers are small, stable, well-documented binary
 * structures, and a bounds-checked, directly-reviewable ~150 lines here is
 * a smaller trust surface than a general-purpose image-processing library
 * pulled in for a handful of header fields.
 */

export type SupportedImageMimeType = "image/jpeg" | "image/png" | "image/webp";
export const SUPPORTED_IMAGE_MIME_TYPES: readonly SupportedImageMimeType[] = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

/** Returns null for anything that isn't exactly one of the three supported
 * formats — including SVG (XML text never matches any binary signature
 * below) and any other/unsupported/malformed input. */
export function sniffImageType(bytes: Uint8Array): SupportedImageMimeType | null {
  if (isJpeg(bytes)) return "image/jpeg";
  if (isPng(bytes)) return "image/png";
  if (isWebp(bytes)) return "image/webp";
  return null;
}

function isJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
function isPng(bytes: Uint8Array): boolean {
  return (
    bytes.length >= PNG_SIGNATURE.length && PNG_SIGNATURE.every((byte, i) => bytes[i] === byte)
  );
}

function isWebp(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  return (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 && // "RIFF"
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50 // "WEBP"
  );
}

export type ImageDimensions = { width: number; height: number };

/** Trustworthy intrinsic dimensions parsed from the file's own container
 * header. `mimeType` must already be the result of sniffImageType() on the
 * same bytes — this function does not re-sniff. */
export function parseImageDimensions(
  bytes: Uint8Array,
  mimeType: SupportedImageMimeType,
): ImageDimensions | null {
  switch (mimeType) {
    case "image/png":
      return parsePngDimensions(bytes);
    case "image/jpeg":
      return parseJpegDimensions(bytes);
    case "image/webp":
      return parseWebpDimensions(bytes);
  }
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! << 24) |
      (bytes[offset + 1]! << 16) |
      (bytes[offset + 2]! << 8) |
      bytes[offset + 3]!) >>>
    0
  );
}
function readUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}
function readUint24LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16);
}

/** A generous sanity bound, not a product limit — far beyond anything this
 * app would ever legitimately receive, but safely short of any
 * integer-overflow-adjacent territory, so a corrupted header full of
 * plausible-looking-but-wrong bytes is still rejected. */
function isPlausibleDimension(value: number): boolean {
  return Number.isInteger(value) && value > 0 && value <= 1_000_000;
}

/** PNG: 8-byte signature, then the IHDR chunk is always first —
 * 4-byte length + 4-byte "IHDR" + 4-byte width + 4-byte height (all big-endian). */
function parsePngDimensions(bytes: Uint8Array): ImageDimensions | null {
  if (bytes.length < 24) return null;
  if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52)
    return null; // "IHDR"
  const width = readUint32BE(bytes, 16);
  const height = readUint32BE(bytes, 20);
  return isPlausibleDimension(width) && isPlausibleDimension(height) ? { width, height } : null;
}

/**
 * JPEG: walks marker segments after the SOI (already confirmed by
 * sniffImageType) looking for a SOFn frame header, which carries the real
 * pixel dimensions. Bounded to 2000 segments against a crafted pathological
 * file (e.g. thousands of zero-payload markers); every read is
 * range-checked before use, and any inconsistency returns null rather than
 * reading past the buffer.
 */
function parseJpegDimensions(bytes: Uint8Array): ImageDimensions | null {
  let offset = 2; // past FFD8
  for (let iterations = 0; iterations < 2000; iterations++) {
    if (offset + 1 >= bytes.length) return null;
    if (bytes[offset] !== 0xff) return null;
    let marker = bytes[offset + 1]!;
    offset += 2;
    while (marker === 0xff) {
      // 0xFF fill bytes before the real marker byte.
      if (offset >= bytes.length) return null;
      marker = bytes[offset]!;
      offset += 1;
    }
    // Standalone (no length field) markers: SOI, TEM, RST0-RST7.
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9) return null; // EOI reached without finding a SOF segment
    if (offset + 1 >= bytes.length) return null;
    const length = (bytes[offset]! << 8) | bytes[offset + 1]!;
    if (length < 2) return null;
    // SOF0-SOF15 except DHT(0xC4)/JPG(0xC8)/DAC(0xCC).
    const isSof =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      if (offset + 6 >= bytes.length) return null;
      const height = (bytes[offset + 3]! << 8) | bytes[offset + 4]!;
      const width = (bytes[offset + 5]! << 8) | bytes[offset + 6]!;
      return isPlausibleDimension(width) && isPlausibleDimension(height) ? { width, height } : null;
    }
    offset += length;
  }
  return null;
}

/**
 * WebP: the container's chunk FourCC at offset 12 says which of the three
 * sub-formats this is; each has its own small, fixed-offset dimension
 * encoding inside the chunk payload (which starts at offset 20).
 */
function parseWebpDimensions(bytes: Uint8Array): ImageDimensions | null {
  // Only enough to read the FourCC here — each variant below checks its own,
  // different minimum length before reading its payload (VP8L's is
  // genuinely shorter than VP8X's/VP8 's; a single blanket minimum across
  // all three would wrongly reject a real, complete, minimal VP8L file).
  if (bytes.length < 16) return null;
  const chunk = String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
  if (chunk === "VP8X") {
    // 1 byte flags + 3 reserved, then 3-byte width-1 and 3-byte height-1 (both little-endian).
    if (bytes.length < 30) return null;
    const width = readUint24LE(bytes, 24) + 1;
    const height = readUint24LE(bytes, 27) + 1;
    return isPlausibleDimension(width) && isPlausibleDimension(height) ? { width, height } : null;
  }
  if (chunk === "VP8L") {
    if (bytes.length < 25) return null;
    if (bytes[20] !== 0x2f) return null; // lossless signature byte
    const bits = bytes[21]! | (bytes[22]! << 8) | (bytes[23]! << 16) | (bytes[24]! << 24);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >>> 14) & 0x3fff) + 1;
    return isPlausibleDimension(width) && isPlausibleDimension(height) ? { width, height } : null;
  }
  if (chunk === "VP8 ") {
    // 3-byte frame tag, then the 3-byte start code 0x9D 0x01 0x2A, then
    // 14-bit width + 2-bit scale and 14-bit height + 2-bit scale (both LE u16).
    if (bytes.length < 30) return null;
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    const width = readUint16LE(bytes, 26) & 0x3fff;
    const height = readUint16LE(bytes, 28) & 0x3fff;
    return isPlausibleDimension(width) && isPlausibleDimension(height) ? { width, height } : null;
  }
  return null;
}
