import { deflateSync } from "node:zlib";

/**
 * Hand-built, minimal but format-correct image fixtures for testing
 * src/server/editorial/media/sniff.ts and the upload endpoint against real
 * container structure — not decodable photographs (no meaningful pixel
 * data), but exactly what this app's own parser inspects: a real signature
 * plus a real, correctly-encoded header carrying the given dimensions.
 */

function concatBytes(...parts: (Uint8Array | number[])[]): Uint8Array {
  const arrays = parts.map((part) => (part instanceof Uint8Array ? part : new Uint8Array(part)));
  const total = arrays.reduce((sum, array) => sum + array.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const array of arrays) {
    out.set(array, offset);
    offset += array.length;
  }
  return out;
}
function uint32BE(value: number): number[] {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}
function uint16BE(value: number): number[] {
  return [(value >>> 8) & 0xff, value & 0xff];
}
function uint16LE(value: number): number[] {
  return [value & 0xff, (value >>> 8) & 0xff];
}
function uint24LE(value: number): number[] {
  return [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff];
}
function uint32LE(value: number): number[] {
  return [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff];
}
function ascii(text: string): number[] {
  return [...text].map((character) => character.charCodeAt(0));
}

// --- PNG ---

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const body = concatBytes(ascii(type), data);
  return concatBytes(uint32BE(data.length), body, uint32BE(crc32(body)));
}
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A real, fully valid (not just header-plausible) 8-bit grayscale PNG. */
export function minimalPng(width: number, height: number): Uint8Array {
  const ihdr = concatBytes(uint32BE(width), uint32BE(height), [8, 0, 0, 0, 0]);
  const raw = new Uint8Array(height * (1 + width)); // one filter byte + `width` samples per row
  return concatBytes(
    PNG_SIGNATURE,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", new Uint8Array(0)),
  );
}

/** A PNG signature followed by a chunk that is NOT IHDR — a real file could
 * never start this way; exercises the "chunk type mismatch" rejection. */
export function pngWithWrongFirstChunk(): Uint8Array {
  return concatBytes(PNG_SIGNATURE, pngChunk("IDAT", new Uint8Array(4)));
}

// --- JPEG ---

/** A minimal, parser-valid JPEG: a real SOI + a real SOF0 frame header
 * carrying the given dimensions. Not a decodable photograph (no scan
 * data/EOI payload) — this app never decodes pixel data, only reads the
 * container header, so this is accurate for what it tests. */
export function minimalJpeg(width: number, height: number): Uint8Array {
  const sof0Payload = concatBytes([8], uint16BE(height), uint16BE(width), [1, 1, 0x11, 0]);
  const sof0 = concatBytes([0xff, 0xc0], uint16BE(sof0Payload.length + 2), sof0Payload);
  return concatBytes([0xff, 0xd8], sof0, [0xff, 0xd9]);
}

/** Just the 3-byte JPEG signature — a plausible "connection dropped
 * mid-upload" truncation with nothing else to parse. */
export function truncatedJpeg(): Uint8Array {
  return new Uint8Array([0xff, 0xd8, 0xff]);
}

// --- WebP ---

function riffContainer(fourCC: string, chunkData: Uint8Array): Uint8Array {
  const body = concatBytes(ascii("WEBP"), ascii(fourCC), uint32LE(chunkData.length), chunkData);
  const padded = chunkData.length % 2 === 1 ? concatBytes(body, [0]) : body;
  return concatBytes(ascii("RIFF"), uint32LE(padded.length), padded);
}

export function minimalWebpVp8x(width: number, height: number): Uint8Array {
  const payload = concatBytes([0, 0, 0, 0], uint24LE(width - 1), uint24LE(height - 1));
  return riffContainer("VP8X", payload);
}
export function minimalWebpVp8l(width: number, height: number): Uint8Array {
  const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
  const payload = concatBytes([0x2f], uint32LE(bits));
  return riffContainer("VP8L", payload);
}
export function minimalWebpVp8(width: number, height: number): Uint8Array {
  const payload = concatBytes(
    [0x10, 0x00, 0x00],
    [0x9d, 0x01, 0x2a],
    uint16LE(width & 0x3fff),
    uint16LE(height & 0x3fff),
  );
  return riffContainer("VP8 ", payload);
}

// --- Non-images ---

export function svgBytes(): Uint8Array {
  return new TextEncoder().encode(
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
  );
}
export function plainTextBytes(): Uint8Array {
  return new TextEncoder().encode("definitely not an image");
}
