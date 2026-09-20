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

test("Serviços (temporarily standing in for Eventos) is present and consistent across desktop, drawer and footer navigation sources", () => {
  // Polish round (Marcel), TEMPORARY while the Event inventory stays
  // empty: the nav item that pointed at /eventos became "Serviços" →
  // /servicos in both collections (see config/site.ts's own comments and
  // tests/eventos-navigation.test.ts for the full coverage of this swap).
  // The /eventos ROUTE itself remains real and untouched (see "direct
  // eventos route remains present" below) — only its top-level nav link
  // is temporarily gone.
  // Cases was later removed too (Marcel review-round feedback, TEMPORARY —
  // see tests/cases-navigation.test.ts for the full coverage of that swap).
  assert.deepEqual(
    primaryNavigation.map((item) => item.label),
    ["Quem somos", "Clientes", "Serviços", "Releases", "Blog"],
  );
  assert.deepEqual(
    navigation.map((item) => item.label),
    ["Quem somos", "Serviços", "Clientes", "Releases", "Blog"],
  );
  const servicos = { label: "Serviços", to: "/servicos", hash: undefined };
  assert.deepEqual(
    primaryNavigation.find((item) => item.label === "Serviços"),
    servicos,
  );
  assert.deepEqual(
    navigation.find((item) => item.label === "Serviços"),
    servicos,
  );
  assert.equal(
    primaryNavigation.find((item) => (item.label as string) === "Eventos"),
    undefined,
  );
  assert.equal(
    navigation.find((item) => (item.label as string) === "Eventos"),
    undefined,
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

test("static sitemap adds only quem-somos and servicos as unconditionally stable routes; Clientes/Cases/Releases/Blog later joined /eventos as data-aware archives", () => {
  // /eventos, /clientes, /cases, /releases and /blog are all intentionally
  // absent from SITE_ROUTES: /eventos was already data-aware at runtime
  // since Slice D, and Clientes/Cases/Releases/Blog joined that same
  // pattern in a later launch-hardening pass (see
  // server/editorial/sitemap.ts and tests/editorial-sitemap.test.ts)
  // rather than staying hardcoded stable entries. /servicos (Communication
  // Services round) is a real static institutional page, not data-aware —
  // see tests/communication-services.test.ts for its own dedicated coverage.
  assert.deepEqual(
    SITE_ROUTES.map((route) => route.path),
    ["/", "/quem-somos", "/servicos"],
  );
  assert.deepEqual(sitemapUrls(), [
    "https://mmeditorial.com.br/",
    "https://mmeditorial.com.br/quem-somos",
    "https://mmeditorial.com.br/servicos",
  ]);
  assert.ok(!SITE_ROUTES.some((route) => route.path.includes(":")));
});
