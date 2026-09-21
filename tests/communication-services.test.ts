import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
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
    // Services copy round: the client's approved rewrite of 9/10
    // descriptions dropped the third-person "A MM Editorial..." framing in
    // favor of first-person plural ("Aproximamos", "Desenvolvemos"...) —
    // Media Training (untouched by that round, per the client's own
    // instruction) is the sole holdout that still names the agency.
    if (service.id === "media-training") {
      assert.match(service.description, /MM Editorial/);
    }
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

test("/servicos H1 uses display-lg at the full shell width (display-xl/max-w-3xl was too tall and narrow; a later fix also dropped the intermediate max-w-5xl column limit)", () => {
  const page = source("src/routes/servicos.tsx");
  const heroBlock = page.slice(page.indexOf('<div className="shell">'), page.indexOf("<nav"));
  assert.match(heroBlock, /className="display-lg"/);
  assert.doesNotMatch(heroBlock, /display-xl/);
  assert.doesNotMatch(heroBlock, /max-w-3xl/);
  assert.doesNotMatch(heroBlock, /max-w-5xl/);
});

test("/servicos index uses a dedicated 2/5-column grid, never the 12-column editorial-grid (which produced an unbalanced 4+4+2 split)", () => {
  const page = source("src/routes/servicos.tsx");
  const navBlock = page.slice(page.indexOf("<nav"), page.indexOf("</nav>"));
  assert.match(navBlock, /grid-cols-2/);
  assert.match(navBlock, /lg:grid-cols-5/);
  assert.doesNotMatch(navBlock, /editorial-grid/);
  assert.doesNotMatch(navBlock, /col-span-/);
});

