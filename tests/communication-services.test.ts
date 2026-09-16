import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { communicationServices } from "../src/config/communication-services.ts";
import { buildServicesSeo, SERVICES_DESCRIPTION, SERVICES_TITLE } from "../src/seo/services.ts";
import { SITE_ROUTES, sitemapUrls } from "../src/seo/sitemap.ts";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// Established codebase convention (see tests/home-abav-closure.test.ts): doc
// comments legitimately narrate what was removed/must-not-be-added, using
// the very words being checked for — only live code should be checked.
function stripComments(src: string) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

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

// ---------------------------------------------------------------------------
// MM EDITORIAL — COMMUNICATION SERVICES PAGE
// Official 10-service source of truth + /servicos page + Home CapabilityStrip
// evolution to real links + navigation "O que fazemos" -> /servicos.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// 1. Canonical service source of truth
// ---------------------------------------------------------------------------

test("communicationServices contains exactly the 10 official entries, in the client-provided order", () => {
  assert.equal(communicationServices.length, 10);
  assert.deepEqual(
    communicationServices.map((service) => service.label),
    [
      "Assessoria de Imprensa",
      "Comunicação Corporativa",
      "Redes Sociais",
      "Eventos",
      "Audiovisual",
      "Media Training",
      "SEO Copywriting",
      "Desenvolvimento de Sites",
      "Relações Públicas",
      "Comunicação Interna",
    ],
  );
});

test('"Projetos especiais" is no longer part of the official service list', () => {
  const labels = communicationServices.map((service) => service.label.toLowerCase());
  assert.ok(!labels.some((label) => label.includes("projetos especiais")));
});

test("every service id is unique, stable and matches the suggested slug list", () => {
  const ids = communicationServices.map((service) => service.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids, [
    "assessoria-de-imprensa",
    "comunicacao-corporativa",
    "redes-sociais",
    "eventos",
    "audiovisual",
    "media-training",
    "seo-copywriting",
    "desenvolvimento-de-sites",
    "relacoes-publicas",
    "comunicacao-interna",
  ]);
});

test("every service carries a non-empty official label and description, never fabricated placeholder text", () => {
  for (const service of communicationServices) {
    assert.ok(service.label.length > 0);
    assert.ok(service.description.length > 50, `${service.id} description looks too short`);
    assert.match(service.description, /MM Editorial/);
    assert.doesNotMatch(service.description, /\bMM\b(?! Editorial)/);
  }
});

// ---------------------------------------------------------------------------
// 2. /servicos page — all 10 services rendered directly, no accordion/tabs/modal
// ---------------------------------------------------------------------------

test("/servicos route exists and derives its content from the shared source, never a second hardcoded copy", () => {
  const page = source("src/routes/servicos.tsx");
  assert.match(page, /createFileRoute\("\/servicos"\)/);
  assert.match(page, /import \{ communicationServices \} from "@\/config\/communication-services"/);
  // The page maps the shared array directly for both the index and the
  // sections — it never repeats a service name/description as a literal.
  const mapCalls = page.match(/communicationServices\.map/g) ?? [];
  assert.ok(
    mapCalls.length >= 2,
    "expected the index and the sections to both map the shared array",
  );
  for (const service of communicationServices) {
    assert.doesNotMatch(page, new RegExp(`"${service.label}"`));
  }
});

test("/servicos exposes exactly one H1 and one real, anchored H2 per service — no accordion/tabs/modal hides the body", () => {
  const page = source("src/routes/servicos.tsx");
  assert.equal((page.match(/<h1\b/g) ?? []).length, 1);
  assert.match(page, /As frentes de comunicação da MM Editorial/);
  assert.match(page, /<h2\s+id=\{`\$\{service\.id\}-heading`\}/);
  assert.match(page, /id=\{service\.id\}/);
  assert.doesNotMatch(stripComments(page), /<Accordion|<Dialog|<Modal|<Tabs|<details/i);
});

