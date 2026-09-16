import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { buildHomeSeo } from "../src/seo/home.ts";
import { socialAssetUrl } from "../src/seo/presentation.ts";
import { SITE_ORIGIN } from "../src/seo/site.ts";
import { loadCurrentCms } from "./helpers/current-cms.ts";

const presentationStoryTitles = [
  "ZF demonstra como veículos comerciais definidos por software já geram valor para os clientes",
  "ZF é finalista do Prêmio Automotive Business 2026",
  "Foton amplia rede em quase 130% e chega a 77 concessionárias no Brasil",
];

function metaContent(
  meta: ReadonlyArray<Record<string, unknown>>,
  key: "name" | "property",
  value: string,
) {
  return meta.find((entry) => entry[key] === value)?.["content"];
}

test("three current environments remain distinct at the provider boundary", async () => {
  const development = loadCurrentCms("development").provider;
  const presentation = loadCurrentCms("presentation").provider;
  const production = loadCurrentCms("public").provider;

  assert.equal((await development.getHomeProofModules()).length, 1);
  assert.equal((await development.getClients()).length, 5);
  assert.equal((await development.getPosts()).length, 4);

  assert.equal((await presentation.getHomeProofModules()).length, 1);
  assert.equal((await presentation.getClients()).length, 0);
  assert.equal((await presentation.getCases()).length, 0);
  assert.equal((await presentation.getReleases()).length, 0);
  assert.equal((await presentation.getEvents()).length, 0);
  assert.deepEqual(
    Array.from(await presentation.getPosts(), (post) => post.title),
    presentationStoryTitles,
  );

  assert.equal((await production.getHomeProofModules()).length, 0);
  assert.equal((await production.getClients()).length, 0);
  assert.equal((await production.getPosts()).length, 0);
});

test("presentation proof supplies its verified core without exposing relationship Clients", async () => {
  const { provider } = loadCurrentCms("presentation");
  const module = (await provider.getHomeProofModules())[0];
  assert.ok(module);
  assert.equal(module.primary.title, "Iveco HI-WAY");
  assert.equal(module.fragments[0]?.title, "Fenatran");
  assert.equal((await provider.getClients()).length, 0);

  const component = readFileSync(
    new URL("../src/components/editorial/AutomotiveProofSection.tsx", import.meta.url),
    "utf8",
  );
  assert.match(component, /relationships\.length > 0/);
});

test("presentation Home is REVIEW_NOINDEX without canonical, og:url or public JSON-LD", () => {
  const { meta, links } = buildHomeSeo(true);
  assert.equal(
    metaContent(meta as Record<string, unknown>[], "name", "robots"),
    "noindex, nofollow, noarchive",
  );
  assert.equal(metaContent(meta as Record<string, unknown>[], "property", "og:url"), undefined);
  assert.deepEqual(links, []);
  assert.equal(
    meta.some((entry) => "script:ld+json" in entry),
    false,
  );
  assert.ok(metaContent(meta as Record<string, unknown>[], "property", "og:title"));
  assert.ok(metaContent(meta as Record<string, unknown>[], "name", "twitter:title"));
});

test("final-production Home keeps canonical, indexability and both structured-data nodes", () => {
  const { meta, links } = buildHomeSeo(false);
  assert.deepEqual(links, [{ rel: "canonical", href: "https://mmeditorial.com.br/" }]);
  assert.equal(
    metaContent(meta as Record<string, unknown>[], "name", "robots"),
    "index, follow, max-image-preview:large",
  );
  assert.equal(
    metaContent(meta as Record<string, unknown>[], "property", "og:url"),
    "https://mmeditorial.com.br/",
  );
  assert.equal(meta.filter((entry) => "script:ld+json" in entry).length, 2);
});

test("staging Home is forced to noindex, nofollow but keeps canonical/og:url pointing at production", () => {
  const { meta, links } = buildHomeSeo(false, true);
  assert.equal(
    metaContent(meta as Record<string, unknown>[], "name", "robots"),
    "noindex, nofollow",
  );
  assert.deepEqual(links, [{ rel: "canonical", href: "https://mmeditorial.com.br/" }]);
  assert.equal(
    metaContent(meta as Record<string, unknown>[], "property", "og:url"),
    "https://mmeditorial.com.br/",
  );
});

test("staging defaults to off when only presentationMode is passed", () => {
  assert.deepEqual(buildHomeSeo(false), buildHomeSeo(false, false));
  assert.deepEqual(buildHomeSeo(true), buildHomeSeo(true, false));
});

