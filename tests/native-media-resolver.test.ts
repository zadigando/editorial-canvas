import assert from "node:assert/strict";
import { test } from "node:test";
import { createNativeMediaResolver } from "../src/rendering/editorial-document/resolve-native-media.ts";
import { resolveBodyImage } from "../src/rendering/editorial-document/media.ts";
import type { AnyEditorialMediaReference } from "../src/content/domain/document.ts";

const nativeReference: AnyEditorialMediaReference = {
  role: "body",
  source: "native",
  mediaId: "native-image:" + "a".repeat(64),
  alt: "Equipe em reunião",
  caption: [],
  sourceDimensions: { width: 640, height: 480 },
};
const legacyReference: AnyEditorialMediaReference = {
  role: "body",
  logicalId: "wp-media:1",
  originalUrl: "https://mmeditorial.com.br/wp-content/uploads/foto.jpg",
  alt: "Foto legada",
  caption: [],
  sourceDimensions: { width: 800, height: 600 },
  legacy: {
    wordpressId: 1,
    stagedMediaKey: "https://mmeditorial.com.br/|media|1",
    htmlDimensions: { width: 800, height: 600 },
    variants: [],
  },
};

test("resolves a native reference to a stable, same-origin, content-addressed URL using its own sourceDimensions", () => {
  const resolver = createNativeMediaResolver("https://mm-editorial.example.test");
  const result = resolver(nativeReference);
  assert.deepEqual(result, {
    src: `https://mm-editorial.example.test/media/${encodeURIComponent(nativeReference.mediaId)}`,
    intrinsicDimensions: { width: 640, height: 480 },
  });
});

test("is deterministic: the same reference and origin always produce the exact same result", () => {
  const resolver = createNativeMediaResolver("https://mm-editorial.example.test");
  const first = resolver(nativeReference);
  const second = resolver(nativeReference);
  assert.deepEqual(first, second);
});

test("performs no storage I/O: resolves correctly with zero D1/R2/network setup of any kind", () => {
  // No binding, no runtime context, no fetch mock — if this resolver needed
  // any storage access it would throw or hang here; it does neither.
  const resolver = createNativeMediaResolver("https://mm-editorial.example.test");
  const result = resolver(nativeReference);
  assert.ok(result);
  assert.equal(typeof result.src, "string");
});

test("returns a plain, synchronous value — never a Promise or thenable", () => {
  const resolver = createNativeMediaResolver("https://mm-editorial.example.test");
  const result = resolver(nativeReference);
  assert.equal(result instanceof Promise, false);
  assert.equal(typeof (result as { then?: unknown } | null)?.then, "undefined");
});

test("legacy (imported) references always resolve to null — out of scope for this resolver", () => {
  const resolver = createNativeMediaResolver("https://mm-editorial.example.test");
  assert.equal(resolver(legacyReference), null);
});

test("a native reference with a malformed mediaId resolves to null without constructing a URL", () => {
  const resolver = createNativeMediaResolver("https://mm-editorial.example.test");
  for (const malformedId of [
    "not-a-real-id",
    "native-image:short",
    "native-image:" + "g".repeat(64), // non-hex
    "native-image:" + "a".repeat(63), // one char short
    "",
  ]) {
    const malformed: AnyEditorialMediaReference = { ...nativeReference, mediaId: malformedId };
    assert.equal(resolver(malformed), null, malformedId);
  }
});

test("the resolved src passes the real renderer's own validation boundary end-to-end", () => {
  const resolver = createNativeMediaResolver("https://mm-editorial.example.test");
  const resolution = resolveBodyImage(nativeReference, resolver, "blocks.0.media");
  assert.deepEqual(resolution.diagnostics, []);
  assert.deepEqual(resolution.media, {
    src: `https://mm-editorial.example.test/media/${encodeURIComponent(nativeReference.mediaId)}`,
    intrinsicDimensions: { width: 640, height: 480 },
  });
});

test("a bare relative path (no origin) would be rejected by resolveBodyImage's own boundary — confirming why this resolver requires a real absolute origin", () => {
  const bareRelativeResolver = (reference: AnyEditorialMediaReference) =>
    "mediaId" in reference
      ? {
          src: `/media/${encodeURIComponent(reference.mediaId)}`,
          intrinsicDimensions: reference.sourceDimensions,
        }
      : null;
  const resolution = resolveBodyImage(nativeReference, bareRelativeResolver, "blocks.0.media");
  assert.equal(resolution.media, null);
  assert.equal(
    resolution.diagnostics.some((d) => d.code === "MEDIA_DESCRIPTOR_INVALID"),
    true,
  );
});

test("mediaId with characters needing encoding is safely percent-encoded in the URL path", () => {
  const resolver = createNativeMediaResolver("https://mm-editorial.example.test");
  const result = resolver(nativeReference);
  assert.ok(result);
  // ":" in "native-image:..." must not be a raw, unencoded path separator surprise.
  assert.match(result.src, /\/media\/native-image%3A[a-f0-9]{64}$/);
});