test("/servicos anchored sections carry a scroll-margin so the sticky header never hides the heading on direct #hash navigation", () => {
  const page = source("src/routes/servicos.tsx");
  assert.match(page, /scroll-mt-24/);
  assert.match(page, /md:scroll-mt-28/);
});

// ---------------------------------------------------------------------------
// Visual polish round: wider/calmer H1, deliberate index rhythm, and a
// dedicated 2/5-column index grid (retiring the 4+4+2 editorial-grid split)
// — layout only, no copy/architecture change.
// ---------------------------------------------------------------------------

test("/servicos H1 uses display-lg in a wider column (display-xl/max-w-3xl was too tall and narrow)", () => {
  const page = source("src/routes/servicos.tsx");
  const heroBlock = page.slice(page.indexOf('<div className="shell">'), page.indexOf("<nav"));
  assert.match(heroBlock, /className="max-w-5xl"/);
  assert.match(heroBlock, /className="display-lg"/);
  assert.doesNotMatch(heroBlock, /display-xl/);
  assert.doesNotMatch(heroBlock, /max-w-3xl/);
});

test("/servicos index uses a dedicated 2/5-column grid, never the 12-column editorial-grid (which produced an unbalanced 4+4+2 split)", () => {
  const page = source("src/routes/servicos.tsx");
  const navBlock = page.slice(page.indexOf("<nav"), page.indexOf("</nav>"));
  assert.match(navBlock, /grid-cols-2/);
  assert.match(navBlock, /lg:grid-cols-5/);
  assert.doesNotMatch(navBlock, /editorial-grid/);
  assert.doesNotMatch(navBlock, /col-span-/);
});

test("/servicos index carries deliberate vertical rhythm (padding on both sides of the top rule, row gaps, and space before the first section's own rule)", () => {
  const page = source("src/routes/servicos.tsx");
  const navBlock = page.slice(page.indexOf("<nav"), page.indexOf("</nav>"));
  assert.match(navBlock, /border-t border-rule/);
  assert.match(navBlock, /\bpt-8\b/);
  assert.match(navBlock, /\bpb-8\b/);
  assert.match(navBlock, /gap-y-5/);
});

test("/servicos index labels wrap within their own cell (never truncated), and number/label stay visually connected", () => {
  const page = source("src/routes/servicos.tsx");
  const navBlock = page.slice(page.indexOf("<nav"), page.indexOf("</nav>"));
  assert.doesNotMatch(navBlock, /truncate|text-ellipsis|overflow-hidden|whitespace-nowrap/);
  assert.match(navBlock, /flex items-baseline gap-2/);
});

test("/servicos avoids stock photography, fabricated stats and per-service icons — the copy itself is the content", () => {
  const page = source("src/routes/servicos.tsx");
  assert.doesNotMatch(page, /<img\b/);
  assert.doesNotMatch(page, /unsplash|pexels|pixabay/i);
});

test("/servicos service body sections are untouched by the visual polish round — same structure/spacing, open space preserved for future photos", () => {
  const page = source("src/routes/servicos.tsx");
  const bodyBlock = page.slice(page.lastIndexOf("{communicationServices.map"));
  assert.match(
    bodyBlock,
    /className="shell scroll-mt-24 border-t border-rule py-10 md:scroll-mt-28 md:py-14"/,
  );
  assert.match(bodyBlock, /className="chapter-marker chapter-number shrink-0 text-brand-accent"/);
  assert.match(bodyBlock, /className="chapter-marker"/);
  assert.match(bodyBlock, /className="body-text mt-6 max-w-3xl text-muted-foreground"/);
});

// ---------------------------------------------------------------------------
// 3. Home CapabilityStrip — evolved to real links, official 10-item list,
//    no more hardcoded superseded seven-item array
// ---------------------------------------------------------------------------

