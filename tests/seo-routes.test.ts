import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const CPF_PATTERN = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/;

const PLACEHOLDER_ROUTES = [
  "src/routes/clientes.tsx",
  "src/routes/cases.tsx",
  "src/routes/eventos.tsx",
  "src/routes/blog.tsx",
];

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

test("Homepage declares canonical, PUBLIC_INDEXABLE and WebSite+Organization JSON-LD", () => {
  const index = source("src/routes/index.tsx");
  assert.match(index, /indexability: "PUBLIC_INDEXABLE"/);
  assert.match(index, /canonicalPath: "\/"/);
  assert.match(index, /websiteJsonLd/);
  assert.match(index, /organizationJsonLd/);
});

test("Homepage visual composition is untouched by this SEO pass (component body unchanged)", () => {
  const index = source("src/routes/index.tsx");
  // These are the chapter markers from the frozen Home narrative; their
  // continued presence is evidence the component body was not touched,
  // only the head() metadata above it.
  for (const marker of [
    "01 — CAPA",
    "02 — EM CIRCULAÇÃO",
    "03 — A MM POR DENTRO",
    "04 — PROFUNDIDADE",
    "05 — NOVOS CAPÍTULOS",
    "06 — CONTATO",
  ]) {
    assert.ok(index.includes(marker), `missing frozen Home marker: ${marker}`);
  }
});

test("every placeholder route (Clientes/Cases/Eventos/Blog) is PUBLIC_NOINDEX with no canonical", () => {
  for (const path of PLACEHOLDER_ROUTES) {
    const code = source(path);
    assert.match(code, /indexability: "PUBLIC_NOINDEX"/, `${path} should be PUBLIC_NOINDEX`);
    assert.doesNotMatch(code, /canonicalPath/, `${path} must not declare a canonical`);
  }
});

test("production Releases placeholder is PUBLIC_NOINDEX by default (fixes prior missing-robots gap)", () => {
  const releases = source("src/routes/releases.tsx");
  assert.match(releases, /indexability: "PUBLIC_NOINDEX"/);
});

test("DEV Releases review still escalates to the strongest noindex,nofollow,noarchive directive", () => {
  const releases = source("src/routes/releases.tsx");
  assert.match(releases, /import\.meta\.env\.DEV[\s\S]*noindex, nofollow, noarchive/);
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
    ...PLACEHOLDER_ROUTES,
    "src/routes/releases.tsx",
  ]) {
    assert.doesNotMatch(source(path), /twitter:site|twitter:creator|sameAs/);
  }
});
