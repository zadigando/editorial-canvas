import assert from "node:assert/strict";
import { test } from "node:test";
import { absoluteUrl, SITE_ORIGIN, GLOBAL_OG_IMAGE, FAVICON_PATH } from "../src/seo/site.ts";

test("SITE_ORIGIN is the configured mmeditorial.com.br origin, no trailing slash", () => {
  assert.equal(SITE_ORIGIN, "https://mmeditorial.com.br");
});

test("absoluteUrl builds a single-slash-joined URL for the root path", () => {
  assert.equal(absoluteUrl("/"), "https://mmeditorial.com.br/");
});

test("absoluteUrl builds a single-slash-joined URL for nested paths", () => {
  assert.equal(absoluteUrl("/clientes"), "https://mmeditorial.com.br/clientes");
  assert.equal(absoluteUrl("clientes"), "https://mmeditorial.com.br/clientes");
});

test("absoluteUrl never produces a double slash after the hostname", () => {
  for (const path of ["/", "/releases/some-slug", "/", "//already-double"]) {
    const url = absoluteUrl(path);
    assert.doesNotMatch(url.replace("https://", ""), /\/\//);
  }
});

test("absoluteUrl passes through an already-absolute URL untouched", () => {
  assert.equal(absoluteUrl("https://mmeditorial.com.br/x"), "https://mmeditorial.com.br/x");
});

test("absoluteUrl never emits a workers.dev or non-https origin", () => {
  for (const path of ["/", "/clientes", "/releases/x"]) {
    const url = absoluteUrl(path);
    assert.match(url, /^https:\/\/mmeditorial\.com\.br/);
    assert.doesNotMatch(url, /workers\.dev/);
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