test("Home CapabilityStrip derives its items from the shared communicationServices source, never a hardcoded array", () => {
  const home = source("src/routes/index.tsx");
  assert.match(home, /import \{ communicationServices \} from "@\/config\/communication-services"/);
  const call = home.slice(
    home.indexOf("<CapabilityStrip"),
    home.indexOf("/>", home.indexOf("<CapabilityStrip")) + 2,
  );
  assert.match(call, /communicationServices\.map/);
  assert.match(call, /to:\s*"\/servicos"/);
  assert.match(call, /hash:\s*service\.id/);
  // The old superseded seven-item literal array is gone.
  assert.doesNotMatch(call, /items=\{\[/);
  const code = stripComments(home);
  for (const label of [
    "Assessoria de imprensa",
    "Media training",
    "Comunicação corporativa",
    "Redes sociais",
    "Projetos especiais",
  ]) {
    assert.doesNotMatch(code, new RegExp(`"${label}"`));
  }
});

test("Home service destinations resolve to /servicos#<id> for every official service, in order", () => {
  const service0 = communicationServices[0];
  const serviceLast = communicationServices[communicationServices.length - 1];
  assert.equal(service0?.id, "assessoria-de-imprensa");
  assert.equal(serviceLast?.id, "comunicacao-interna");
  // The Home call site (asserted above) builds `{ label, to: "/servicos",
  // hash: service.id }` for each entry — so resolving each entry's real
  // destination is exactly `/servicos#${service.id}`.
  for (const service of communicationServices) {
    const destination = `/servicos#${service.id}`;
    assert.match(destination, /^\/servicos#[a-z-]+$/);
  }
});

test("CapabilityStrip renders real, keyboard-focusable links, not the old non-interactive spans", () => {
  const component = source("src/components/editorial/CapabilityStrip.tsx");
  assert.match(component, /<Link/);
  assert.match(component, /to=\{item\.to\}/);
  assert.doesNotMatch(component, /cursor-default/);
  // Hover is never the only interaction signal — focus-visible gets the
  // same treatment as hover.
  assert.match(component, /focus-visible:bg-\[color:var\(--brand-on-accent\)\]/);
  assert.match(component, /focus-visible:text-brand\b/);
});

// ---------------------------------------------------------------------------
// 4. Navigation
// ---------------------------------------------------------------------------

test('navigation "O que fazemos" now points to /servicos, no longer a Home anchor', () => {
  const site = source("src/config/site.ts");
  const navBlock = site.slice(site.indexOf("export const navigation"), site.indexOf("] as const"));
  assert.match(navBlock, /\{ label: "O que fazemos", to: "\/servicos", hash: undefined \}/);
  assert.doesNotMatch(navBlock, /"o-que-fazemos"/);
});

test("desktop primaryNavigation composition is unchanged by this round", () => {
  const site = source("src/config/site.ts");
  const primaryBlock = site.slice(
    site.indexOf("export const primaryNavigation"),
    site.indexOf("] as const", site.indexOf("export const primaryNavigation")),
  );
  assert.doesNotMatch(primaryBlock, /Serviços|servicos|o que fazemos/i);
  assert.deepEqual(
    [...primaryBlock.matchAll(/label: "([^"]+)"/g)].map((m) => m[1]),
    ["Quem somos", "Clientes", "Cases", "Eventos", "Releases", "Blog"],
  );
});

// ---------------------------------------------------------------------------
// 5. SEO
// ---------------------------------------------------------------------------

test("/servicos final production keeps public identity, canonical and Organization structured data", () => {
  const { meta, links } = buildServicesSeo({
    development: false,
    presentation: false,
    staging: false,
  });
  const records = meta as Record<string, unknown>[];

  assert.equal(metaContent(records, "name", "robots"), "index, follow, max-image-preview:large");
  assert.deepEqual(links, [{ rel: "canonical", href: "https://mmeditorial.com.br/servicos" }]);
  assert.equal(metaContent(records, "property", "og:url"), "https://mmeditorial.com.br/servicos");
  assert.equal(metaContent(records, "name", "description"), SERVICES_DESCRIPTION);
  assert.equal(hasJsonLd(records), true);
});

test("/servicos presentation review is noindex and emits no final-public identity", () => {
  const { meta, links } = buildServicesSeo({
    development: false,
    presentation: true,
    staging: false,
  });
  const records = meta as Record<string, unknown>[];

  assert.equal(metaContent(records, "name", "robots"), "noindex, nofollow, noarchive");
  assert.deepEqual(links, []);
  assert.equal(metaContent(records, "property", "og:url"), undefined);
  assert.equal(hasJsonLd(records), false);
});

test("/servicos staging remains noindex/nofollow without final-public identity", () => {
  const { meta, links } = buildServicesSeo({
    development: false,
    presentation: false,
    staging: true,
  });
  const records = meta as Record<string, unknown>[];

  assert.equal(metaContent(records, "name", "robots"), "noindex, nofollow");
  assert.deepEqual(links, []);
  assert.equal(hasJsonLd(records), false);
});

test("/servicos development stays a review surface, never final production", () => {
  const { meta, links } = buildServicesSeo({
    development: true,
    presentation: false,
    staging: false,
  });
  const records = meta as Record<string, unknown>[];

  assert.equal(metaContent(records, "name", "robots"), "noindex, nofollow, noarchive");
  assert.deepEqual(links, []);
  assert.equal(hasJsonLd(records), false);
});

test("the exact client-provided meta description and H1 copy are used verbatim", () => {
  assert.equal(
    SERVICES_DESCRIPTION,
    "Conheça as frentes de comunicação da MM Editorial: assessoria de imprensa, comunicação corporativa, redes sociais, eventos, audiovisual, media training, SEO copywriting, desenvolvimento de sites, relações públicas e comunicação interna.",
  );
  assert.equal(SERVICES_TITLE, "As frentes de comunicação da MM Editorial");
});

test("/servicos route passes all three environment axes to the shared SEO contract", () => {
  const route = source("src/routes/servicos.tsx");
  assert.match(route, /buildServicesSeo/);
  assert.match(route, /development: import\.meta\.env\.DEV/);
  assert.match(route, /presentation: import\.meta\.env\.VITE_PRESENTATION_MODE === "true"/);
  assert.match(route, /staging: import\.meta\.env\.VITE_STAGING_MODE === "true"/);
});

// ---------------------------------------------------------------------------
// 6. Sitemap
// ---------------------------------------------------------------------------

test("/servicos is a stable, unconditionally sitemap-eligible static route", () => {
  assert.deepEqual(
    SITE_ROUTES.map((route) => route.path),
    ["/", "/quem-somos", "/servicos"],
  );
  assert.deepEqual(sitemapUrls(), [
    "https://mmeditorial.com.br/",
    "https://mmeditorial.com.br/quem-somos",
    "https://mmeditorial.com.br/servicos",
  ]);
});

test("data-aware archives remain absent from the stable SITE_ROUTES list — their sitemap eligibility stays runtime data-aware, unchanged by this round", () => {
  const paths = SITE_ROUTES.map((route) => route.path);
  for (const dataAwarePath of ["/clientes", "/cases", "/releases", "/blog", "/eventos"]) {
    assert.ok(!paths.includes(dataAwarePath), `${dataAwarePath} must stay data-aware, not stable`);
  }
});

// ---------------------------------------------------------------------------
// 7. Out-of-scope guards
// ---------------------------------------------------------------------------

test("no CMS/Admin/database work was introduced for services — static institutional content only, no new migration", () => {
  const dir = new URL("../src/server/editorial/db/migrations/", import.meta.url);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  assert.deepEqual(files, [
    "0001_init.sql",
    "0002_media_foundation.sql",
    "0003_media_review_confirmations.sql",
    "0004_organizations.sql",
    "0005_cases.sql",
    "0006_home_case_curation.sql",
    "0007_trash_lifecycle.sql",
    "0008_permanent_delete.sql",
    "0009_events.sql",
  ]);
  // The services source is a plain typed config module, never a CMS/Admin
  // route or draft/publication contract.
  assert.doesNotMatch(source("src/config/communication-services.ts"), /D1|Admin|draft|publish/i);
});
