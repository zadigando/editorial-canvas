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
//
// Polish round (Marcel), TEMPORARY: while the Event inventory stays empty,
// the top-level navigation item that pointed at /eventos was renamed to
// "Serviços" → /servicos (see config/site.ts's own comments on `navigation`/
// `primaryNavigation`). The /eventos ROUTE itself is untouched — still real,
// still published, still data-aware for indexability (see the tests below,
// none of which changed) — it is only unlinked from top-level nav. The tests
// immediately below were updated to assert that current, intentional state
// rather than the pre-polish "Eventos is present" premise.

test("navigation (footer + mobile drawer) no longer links Eventos — it was temporarily replaced by Serviços", () => {
  assert.equal(
    navigation.find((entry) => (entry.label as string) === "Eventos"),
    undefined,
  );
  const item = navigation.find((entry) => entry.to === "/servicos");
  assert.ok(item, "Serviços missing from navigation");
  assert.deepEqual(item, { label: "Serviços", to: "/servicos", hash: undefined });
});

test("primaryNavigation (desktop header) no longer links Eventos — it was temporarily replaced by Serviços", () => {
  assert.equal(
    primaryNavigation.find((entry) => (entry.label as string) === "Eventos"),
    undefined,
  );
  const item = primaryNavigation.find((entry) => entry.to === "/servicos");
  assert.ok(item, "Serviços missing from primaryNavigation");
  assert.deepEqual(item, { label: "Serviços", to: "/servicos", hash: undefined });
});

test("Serviços reaches the desktop header through primaryNavigation — no second navigation source, and Eventos never leaks back in", () => {
  const header = source("src/components/layout/Header.tsx");
  const desktopNav = header.slice(
    header.indexOf('aria-label="Navegação principal"'),
    header.indexOf('aria-label="Navegação móvel"'),
  );
  assert.match(desktopNav, /primaryNavigation\.map/);
  assert.doesNotMatch(desktopNav, /\{\s*label:\s*"Eventos"/);
  assert.doesNotMatch(desktopNav, /\{\s*label:\s*"Serviços"/);
});

test("Serviços reaches the mobile drawer through the shared navigation collection, and Eventos never leaks back in", () => {
  const header = source("src/components/layout/Header.tsx");
  const drawerNav = header.slice(header.indexOf('aria-label="Navegação móvel"'));
  assert.match(drawerNav, /navigation\.map/);
  assert.doesNotMatch(drawerNav, /\{\s*label:\s*"Eventos"/);
  assert.doesNotMatch(drawerNav, /\{\s*label:\s*"Serviços"/);
});

test("Serviços reaches the footer through the shared navigation collection, and Eventos never leaks back in", () => {
  const footer = source("src/components/layout/Footer.tsx");
  assert.match(footer, /navigation\.map/);
  assert.doesNotMatch(footer, /\{\s*label:\s*"Eventos"/);
  assert.doesNotMatch(footer, /\{\s*label:\s*"Serviços"/);
});

test("desktop and mobile/footer navigation are consistent — neither still says Eventos, and both agree on Serviços", () => {
  // Cases was later removed too (Marcel review-round feedback, TEMPORARY —
  // see config/site.ts's own comments and tests/cases-navigation.test.ts for
  // the full coverage of that later swap). These arrays no longer include it.
  assert.deepEqual(
    navigation.map((item) => item.label),
    ["Quem somos", "Serviços", "Clientes", "Releases", "Blog"],
  );
  assert.deepEqual(
    primaryNavigation.map((item) => item.label),
    ["Quem somos", "Clientes", "Serviços", "Releases", "Blog"],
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

test("Home, Quem Somos and Serviços remain unconditionally stable sitemap URLs; Clientes/Cases/Releases/Blog later joined /eventos as data-aware archives", () => {
  assert.deepEqual(sitemapUrls(), [
    "https://mmeditorial.com.br/",
    "https://mmeditorial.com.br/quem-somos",
    "https://mmeditorial.com.br/servicos",
  ]);
});

test("public Event delivery (Slice D) loads real published data, not a mock/placeholder fallback", () => {
  const eventsRoute = source("src/routes/eventos.tsx");
  assert.match(eventsRoute, /loadPublicEvents/);
  assert.doesNotMatch(eventsRoute, /mockEvents/i);
});
