import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// ---------------------------------------------------------------------------
// MM EDITORIAL — HOME POLISH MICROFIX
// Two scoped changes: (A) one Hero em-dash -> comma punctuation fix, and
// (B) a visual rebalance of "Quem Somos" (chapter 03 at the time of this
// microfix, renumbered to 02 by a later client feedback round — see
// tests/home-abav-closure.test.ts/home-narrative-abav.test.ts for the
// current numbering; wider text/image columns,
// modestly larger headline, wider body measure, stronger CTA). Not a
// redesign, not a reopening of the ABAV closure — see
// tests/home-abav-closure.test.ts and tests/home-abav-microfix.test.ts for
// the rounds this builds on, unaffected here except the one lede sentence.
// ---------------------------------------------------------------------------

const home = source("src/routes/index.tsx");

// ---------------------------------------------------------------------------
// PART A — Hero punctuation
// ---------------------------------------------------------------------------

test("Hero: final lede is exactly the comma version, old em-dash version is absent", () => {
  assert.match(
    home,
    /lede="Uma agência completa, com DNA jornalístico, inteligência estratégica e visão de futuro, e com os sócios envolvidos de perto em cada projeto\."/,
  );
  assert.doesNotMatch(
    home,
    /visão de futuro — e com os sócios envolvidos de perto em cada projeto/,
  );
});

test("Hero: no other Hero copy changed by this microfix", () => {
  const hero = home.slice(home.indexOf("<HeroCover"), home.indexOf("media={"));
  assert.match(hero, /kicker="Edição contínua"/);
  assert.match(hero, /headline="Comunicação que gera visibilidade, reputação e negócios\."/);
  assert.match(
    hero,
    /supportingStatement="Transformamos informação, conteúdo e relacionamento em grandes resultados para marcas, empresas e instituições\."/,
  );
});

test("no site-wide punctuation audit occurred — only this one Hero sentence's em dash was touched", () => {
  // Institutional 01 paragraph: sanity check it exists and, like Novos
  // capítulos below, has never had an em dash — pinning exact prose here
  // would make this test as fragile as the one this comment used to
  // describe; the intent is the absence of an em dash, not a frozen
  // wording, since both paragraphs are legitimately revised over time by
  // later, separate copy rounds.
  const institutional01 = home.slice(
    home.indexOf("A MM Editorial nasceu"),
    home.indexOf("</p>", home.indexOf("A MM Editorial nasceu")),
  );
  assert.ok(institutional01.length > 0, "institutional 01 paragraph not found");
  assert.doesNotMatch(institutional01, /—/);

  // Novos capítulos' body copy legitimately contains no em dash; this is a
  // targeted sanity check that this historically-dash-free copy block was
  // not incidentally rewritten to include one as a side effect of this fix
  // (or any later copy round) — the wording itself is free to evolve.
  const novosCapitulos = home.slice(
    home.indexOf('id="novos-capitulos"'),
    home.indexOf("05 — CONTATO"),
  );
  assert.ok(novosCapitulos.length > 0, "Novos capítulos section not found");
  assert.doesNotMatch(novosCapitulos, /—/);
});

// ---------------------------------------------------------------------------
// PART B — Quem Somos rebalance (chapter 03 at the time of this microfix,
// now chapter 02 — see the comment above)
// ---------------------------------------------------------------------------

const chapter03 = home.slice(home.indexOf('id="quem-somos-teaser"'), home.indexOf("<LogoMarquee"));

test("Quem Somos: section identity unchanged — still labeled Quem Somos (index renumbered to 02 by a later round)", () => {
  assert.match(chapter03, /index="02" label="Quem Somos"/);
});

test("03: exact approved headline/body copy is unchanged (only presentation, not wording, was touched)", () => {
  assert.match(chapter03, /Uma equipe para cada necessidade/);
  assert.match(
    chapter03,
    /A força da MM Editorial está na experiência e na diversidade de conhecimentos de sua/,
  );
  assert.match(chapter03, /E o melhor: os sócios acompanham cada projeto de perto\./);
});

test("03: follow-up word swap (client request) — 'diferentes frentes', not 'diferentes desafios'; rest of the paragraph untouched", () => {
  assert.match(chapter03, /capazes de atuar de forma integrada em\s*\n?\s*diferentes frentes\./);
  assert.doesNotMatch(chapter03, /diferentes desafios/);
});

