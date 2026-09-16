import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { navigation, primaryNavigation } from "../src/config/site.ts";
import { buildAboutSeo } from "../src/seo/about.ts";
import { SITE_ROUTES, sitemapUrls } from "../src/seo/sitemap.ts";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function metaContent(
  meta: ReadonlyArray<Record<string, unknown>>,
  key: "name" | "property",
  value: string,
) {
  return meta.find((entry) => entry[key] === value)?.["content"];
}

function hasJsonLd(meta: ReadonlyArray<Record<string, unknown>>) {
  return meta.some((entry) => "script:ld+json" in entry);
}

test("quem-somos final production keeps public identity and Organization structured data", () => {
  const { meta, links } = buildAboutSeo({
    development: false,
    presentation: false,
    staging: false,
  });
  const records = meta as Record<string, unknown>[];

  assert.equal(metaContent(records, "name", "robots"), "index, follow, max-image-preview:large");
  assert.deepEqual(links, [{ rel: "canonical", href: "https://mmeditorial.com.br/quem-somos" }]);
  assert.equal(metaContent(records, "property", "og:url"), "https://mmeditorial.com.br/quem-somos");
  assert.ok(metaContent(records, "property", "og:title"));
  assert.ok(metaContent(records, "name", "twitter:title"));
  assert.equal(hasJsonLd(records), true);
});

test("quem-somos route passes all three environment axes to the shared SEO contract", () => {
  const route = source("src/routes/quem-somos.tsx");

  assert.match(route, /buildAboutSeo/);
  assert.match(route, /development: import\.meta\.env\.DEV/);
  assert.match(route, /presentation: import\.meta\.env\.VITE_PRESENTATION_MODE === "true"/);
  assert.match(route, /staging: import\.meta\.env\.VITE_STAGING_MODE === "true"/);
  assert.doesNotMatch(route, /canonicalPath:|organizationJsonLd/);
});

test("quem-somos presentation is review-only and emits no final-public identity", () => {
  const { meta, links } = buildAboutSeo({
    development: false,
    presentation: true,
    staging: false,
  });
  const records = meta as Record<string, unknown>[];

  assert.equal(metaContent(records, "name", "robots"), "noindex, nofollow, noarchive");
  assert.deepEqual(links, []);
  assert.equal(metaContent(records, "property", "og:url"), undefined);
  assert.equal(hasJsonLd(records), false);
  assert.doesNotMatch(JSON.stringify({ meta, links }), /mmeditorial\.com\.br/);
});

test("quem-somos development stays a useful review surface rather than final production", () => {
  const { meta, links } = buildAboutSeo({
    development: true,
    presentation: false,
    staging: false,
  });
  const records = meta as Record<string, unknown>[];

  assert.equal(metaContent(records, "name", "robots"), "noindex, nofollow, noarchive");
  assert.deepEqual(links, []);
  assert.equal(metaContent(records, "property", "og:url"), undefined);
  assert.equal(hasJsonLd(records), false);
});

test("quem-somos staging remains noindex/nofollow without final-public identity", () => {
  const { meta, links } = buildAboutSeo({
    development: false,
    presentation: false,
    staging: true,
  });
  const records = meta as Record<string, unknown>[];

  assert.equal(metaContent(records, "name", "robots"), "noindex, nofollow");
  assert.deepEqual(links, []);
  assert.equal(metaContent(records, "property", "og:url"), undefined);
  assert.equal(hasJsonLd(records), false);
});

test("Eventos is present in desktop, drawer and footer navigation sources (client-required launch area)", () => {
  assert.deepEqual(
    primaryNavigation.map((item) => item.label),
    ["Quem somos", "Clientes", "Cases", "Eventos", "Releases", "Blog"],
  );
  assert.deepEqual(
    navigation.map((item) => item.label),
    ["Quem somos", "O que fazemos", "Clientes", "Cases", "Eventos", "Releases", "Blog"],
  );
  const eventos = { label: "Eventos", to: "/eventos", hash: undefined };
  assert.deepEqual(
    primaryNavigation.find((item) => item.label === "Eventos"),
    eventos,
  );
  assert.deepEqual(
    navigation.find((item) => item.label === "Eventos"),
    eventos,
  );

  const header = source("src/components/layout/Header.tsx");
  const footer = source("src/components/layout/Footer.tsx");
  assert.match(header, /primaryNavigation\.map/);
  assert.match(header, /navigation\.map/);
  assert.match(footer, /navigation\.map/);
});

test("direct eventos route remains present", () => {
  // Slice D later replaced the placeholder with real, data-aware public
  // delivery — see tests/public-events.test.ts for its own indexability/
  // canonical coverage.
  const eventsRoute = source("src/routes/eventos.tsx");
  const routeTree = source("src/routeTree.gen.ts");

  assert.match(eventsRoute, /createFileRoute\("\/eventos"\)/);
  assert.match(routeTree, /'\/eventos'/);
});

test("static sitemap adds only quem-somos and keeps every existing stable route", () => {
  // /eventos is intentionally absent from SITE_ROUTES since Slice D made
  // its sitemap eligibility data-aware at runtime (see
  // server/editorial/sitemap.ts and tests/public-events.test.ts) rather
  // than a hardcoded stable entry.
  assert.deepEqual(
    SITE_ROUTES.map((route) => route.path),
    ["/", "/quem-somos", "/clientes", "/cases", "/releases", "/blog"],
  );
  assert.deepEqual(sitemapUrls(), [
    "https://mmeditorial.com.br/",
    "https://mmeditorial.com.br/quem-somos",
    "https://mmeditorial.com.br/clientes",
    "https://mmeditorial.com.br/cases",
    "https://mmeditorial.com.br/releases",
    "https://mmeditorial.com.br/blog",
  ]);
  assert.ok(!SITE_ROUTES.some((route) => route.path.includes(":")));
});
