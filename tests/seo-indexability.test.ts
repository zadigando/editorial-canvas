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
