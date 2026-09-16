import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { navigation, primaryNavigation } from "../src/config/site.ts";
import { SITE_ROUTES, sitemapUrls } from "../src/seo/sitemap.ts";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// The project owner clarified: Eventos must be a visible public site area
// (client requirement), correcting Launch Closure Slice 1's decision to hide
// it from navigation entirely. This restored navigation visibility first;
// the persistent Event CMS (Slices A-D, including real public delivery at
// /eventos and /eventos/$slug) followed later — see tests/public-events.test.ts
// for that slice's own coverage. The three tests below that used to assert
// "no Event CMS/indexability exists yet" were updated to reflect that
// deliberate, later change rather than left asserting a now-false premise.

test("navigation (footer + mobile drawer) includes Eventos pointing at /eventos with no hash", () => {
  const item = navigation.find((entry) => entry.label === "Eventos");
  assert.ok(item, "Eventos missing from navigation");
  assert.deepEqual(item, { label: "Eventos", to: "/eventos", hash: undefined });
});

test("primaryNavigation (desktop header) includes Eventos pointing at /eventos with no hash", () => {
  const item = primaryNavigation.find((entry) => entry.label === "Eventos");
  assert.ok(item, "Eventos missing from primaryNavigation");
  assert.deepEqual(item, { label: "Eventos", to: "/eventos", hash: undefined });
});

test("Eventos reaches the desktop header through primaryNavigation — no second navigation source", () => {
  const header = source("src/components/layout/Header.tsx");
  const desktopNav = header.slice(
    header.indexOf('aria-label="Navegação principal"'),
    header.indexOf('aria-label="Navegação móvel"'),
  );
  assert.match(desktopNav, /primaryNavigation\.map/);
  assert.doesNotMatch(desktopNav, /\{\s*label:\s*"Eventos"/);
});

test("Eventos reaches the mobile drawer through the shared navigation collection", () => {
  const header = source("src/components/layout/Header.tsx");
  const drawerNav = header.slice(header.indexOf('aria-label="Navegação móvel"'));
  assert.match(drawerNav, /navigation\.map/);
  assert.doesNotMatch(drawerNav, /\{\s*label:\s*"Eventos"/);
});

test("Eventos reaches the footer through the shared navigation collection", () => {
  const footer = source("src/components/layout/Footer.tsx");
  assert.match(footer, /navigation\.map/);
  assert.doesNotMatch(footer, /\{\s*label:\s*"Eventos"/);
});

test("no unrelated navigation item was added, removed or reordered", () => {
  assert.deepEqual(
    navigation.map((item) => item.label),
    ["Quem somos", "O que fazemos", "Clientes", "Cases", "Eventos", "Releases", "Blog"],
  );
  assert.deepEqual(
    primaryNavigation.map((item) => item.label),
    ["Quem somos", "Clientes", "Cases", "Eventos", "Releases", "Blog"],
  );
});

test("/eventos indexability is now data-aware (Slice D), no longer a hardcoded placeholder", () => {
  const eventsRoute = source("src/routes/eventos.tsx");
  assert.match(eventsRoute, /eventArchiveHead/);
  assert.doesNotMatch(eventsRoute, /ChapterInProgress/);
});

test("/eventos is intentionally absent from the stable SITE_ROUTES list — its sitemap eligibility is data-aware at runtime", () => {
  assert.equal(
    SITE_ROUTES.find((route) => route.path === "/eventos"),
    undefined,
  );
  assert.ok(!sitemapUrls().some((url) => url.includes("/eventos")));
});

test("every other stable sitemap URL is unchanged by this slice", () => {
  assert.deepEqual(sitemapUrls(), [
    "https://mmeditorial.com.br/",
    "https://mmeditorial.com.br/quem-somos",
    "https://mmeditorial.com.br/clientes",
    "https://mmeditorial.com.br/cases",
    "https://mmeditorial.com.br/releases",
    "https://mmeditorial.com.br/blog",
  ]);
});

test("public Event delivery (Slice D) loads real published data, not a mock/placeholder fallback", () => {
  const eventsRoute = source("src/routes/eventos.tsx");
  assert.match(eventsRoute, /loadPublicEvents/);
  assert.doesNotMatch(eventsRoute, /mockEvents/i);
});