test("03: CTA text and destination are unchanged", () => {
  assert.match(chapter03, />\s*Conheça nossa equipe\s*</);
  assert.match(chapter03, /href="\/quem-somos"/);
});

test("03: /fotos/quem-somos.jpg remains the image, exactly one <img>", () => {
  assert.match(chapter03, /src="\/fotos\/quem-somos\.jpg"/);
  assert.equal((chapter03.match(/<img\b/g) ?? []).length, 1);
});

test("03: desktop grid rebalanced to text~6 / gap / image~5 columns (was 7 / gap / 4)", () => {
  assert.match(chapter03, /lg:col-span-6/);
  assert.match(chapter03, /lg:col-span-5 lg:col-start-8/);
  assert.doesNotMatch(chapter03, /lg:col-span-7/);
  assert.doesNotMatch(chapter03, /lg:col-span-4 lg:col-start-9/);
});

test("03: headline scales up from display-md to display-lg — a shared register (not Hero-sized)", () => {
  const headingBlock = chapter03.slice(0, chapter03.indexOf("Uma equipe para cada necessidade"));
  assert.match(headingBlock, /display-lg/);
  assert.doesNotMatch(chapter03, /display-md/);
  assert.doesNotMatch(chapter03, /display-hero/);
  assert.doesNotMatch(chapter03, /display-xl/);
});

test("03: body measure widens from max-w-xl to max-w-2xl, matching chapter 01's paragraph width", () => {
  assert.match(chapter03, /max-w-2xl/);
  assert.doesNotMatch(chapter03, /max-w-xl/);
});

test("03: CTA gains stronger conversion treatment — same underline-on-hover family the Header's own conversion CTA uses, never a filled SaaS button", () => {
  assert.match(chapter03, /thread-hover-row-cta/);
  assert.doesNotMatch(chapter03, /class[Nn]ame="[^"]*\bbg-brand\b[^"]*"[^>]*>\s*Conheça/);
  assert.doesNotMatch(chapter03, /rounded/);
});

test("03: image sizing grew (5 cols vs previous 4) while keeping the same landscape crop discipline used elsewhere on Home", () => {
  assert.match(chapter03, /aspect-\[8\/5\]/);
  assert.match(chapter03, /object-cover/);
});

test("03: mobile/tablet stacking order is unchanged — both blocks still full-width and stacked below lg", () => {
  assert.match(chapter03, /col-span-4 md:col-span-6 lg:col-span-6/);
  assert.match(chapter03, /col-span-4 mt-8 md:col-span-6 lg:col-span-5 lg:col-start-8 lg:mt-0/);
});

test("03: Método/Tempo and old PeopleHistoryMovement stay absent", () => {
  assert.doesNotMatch(chapter03, /methodNotes/);
  assert.doesNotMatch(chapter03, /MÉTODO/);
  assert.doesNotMatch(chapter03, /<PeopleHistoryMovement/);
});

// ---------------------------------------------------------------------------
// STRUCTURE / REGRESSIONS
// ---------------------------------------------------------------------------

test("structure: Home chapter order matches the current (post client-feedback-round) numbering", () => {
  const order = [
    ["<HeroCover", "hero"],
    ['index="01" label="30 anos de história"', "01"],
    ["<CapabilityStrip", "frentes de comunicação (unnumbered)"],
    ['label="MM Editorial em números"', "MM em números (unnumbered)"],
    ['index="02" label="Quem Somos"', "02"],
    ["<LogoMarquee", "marcas na trajetória (unnumbered)"],
    ["<HomeCases", "03"],
    ['id="novos-capitulos"', "04"],
    ['index="05" label="Contato"', "05"],
  ] as const;
  let cursor = -1;
  for (const [needle, label] of order) {
    const at = home.indexOf(needle);
    assert.ok(at > cursor, `${label} (${needle}) out of order or missing`);
    cursor = at;
  }
});

test("regression: no previously removed Home section returns", () => {
  // HomeCases is deliberately NOT in this list — client decision (Marta,
  // review round) restored it as chapter 03 (see
  // tests/home-abav-closure.test.ts's "restoration" test).
  assert.doesNotMatch(home, /<HomeCurrentOrganizations/);
  assert.doesNotMatch(home, /<EditorialStream/);
  assert.doesNotMatch(home, /<BackstageReel/);
  const code = home.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  assert.doesNotMatch(code, /Profundidade/);
});

