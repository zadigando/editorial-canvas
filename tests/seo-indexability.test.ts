import assert from "node:assert/strict";
import { test } from "node:test";
import { robotsContent, isSitemapEligible } from "../src/seo/indexability.ts";

test("PUBLIC_INDEXABLE allows indexing and following, with large image previews", () => {
  assert.equal(robotsContent("PUBLIC_INDEXABLE"), "index, follow, max-image-preview:large");
});

test("PUBLIC_NOINDEX stays crawlable (follow) but excluded from the index", () => {
  assert.equal(robotsContent("PUBLIC_NOINDEX"), "noindex, follow");
});

test("REVIEW_NOINDEX is the strongest directive: noindex, nofollow, noarchive", () => {
  assert.equal(robotsContent("REVIEW_NOINDEX"), "noindex, nofollow, noarchive");
});

test("only PUBLIC_INDEXABLE is sitemap-eligible", () => {
  assert.equal(isSitemapEligible("PUBLIC_INDEXABLE"), true);
  assert.equal(isSitemapEligible("PUBLIC_NOINDEX"), false);
  assert.equal(isSitemapEligible("REVIEW_NOINDEX"), false);
});

test("staging forces PUBLIC_INDEXABLE and PUBLIC_NOINDEX up to exactly noindex, nofollow", () => {
  assert.equal(robotsContent("PUBLIC_INDEXABLE", true), "noindex, nofollow");
  assert.equal(robotsContent("PUBLIC_NOINDEX", true), "noindex, nofollow");
});

test("staging never weakens the already-stronger REVIEW_NOINDEX directive", () => {
  assert.equal(robotsContent("REVIEW_NOINDEX", true), "noindex, nofollow, noarchive");
});

test("staging defaults to off — omitting the argument matches passing false", () => {
  for (const indexability of ["PUBLIC_INDEXABLE", "PUBLIC_NOINDEX", "REVIEW_NOINDEX"] as const) {
    assert.equal(robotsContent(indexability), robotsContent(indexability, false));
  }
});
