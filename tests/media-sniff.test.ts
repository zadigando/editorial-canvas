import assert from "node:assert/strict";
import { test } from "node:test";
import { sniffImageType, parseImageDimensions } from "../src/server/editorial/media/sniff.ts";
import {
  minimalPng,
  pngWithWrongFirstChunk,
  minimalJpeg,
  truncatedJpeg,
  minimalWebpVp8,
  minimalWebpVp8l,
  minimalWebpVp8x,
  svgBytes,
  plainTextBytes,
} from "./helpers/image-fixtures.ts";

test("real JPEG/PNG/WebP bytes are sniffed to the correct type", () => {
  assert.equal(sniffImageType(minimalJpeg(10, 10)), "image/jpeg");
  assert.equal(sniffImageType(minimalPng(10, 10)), "image/png");
  assert.equal(sniffImageType(minimalWebpVp8(10, 10)), "image/webp");
  assert.equal(sniffImageType(minimalWebpVp8l(10, 10)), "image/webp");
  assert.equal(sniffImageType(minimalWebpVp8x(10, 10)), "image/webp");
});

test("SVG and arbitrary non-image bytes never sniff as a supported type", () => {
  assert.equal(sniffImageType(svgBytes()), null);
  assert.equal(sniffImageType(plainTextBytes()), null);
  assert.equal(sniffImageType(new Uint8Array(0)), null);
});

test("a GIF signature (an unsupported but real image format) is not accepted", () => {
  const gif = new TextEncoder().encode("GIF89a");
  assert.equal(sniffImageType(gif), null);
});

test("dimensions are parsed correctly for every supported format/variant", () => {
  assert.deepEqual(parseImageDimensions(minimalPng(37, 21), "image/png"), {
    width: 37,
    height: 21,
  });
  assert.deepEqual(parseImageDimensions(minimalJpeg(640, 480), "image/jpeg"), {
    width: 640,
    height: 480,
  });
  assert.deepEqual(parseImageDimensions(minimalWebpVp8(123, 45), "image/webp"), {
    width: 123,
    height: 45,
  });
  assert.deepEqual(parseImageDimensions(minimalWebpVp8l(300, 200), "image/webp"), {
    width: 300,
    height: 200,
  });
  assert.deepEqual(parseImageDimensions(minimalWebpVp8x(1024, 768), "image/webp"), {
    width: 1024,
    height: 768,
  });
});

test("large but plausible dimensions round-trip exactly (near the 14-bit WebP ceiling)", () => {
  assert.deepEqual(parseImageDimensions(minimalWebpVp8(16383, 16383), "image/webp"), {
    width: 16383,
    height: 16383,
  });
});

test("truncated/malformed headers return null, never throw", () => {
  assert.equal(parseImageDimensions(truncatedJpeg(), "image/jpeg"), null);
  assert.equal(parseImageDimensions(new Uint8Array(3), "image/png"), null);
  assert.equal(parseImageDimensions(new Uint8Array(3), "image/webp"), null);
  assert.equal(parseImageDimensions(pngWithWrongFirstChunk(), "image/png"), null);
  // A JPEG with a real SOI but nothing but padding/fill bytes after it.
  assert.equal(
    parseImageDimensions(new Uint8Array([0xff, 0xd8, 0xff, 0xff, 0xff]), "image/jpeg"),
    null,
  );
});

test("a JPEG that reaches EOI without ever declaring a SOF segment returns null", () => {
  assert.equal(parseImageDimensions(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), "image/jpeg"), null);
});

test("a crafted JPEG with thousands of zero-effect markers cannot hang or crash the parser", () => {
  const markers: number[] = [0xff, 0xd8];
  for (let i = 0; i < 5000; i++) markers.push(0xff, 0xe0, 0x00, 0x02); // APPn, length 2 (no payload)
  assert.equal(parseImageDimensions(new Uint8Array(markers), "image/jpeg"), null);
});

test("an unrecognized WebP chunk FourCC (neither VP8 , VP8L nor VP8X) returns null", () => {
  const bytes = new Uint8Array(30);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0); // "RIFF"
  bytes.set([0x57, 0x45, 0x42, 0x50], 8); // "WEBP"
  bytes.set([0x41, 0x4e, 0x49, 0x4d], 12); // "ANIM" — not a dimension-bearing chunk
  assert.equal(parseImageDimensions(bytes, "image/webp"), null);
});