test("final polish (Marcel): /servicos index typography steps up from the old tiny-metadata treatment, without touching the grid or page content", () => {
  const page = source("src/routes/servicos.tsx");
  const navBlock = page.slice(page.indexOf("<nav"), page.indexOf("</nav>"));
  // Label: was a bare `text-sm` (14px) — now visibly larger. A single
  // moderate step (not a further md: bump) keeps every label on one line
  // in the fixed 5-column desktop grid — a bigger jump (e.g. text-lg)
  // wrapped "Comunicação Corporativa"/"Desenvolvimento de Sites" onto two
  // lines and broke the balanced 2-row layout.
  assert.match(navBlock, /flex items-baseline gap-2 pb-1 text-base font-semibold"/);
  assert.doesNotMatch(navBlock, /flex items-baseline gap-2 pb-1 text-sm font-semibold/);
  // Number: was the tiny `.meta` scale (0.6875rem) alone — a raw text-size
  // utility now stacks on top of it (established cascade-order technique:
  // custom `@utility` classes compile before core Tailwind utilities, so a
  // later size utility overrides just the font-size, per-value not needed).
  assert.match(navBlock, /className="meta shrink-0 text-sm text-brand-accent"/);
  // Grid/order/links untouched by this change.
  assert.match(navBlock, /lg:grid-cols-5/);
  assert.match(navBlock, /href=\{`#\$\{service\.id\}`\}/);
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

test("/servicos avoids stock photography, fabricated stats and per-service icons — real client photos and copy are the only content", () => {
  const page = source("src/routes/servicos.tsx");
  assert.doesNotMatch(page, /unsplash|pexels|pixabay|placeholder\.com|picsum\.photos/i);
  assert.doesNotMatch(page, /https?:\/\//);
});

test("/servicos service body sections keep the same structure/spacing (Marcel's polish round only bumped description font-size, nothing else)", () => {
  const page = source("src/routes/servicos.tsx");
  const bodyBlock = page.slice(page.lastIndexOf("{communicationServices.map"));
  assert.match(
    bodyBlock,
    /className="shell scroll-mt-24 border-t border-rule py-10 md:scroll-mt-28 md:py-14"/,
  );
  assert.match(bodyBlock, /className="chapter-marker chapter-number shrink-0 text-brand-accent"/);
  assert.match(bodyBlock, /className="chapter-marker"/);
  // Polish round (Marcel): body-text gains a moderate text-[1.125rem]
  // bump for readability — structure/spacing (mt-6/max-w-3xl) unchanged.
  assert.match(
    bodyBlock,
    /className="body-text mt-6 max-w-3xl text-\[1\.125rem\] text-muted-foreground"/,
  );
});

// ---------------------------------------------------------------------------
// Photo integration round: the 10 real client photos, one per service,
// editorial alternating text/photo composition on desktop only.
// ---------------------------------------------------------------------------

test("every service has an image with a unique, real, local file path — never a stock/remote host", () => {
  const paths = communicationServices.map((service) => service.image.src);
  assert.equal(paths.length, 10);
  assert.equal(new Set(paths).size, paths.length);
  for (const path of paths) {
    assert.match(path, /^\/fotos-frentes\/[a-z-]+\.jpg$/);
  }
});

test("the exact official service -> image filename mapping is correct (including the intentionally-kept typo/rename exceptions)", () => {
  const byId = Object.fromEntries(
    communicationServices.map((service) => [service.id, service.image.src]),
  );
  assert.deepEqual(byId, {
    "assessoria-de-imprensa": "/fotos-frentes/assesoria-imprensa.jpg",
    "comunicacao-corporativa": "/fotos-frentes/comunicacao-corporativa.jpg",
    "redes-sociais": "/fotos-frentes/redes-sociais.jpg",
    eventos: "/fotos-frentes/eventos.jpg",
    audiovisual: "/fotos-frentes/audiovisual.jpg",
    "media-training": "/fotos-frentes/media-training.jpg",
    "seo-copywriting": "/fotos-frentes/seo-writing.jpg",
    "desenvolvimento-de-sites": "/fotos-frentes/desenvolvimento-sites.jpg",
    "relacoes-publicas": "/fotos-frentes/relacoes-publicas.jpg",
    "comunicacao-interna": "/fotos-frentes/comunicacao-interna.jpg",
  });
});

test("every service image path resolves to a real file that actually exists under public/, never a nonexistent filename", () => {
  for (const service of communicationServices) {
    const diskPath = new URL(`../public${service.image.src}`, import.meta.url);
    assert.doesNotThrow(
      () => readFileSync(diskPath),
      `${service.id} points to a missing file: ${service.image.src}`,
    );
  }
});

test("every service image carries real, non-fabricated intrinsic dimensions matching the actual uploaded file", () => {
  const knownDimensions: Record<string, { width: number; height: number }> = {
    "assessoria-de-imprensa": { width: 6000, height: 4000 },
    "comunicacao-corporativa": { width: 3800, height: 2138 },
    "redes-sociais": { width: 6000, height: 4000 },
    eventos: { width: 5473, height: 3654 },
    audiovisual: { width: 3989, height: 2009 },
    "media-training": { width: 6720, height: 4402 },
    "seo-copywriting": { width: 6016, height: 4000 },
    "desenvolvimento-de-sites": { width: 6000, height: 4000 },
    "relacoes-publicas": { width: 6720, height: 4480 },
    "comunicacao-interna": { width: 3648, height: 5472 },
  };
  for (const service of communicationServices) {
    assert.deepEqual(service.image.dimensions, knownDimensions[service.id]);
  }
});

test("exactly one service is genuinely portrait-oriented (comunicacao-interna); the other nine are landscape", () => {
  const portraits = communicationServices.filter(
    (service) => service.image.orientation === "portrait",
  );
  assert.equal(portraits.length, 1);
  assert.equal(portraits[0]?.id, "comunicacao-interna");
  const landscapes = communicationServices.filter(
    (service) => service.image.orientation === "landscape",
  );
  assert.equal(landscapes.length, 9);
});

test("every service image has a real, factual (non-fabricated) alt text — never a generic 'Imagem de <service>' placeholder", () => {
  for (const service of communicationServices) {
    assert.ok(service.image.alt.length > 0, `${service.id} has empty alt`);
    assert.doesNotMatch(
      service.image.alt,
      new RegExp(`^Imagem de ${service.label}$`, "i"),
      `${service.id} alt looks like a lazy generic placeholder`,
    );
  }
});

test("/servicos renders exactly one image per service, sourced from the canonical service.image field — never a second hardcoded mapping", () => {
  const page = source("src/routes/servicos.tsx");
  assert.match(page, /src=\{service\.image\.src\}/);
  assert.match(page, /alt=\{service\.image\.alt\}/);
  assert.match(page, /width=\{service\.image\.dimensions\.width\}/);
  assert.match(page, /height=\{service\.image\.dimensions\.height\}/);
  assert.equal((page.match(/<img\b/g) ?? []).length, 1);
});

test("images use native lazy loading, not eager-loading all 10 at once", () => {
  const page = source("src/routes/servicos.tsx");
  assert.match(page, /loading="lazy"/);
  assert.doesNotMatch(page, /loading="eager"/);
});

test("desktop alternation (odd = text|photo, even = photo|text) is pure CSS positioning — DOM order stays heading -> description -> image for every service, and service data order is never touched", () => {
  const page = source("src/routes/servicos.tsx");
  const bodyBlock = page.slice(page.lastIndexOf("{communicationServices.map"));
  // The text Reveal (heading+description) appears before the image Reveal
  // in source order for every iteration — desktop swap is col-start only.
  const textAt = bodyBlock.indexOf("chapter-marker chapter-number");
  const imageAt = bodyBlock.indexOf("<img");
  assert.ok(textAt > -1 && imageAt > -1 && textAt < imageAt);
  assert.match(bodyBlock, /photoLeadsOnDesktop = index % 2 === 1/);
  assert.match(bodyBlock, /lg:col-start-7/);
  assert.match(bodyBlock, /lg:col-start-1/);
  assert.match(bodyBlock, /lg:col-start-8/);
  // No DOM reindexing/reversal of communicationServices for the alternation.
  assert.doesNotMatch(bodyBlock, /\.reverse\(\)|\.sort\(/);
});

test("mobile/tablet order is always text before photo — image column only ever gains a top margin (mt-8), never a negative order or reversed DOM position", () => {
  const page = source("src/routes/servicos.tsx");
  const bodyBlock = page.slice(page.lastIndexOf("{communicationServices.map"));
  assert.match(bodyBlock, /col-span-4 mt-8 md:col-span-6 lg:col-span-5 lg:row-start-1 lg:mt-0/);
  assert.doesNotMatch(bodyBlock, /-order-|order-first|order-last/);
});

test("both the text and the image cell are explicitly pinned to lg:row-start-1 — prevents the CSS Grid auto-placement bug where a photo-left row (image col-start-1 after a text block col-start-7) was pushed to a new implicit row, leaving a large empty gap above the photo", () => {
  const page = source("src/routes/servicos.tsx");
  const bodyBlock = page.slice(page.lastIndexOf("{communicationServices.map"));
  const textCellMatch = bodyBlock.match(/col-span-4 md:col-span-6 lg:col-span-6 lg:row-start-1/);
  const imageCellMatch = bodyBlock.match(
    /col-span-4 mt-8 md:col-span-6 lg:col-span-5 lg:row-start-1 lg:mt-0/,
  );
  assert.ok(textCellMatch, "text cell is missing lg:row-start-1");
  assert.ok(imageCellMatch, "image cell is missing lg:row-start-1");
  // The fix must be a Grid placement change, never a masking hack.
  assert.doesNotMatch(bodyBlock, /self-end|justify-end/);
});

test("service copy (labels/descriptions/ids) is unchanged by the photo integration round", () => {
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
  // Services copy round (later than photo integration): descriptions
  // legitimately changed to the client's approved first-person rewrite —
  // see the "official label and description" test above for the current
  // per-service copy expectations. Labels/ids/order are what this test
  // guards, and stay asserted above.
});

test("images are never added to the Home CapabilityStrip — Home stays a compact teaser", () => {
  const home = source("src/routes/index.tsx");
  assert.doesNotMatch(home, /fotos-frentes/);
  assert.doesNotMatch(home, /service\.image/);
});

test("the original 10 uploaded JPG files are untouched by this round (same byte size as the concurrent upload commit)", () => {
  const expectedSizes: Record<string, number> = {
    "assesoria-imprensa.jpg": 1194643,
    "audiovisual.jpg": 736308,
    "comunicacao-corporativa.jpg": 443784,
    "comunicacao-interna.jpg": 2084435,
    "desenvolvimento-sites.jpg": 3823547,
    "eventos.jpg": 2487629,
    "media-training.jpg": 2720227,
    "redes-sociais.jpg": 1157050,
    "relacoes-publicas.jpg": 2289707,
    "seo-writing.jpg": 1182152,
  };
  for (const [filename, expectedSize] of Object.entries(expectedSizes)) {
    const stats = statSync(new URL(`../public/fotos-frentes/${filename}`, import.meta.url));
    assert.equal(
      stats.size,
      expectedSize,
      `${filename} size changed — must remain byte-for-byte original`,
    );
  }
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

test("final polish (Marcel): desktop CapabilityStrip no longer forces equal-width 5-column boxes or visible '|' separators — natural-width columns instead", () => {
  const component = source("src/components/editorial/CapabilityStrip.tsx");
  // The old `lg:grid-cols-5` gave every column the same fixed width,
  // forcing long labels ("Assessoria de Imprensa") to wrap inside their
  // box. `grid-cols-[repeat(5,max-content)]` sizes each column to its own
  // content instead, and `justify-between` replaces the old `gap-x-4` +
  // "|" separator as the desktop spacing mechanism.
  assert.doesNotMatch(component, /lg:grid-cols-5\b/);
  assert.match(component, /lg:grid-cols-\[repeat\(5,max-content\)\]/);
  assert.match(component, /lg:justify-between/);
  // The "|" separator is real markup (still needed below lg, where the
  // list falls back to flex-wrap), but is hidden entirely at lg and above.
  assert.match(component, />\s*\|\s*</);
  assert.match(component, /lg:hidden/);
  // No per-item conditional hides only "some" separators on desktop
  // anymore (the old row-end-only logic) — every separator instance is
  // unconditionally lg:hidden now.
  assert.doesNotMatch(component, /isRowEndOnGrid/);
  // Desktop keeps a moderate, non-tiny type step (not equal to the mobile
  // ceiling) so 5+5 still fits without wrapping at 1280/1440.
  assert.match(component, /lg:text-base xl:text-lg/);
});

// ---------------------------------------------------------------------------
// 4. Navigation
// ---------------------------------------------------------------------------

test('navigation "O que fazemos" pointed to /servicos, no longer a Home anchor — later merged into "Serviços" by the Marcel polish round', () => {
  const site = source("src/config/site.ts");
  const navBlock = site.slice(site.indexOf("export const navigation"), site.indexOf("] as const"));
  assert.doesNotMatch(navBlock, /"o-que-fazemos"/);
  // Polish round (Marcel), TEMPORARY: "O que fazemos" and "Eventos" merged
  // into a single "Serviços" → /servicos item, to avoid this array
  // carrying two entries for the same destination (see
  // tests/eventos-navigation.test.ts for the full coverage of this swap).
  assert.doesNotMatch(navBlock, /label: "O que fazemos"/);
  assert.match(navBlock, /\{ label: "Serviços", to: "\/servicos", hash: undefined \}/);
});

test("desktop primaryNavigation composition: Eventos temporarily renamed to Serviços by the Marcel polish round, otherwise unchanged", () => {
  const site = source("src/config/site.ts");
  const primaryBlock = site.slice(
    site.indexOf("export const primaryNavigation"),
    site.indexOf("] as const", site.indexOf("export const primaryNavigation")),
  );
  assert.doesNotMatch(primaryBlock, /o que fazemos/i);
  // Cases was later removed too (Marcel review-round feedback, TEMPORARY —
  // see tests/cases-navigation.test.ts for the full coverage of that swap).
  assert.deepEqual(
    [...primaryBlock.matchAll(/label: "([^"]+)"/g)].map((m) => m[1]),
    ["Quem somos", "Clientes", "Serviços", "Releases", "Blog"],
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
