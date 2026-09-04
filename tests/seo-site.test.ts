import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { absoluteUrl, SITE_ORIGIN, GLOBAL_OG_IMAGE, FAVICON_PATH } from "../src/seo/site.ts";

/**
 * Parses an .ico file's ICONDIR + ICONDIRENTRY structures directly
 * (https://en.wikipedia.org/wiki/ICO_(file_format)#Icon_resource_structure)
 * rather than trusting `file`'s one-line summary, which only names the
 * first couple of embedded resources it finds and previously caused this
 * doc/test to under-report the committed favicon's actual sizes.
 */
function readIcoEntrySizes(buffer: Buffer): Array<{ width: number; height: number }> {
  const count = buffer.readUInt16LE(4);
  const sizes: Array<{ width: number; height: number }> = [];
  for (let i = 0; i < count; i++) {
    const offset = 6 + i * 16;
    const rawWidth = buffer.readUInt8(offset);
    const rawHeight = buffer.readUInt8(offset + 1);
    // 0 in an ICO directory entry means 256 (the byte field can't hold 256 itself).
    sizes.push({
      width: rawWidth === 0 ? 256 : rawWidth,
      height: rawHeight === 0 ? 256 : rawHeight,
    });
  }
  return sizes;
}

test("SITE_ORIGIN is the configured mmeditorial.com.br origin, no trailing slash, https", () => {
  assert.equal(SITE_ORIGIN, "https://mmeditorial.com.br");
  assert.match(SITE_ORIGIN, /^https:\/\//);
});

test("absoluteUrl builds the root URL", () => {
  assert.equal(absoluteUrl("/"), "https://mmeditorial.com.br/");
});

test("absoluteUrl accepts a leading-slash nested path", () => {
  assert.equal(absoluteUrl("/clientes"), "https://mmeditorial.com.br/clientes");
});

test("absoluteUrl accepts a path with no leading slash", () => {
  assert.equal(absoluteUrl("clientes"), "https://mmeditorial.com.br/clientes");
});

test("absoluteUrl never produces a double slash after the hostname for any accepted path shape", () => {
  for (const path of ["/", "/releases/some-slug", "clientes", "/clientes/"]) {
    const url = absoluteUrl(path);
    assert.doesNotMatch(url.replace("https://", ""), /\/\//);
  }
});

test("absoluteUrl always targets the https configured origin", () => {
  for (const path of ["/", "/clientes", "/releases/x"]) {
    assert.match(absoluteUrl(path), /^https:\/\/mmeditorial\.com\.br/);
  }
});

// --- Rejection: absoluteUrl only accepts application paths, never an
// already-absolute URL — see src/seo/site.ts for why this is fail-fast
// rather than a silent passthrough/rewrite.

test("absoluteUrl rejects an arbitrary external absolute URL", () => {
  assert.throws(() => absoluteUrl("https://example.com/x"), /absolute URL/);
});

test("absoluteUrl rejects an http (non-https) absolute origin, even the correct host", () => {
  assert.throws(() => absoluteUrl("http://mmeditorial.com.br/x"), /absolute URL/);
});

test("absoluteUrl rejects a workers.dev origin", () => {
  assert.throws(() => absoluteUrl("https://foo.workers.dev/x"), /absolute URL/);
});

test("absoluteUrl rejects a localhost origin", () => {
  assert.throws(() => absoluteUrl("http://localhost:8080/x"), /absolute URL/);
});

test("absoluteUrl rejects a protocol-relative URL", () => {
  assert.throws(() => absoluteUrl("//foo.com/x"), /absolute URL/);
});

test("absoluteUrl never emits a workers.dev, localhost or foreign origin for any valid path input", () => {
  for (const path of ["/", "/clientes", "/releases/x", "releases/x"]) {
    const url = absoluteUrl(path);
    assert.doesNotMatch(url, /workers\.dev|localhost|example\.com/);
  }
});

test("global OG image points at the actual shipped asset with its real, verified dimensions", () => {
  assert.equal(GLOBAL_OG_IMAGE.path, "/og-image.png");
  // Verified via `file`/pixel inspection of public/og-image.png during
  // this SEO pass — not the commonly-quoted 1200x630 figure, but the
  // same ~1.91:1 Open Graph aspect ratio.
  assert.equal(GLOBAL_OG_IMAGE.width, 1731);
  assert.equal(GLOBAL_OG_IMAGE.height, 909);
  assert.ok(Math.abs(GLOBAL_OG_IMAGE.width / GLOBAL_OG_IMAGE.height - 1200 / 630) < 0.01);
});

test("favicon path matches the shipped public/favicon.ico", () => {
  assert.equal(FAVICON_PATH, "/favicon.ico");
});

test("committed favicon.ico embeds the full expected 7-size set (16 through 256px)", () => {
  const buffer = readFileSync(new URL("../public/favicon.ico", import.meta.url));
  const sizes = readIcoEntrySizes(buffer);
  const squareSizes = sizes
    .filter((s) => s.width === s.height)
    .map((s) => s.width)
    .sort((a, b) => a - b);
  assert.deepEqual(squareSizes, [16, 24, 32, 48, 64, 128, 256]);
});
