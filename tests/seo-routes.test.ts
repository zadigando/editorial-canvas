import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const CPF_PATTERN = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/;

const PLACEHOLDER_ROUTES = ["src/routes/eventos.tsx"];

test("root route wires the real favicon and a global OG image fallback", () => {
  const root = source("src/routes/__root.tsx");
  assert.match(root, /rel: "icon", href: FAVICON_PATH/);
  assert.match(root, /og:image/);
  assert.match(root, /og:site_name/);
  assert.match(root, /twitter:card/);
});

test("root route computes robots from real not-found state, not a hardcoded value", () => {
  const root = source("src/routes/__root.tsx");
  assert.match(root, /globalNotFound|status === "notFound"/);
  assert.match(root, /noindex, follow/);
  assert.match(root, /index, follow, max-image-preview:large/);
});

test("root route does not declare Homepage-only structured data (keeps it page-scoped)", () => {
  assert.doesNotMatch(source("src/routes/__root.tsx"), /script:ld\+json/);
});

test("Homepage delegates metadata to the presentation-aware Home SEO contract", () => {
  const index = source("src/routes/index.tsx");
  assert.match(index, /buildHomeSeo/);
  assert.match(index, /VITE_PRESENTATION_MODE/);
  assert.doesNotMatch(index, /from "@\/seo\/structured-data"|canonicalPath:/);
});

test("every remaining placeholder route is PUBLIC_NOINDEX with no canonical", () => {
  for (const path of PLACEHOLDER_ROUTES) {
    const code = source(path);
    assert.match(code, /indexability: "PUBLIC_NOINDEX"/, `${path} should be PUBLIC_NOINDEX`);
    assert.doesNotMatch(code, /canonicalPath/, `${path} must not declare a canonical`);
  }
});

test("finished Clients, Cases, Releases and Blog archives delegate environment-aware public metadata", () => {
  for (const path of [
    "src/routes/clientes.tsx",
    "src/routes/cases.tsx",
    "src/routes/releases.tsx",
    "src/routes/blog.tsx",
  ]) {
    const route = source(path);
    assert.match(route, /(?:organization|case|public)ArchiveHead/);
    assert.match(route, /VITE_STAGING_MODE/);
    assert.match(route, /VITE_PRESENTATION_MODE/);
  }
});

test("DEV Releases review still escalates to the strongest noindex,nofollow,noarchive directive", () => {
  const seo = source("src/public-editorial/seo.ts");
  assert.match(seo, /options\.development[\s\S]*REVIEW_NOINDEX/);
});

test("review article route is unchanged: still unconditionally noindex,nofollow,noarchive with no canonical", () => {
  const slugRoute = source("src/routes/releases_.$slug.tsx");
  assert.match(slugRoute, /noindex, nofollow, noarchive/);
  assert.doesNotMatch(slugRoute, /rel:\s*"canonical"/);
  assert.doesNotMatch(slugRoute, /PUBLIC_INDEXABLE|buildPageMeta/);
});

test("no CPF pattern in any route file touched by this SEO pass", () => {
  for (const path of [
    "src/routes/__root.tsx",
    "src/routes/index.tsx",
    "src/routes/clientes.tsx",
    ...PLACEHOLDER_ROUTES,
    "src/routes/releases.tsx",
    "src/routes/releases_.$slug.tsx",
  ]) {
    assert.doesNotMatch(source(path), CPF_PATTERN);
  }
});

test("no route file fabricates contacts, social links or current-client claims via SEO code", () => {
  for (const path of [
    "src/routes/__root.tsx",
    "src/routes/index.tsx",
    "src/routes/clientes.tsx",
    ...PLACEHOLDER_ROUTES,
    "src/routes/releases.tsx",
  ]) {
    assert.doesNotMatch(source(path), /twitter:site|twitter:creator|sameAs/);
  }
});