test("presentation origin changes only social asset delivery and must be a strict HTTPS origin", () => {
  const previewOrigin = "https://mm-client-review.example";
  assert.equal(
    socialAssetUrl("/og-image.png", {
      presentationMode: true,
      presentationOrigin: previewOrigin,
    }),
    `${previewOrigin}/og-image.png`,
  );
  assert.equal(
    socialAssetUrl("/og-image.png", { presentationMode: false }),
    "https://mmeditorial.com.br/og-image.png",
  );
  assert.equal(SITE_ORIGIN, "https://mmeditorial.com.br");
  for (const origin of [
    undefined,
    "http://preview.example",
    "https://user:secret@preview.example",
    "https://preview.example/path",
    "https://preview.example?query=1",
    "not-an-origin",
  ]) {
    assert.throws(() =>
      socialAssetUrl("/og-image.png", {
        presentationMode: true,
        presentationOrigin: origin,
      }),
    );
  }
  assert.throws(() =>
    socialAssetUrl("https://foreign.example/og-image.png", {
      presentationMode: true,
      presentationOrigin: previewOrigin,
    }),
  );
});

test("approved favicon and OG image remain committed public assets", () => {
  for (const path of ["../public/favicon.ico", "../public/og-image.png"]) {
    const url = new URL(path, import.meta.url);
    assert.equal(existsSync(url), true);
    assert.ok(readFileSync(url).byteLength > 0);
  }
});

test("Home removes historical highlights without deleting CMS records and keeps review routes DEV-only", () => {
  const home = readFileSync(new URL("../src/routes/index.tsx", import.meta.url), "utf8");
  // "Novos capítulos" is no longer forbidden — the ABAV client-feedback
  // round explicitly reintroduced it as a real Home chapter (renumbered to
  // 04 by the later ABAV Home closure round, tourism/new-markets), distinct
  // from the old speculative concept this guard used to catch. "Continua
  // em"/AutomotiveProofSection/getHomeProofModules/getClients remain
  // forbidden — unrelated retired concepts, untouched by either round.
  assert.doesNotMatch(home, /AutomotiveProofSection|getHomeProofModules|getClients|Continua em/);
  // Superseded by "Public Presentation Visual Refinement 3": "Em
  // circulação" no longer merges dev/presentation fixtures into the
  // persistent Article stream — fixtureMode and its DEV/
  // VITE_PRESENTATION_MODE branch were removed from this route entirely
  // (the merge layer that used to live in public-home/compose.ts is gone
  // too; see its own comment). Assert the absence instead of the old
  // presence, so a regression that reintroduces fixture-filling here is
  // caught.
  assert.doesNotMatch(home, /fixtureMode|mergeHomeEditorialStream|buildHomeStream/);
  // ABAV Home closure round: HomeCases/EditorialStream are no longer part
  // of the Home composition at all (Marcel: dense content moves to client
  // detail pages instead — see PENDING_CONTENT.md §7). The underlying
  // HomeCases component/Case CMS/`/cases` route are untouched elsewhere —
  // this only proves Home stopped rendering it.
  assert.doesNotMatch(home, /<HomeCases/);
  assert.doesNotMatch(home, /<EditorialStream/);
  assert.doesNotMatch(home, /CasesCuration/);
  assert.match(home, /id="contato"/);
  // Home is now HERO (unnumbered) → 01 → frentes/números (unnumbered) → 02
  // → marcas na trajetória (unnumbered) → 03 → 04 (bare chapter-number
  // span, not ThreadRule) → 05 (order updated by a later client feedback
  // round — see tests/home-abav-closure.test.ts/home-narrative-abav.test.ts
  // for the current chapter-by-chapter numbering). `index="NN"`
  // (ThreadRule/HomeCurrentOrganizations) only ever reaches "01"/"02"/
  // "03"/"05" — "04" is deliberately NOT a ThreadRule index prop (see the
  // bare chapter-number span check below). What must never regress is a
  // duplicate/missing chapter number anywhere on Home.
  const indexMatches = home.match(/index="0[1-6]"/g) ?? [];
  assert.deepEqual(
    [...indexMatches].sort(),
    ["01", "02", "03", "05"].map((n) => `index="${n}"`).sort(),
  );
  assert.doesNotMatch(home, /index="04"/);
  assert.doesNotMatch(home, /index="06"/);
  // "Novos capítulos" (04) renders its own chapter number as a bare
  // .chapter-marker.chapter-number span (fundo terracota, sem ThreadRule) —
  // exactly one such text node on the page, never duplicated.
  assert.equal((home.match(/>\s*04\s*</g) ?? []).length, 1);
  const detail = readFileSync(
    new URL("../src/routes/releases_.$slug.tsx", import.meta.url),
    "utf8",
  );
  assert.equal(detail.match(/if \(!import\.meta\.env\.DEV\) throw notFound\(\)/g)?.length, 1);
  assert.ok(
    detail.indexOf("if (!import.meta.env.DEV) throw notFound()") <
      detail.indexOf('import("../presentation/article-review/registry")'),
  );
});
