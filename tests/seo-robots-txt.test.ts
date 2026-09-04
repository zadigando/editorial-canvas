import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SITE_ORIGIN } from "../src/seo/site.ts";

const robotsTxt = () => readFileSync(new URL("../public/robots.txt", import.meta.url), "utf8");

test("robots.txt allows crawling for all agents", () => {
  const lines = robotsTxt()
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  assert.ok(lines.includes("User-agent: *"));
  assert.ok(lines.includes("Allow: /"));
});

test("robots.txt declares an absolute Sitemap directive matching the configured origin", () => {
  assert.match(robotsTxt(), new RegExp(`Sitemap: ${SITE_ORIGIN}/sitemap\\.xml`));
});

test("robots.txt does not Disallow anything — review/dev content is protected by noindex and environment, not robots.txt", () => {
  assert.doesNotMatch(robotsTxt(), /Disallow/);
});

test("robots.txt does not reference a workers.dev or non-production host", () => {
  assert.doesNotMatch(robotsTxt(), /workers\.dev/);
});
