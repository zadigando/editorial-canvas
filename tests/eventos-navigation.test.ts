import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { navigation, primaryNavigation } from "../src/config/site.ts";
import { SITE_ROUTES, sitemapUrls } from "../src/seo/sitemap.ts";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// The project owner clarified: Eventos must be a visible public site area
// (client requirement), correcting Launch Closure Slice 1's decision to hide
// it from navigation entirely. This restores navigation visibility only —
// indexability/sitemap inclusion is explicitly untouched (see below).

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

test("/eventos remains PUBLIC_NOINDEX and canonical-free — navigation visibility does not change indexability", () => {
  const eventsRoute = source("src/routes/eventos.tsx");
  assert.match(eventsRoute, /indexability: "PUBLIC_NOINDEX"/);
  assert.doesNotMatch(eventsRoute, /PUBLIC_INDEXABLE/);
  assert.doesNotMatch(eventsRoute, /canonicalPath/);
});

test("/eventos stays out of SITE_ROUTES' sitemap-eligible set and out of the generated sitemap", () => {
  const eventosEntry = SITE_ROUTES.find((route) => route.path === "/eventos");
  assert.ok(eventosEntry, "/eventos should still be a known stable route");
  assert.equal(eventosEntry?.indexability, "PUBLIC_NOINDEX");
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

test("no persistent Event CMS was introduced (no Event D1 tables, admin screens or publication lifecycle)", () => {
  const eventsRoute = source("src/routes/eventos.tsx");
  assert.match(eventsRoute, /ChapterInProgress/);
  assert.doesNotMatch(eventsRoute, /EditorialDocument|publication|createEventDraft/i);
});