test("regression: the four supplied Home photo assignments are unchanged (Hero/01/02/04)", () => {
  const imgSrcs = [...home.matchAll(/<img\s[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(
    imgSrcs.sort(),
    [
      "/fotos/30-anos-de-historia.jpg",
      "/fotos/novos-capitulos.jpg",
      "/fotos/quem-somos.jpg",
      "/fotos/topo-home.jpg",
    ].sort(),
  );
});

test("regression: Hero responsive safeguards (min-height panel, right-gutter inset, viewport-aware scale) remain untouched", () => {
  const heroCover = source("src/components/editorial/HeroCover.tsx");
  // Home responsive polish round(s) bounded the min-height with a ceiling,
  // then (after real-monitor review) replaced `80vh` itself as the main
  // growth curve (`max(80vh,560px)` → `clamp(560px,80vh,860px)` →
  // `clamp(560px,62vh,700px)`) so tall/large monitors no longer get an
  // oversized media field — see tests/hero-responsive.test.ts. The rest of
  // the architecture is untouched.
  assert.match(heroCover, /lg:min-h-\[clamp\(560px,62vh,700px\)\]/);
  assert.match(heroCover, /lg:mr-\[var\(--grid-margin\)\]/);
  assert.match(heroCover, /display-hero/);
});

test("regression: metrics behavior unchanged; CapabilityStrip wired to the shared communicationServices source (see tests/communication-services.test.ts for the current official list)", () => {
  assert.match(home, /\{siteMetrics\.length > 0 \? \(\s*\n\s*<MetricsStrip/);
  const call = home.slice(
    home.indexOf("<CapabilityStrip"),
    home.indexOf("{siteMetrics.length > 0"),
  );
  assert.match(call, /communicationServices\.map/);
});

test("regression: /quem-somos page itself is unchanged by this microfix", () => {
  const page = source("src/routes/quem-somos.tsx");
  assert.match(page, /createFileRoute\("\/quem-somos"\)/);
  assert.doesNotMatch(page, /fotos\/quem-somos\.jpg/);
});

test("regression: /eventos route is unchanged (nav entry temporarily renamed to Serviços by a later polish round)", () => {
  // /eventos itself later became real public delivery in Slice D (its own
  // data-aware indexability — see tests/public-events.test.ts), unrelated
  // to this Home polish microfix round. A later "Marcel micro-polish"
  // round temporarily swapped the nav item pointing at /eventos to
  // "Serviços" → /servicos (see tests/eventos-navigation.test.ts).
  const site = source("src/config/site.ts");
  assert.doesNotMatch(site, /label: "Eventos", to: "\/eventos"/);
  assert.match(site, /label: "Serviços", to: "\/servicos"/);
});

// This Home polish slice itself never touched migrations. The intent isn't
// "the migrations directory is frozen forever" — later, separate slices
// (Organization long-form body, Editorial Date, the WordPress Release
// migration, etc.) legitimately keep adding migrations after this one. The
// invariant this guards is narrower: this slice's own migrations-through-
// 0012 prefix is never renamed, reordered, or deleted by unrelated later
// work — so it asserts a PREFIX match, not an exact/frozen list, and never
// needs editing again for a later additive migration.
test("regression: migrations through 0012 are unchanged — still exactly 0001-0012 as a prefix (later additive migrations are expected and fine)", () => {
  const dir = new URL("../src/server/editorial/db/migrations/", import.meta.url);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const migrationsThroughThisSlice = [
    "0001_init.sql",
    "0002_media_foundation.sql",
    "0003_media_review_confirmations.sql",
    "0004_organizations.sql",
    "0005_cases.sql",
    "0006_home_case_curation.sql",
    "0007_trash_lifecycle.sql",
    "0008_permanent_delete.sql",
    "0009_events.sql",
    "0010_organization_body.sql",
    "0011_article_editorial_date.sql",
    "0012_wordpress_public_archive.sql",
  ];
  assert.deepEqual(files.slice(0, migrationsThroughThisSlice.length), migrationsThroughThisSlice);
  assert.ok(files.length >= migrationsThroughThisSlice.length);
});
