import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// ---------------------------------------------------------------------------
// MM EDITORIAL — ABAV HOME MICROFIX
// Client-supplied photography (public/fotos/*.jpg) + official WhatsApp/
// Instagram contacts, layered on top of the already-approved ABAV Home
// closure (282a8af) — not a reopening or redesign of it. See
// tests/home-abav-closure.test.ts for the closure round's own coverage,
// unaffected by this round except where explicitly noted there.
//
// Source-string assertions (established technique in this codebase — see
// tests/presentation-integrity.test.ts): no component-rendering harness
// exists, so exact literal structure/copy is checked directly against
// route/component source.
// ---------------------------------------------------------------------------

const home = source("src/routes/index.tsx");
const site = source("src/config/site.ts");

// ---------------------------------------------------------------------------
// HERO
// ---------------------------------------------------------------------------

test("Hero: exact Marcel copy is unchanged (lede punctuation updated by the Home polish microfix — see tests/home-polish-microfix.test.ts)", () => {
  const hero = home.slice(home.indexOf("<HeroCover"), home.indexOf("media={"));
  assert.match(hero, /kicker="Edição contínua"/);
  assert.match(hero, /headline="Comunicação que gera visibilidade, reputação e negócios\."/);
  assert.match(
    hero,
    /supportingStatement="Transformamos informação, conteúdo e relacionamento em grandes resultados para marcas, empresas e instituições\."/,
  );
  assert.match(
    hero,
    /lede="Uma agência completa, com DNA jornalístico, inteligência estratégica e visão de futuro, e com os sócios envolvidos de perto em cada projeto\."/,
  );
});

test("Hero: topo-home.jpg is used in the approved Hero media box, unconditionally (no more showPresentationPreview gate on this slot)", () => {
  const heroBlock = home.slice(
    home.indexOf("<HeroCover"),
    home.indexOf("/>", home.indexOf("<HeroCover")) + 2,
  );
  assert.match(heroBlock, /src="\/fotos\/topo-home\.jpg"/);
  assert.doesNotMatch(heroBlock, /showPresentationPreview/);
  assert.doesNotMatch(heroBlock, /EditorialImagePlaceholder/);
  // Exactly one <img> in the Hero media slot — no second image alongside it.
  assert.equal((heroBlock.match(/<img\b/g) ?? []).length, 1);
});

test('Hero: the real, currently-rendered LCP image carries fetchPriority="high" — a surgical hint only, no other Hero attribute touched', () => {
  const heroBlock = home.slice(
    home.indexOf("<HeroCover"),
    home.indexOf("/>", home.indexOf("<HeroCover")) + 2,
  );
  assert.match(heroBlock, /fetchPriority="high"/);
  // Every other verified Hero <img> attribute is unchanged.
  assert.match(heroBlock, /width=\{5260\}/);
  assert.match(heroBlock, /height=\{5774\}/);
  assert.match(heroBlock, /loading="eager"/);
  assert.match(heroBlock, /decoding="async"/);
  assert.match(heroBlock, /className="h-full w-full object-cover"/);
  // Exactly one occurrence — no second fetchPriority hint sneaked in elsewhere.
  assert.equal((heroBlock.match(/fetchPriority=/g) ?? []).length, 1);
});

test("Hero: no extra Hero media section appears — HeroCover is still called exactly once", () => {
  assert.equal((home.match(/<HeroCover/g) ?? []).length, 1);
});

test("Hero: responsive architecture (min-height panel, right-gutter inset, viewport-aware headline scale) is untouched", () => {
  const heroCover = source("src/components/editorial/HeroCover.tsx");
  // Home responsive polish round(s): min-height gained an explicit ceiling
  // and, after real-monitor review, dropped `80vh` as its main growth
  // curve too (was `max(80vh,560px)`, then `clamp(560px,80vh,860px)`, now
  // `clamp(560px,62vh,700px)` — see tests/hero-responsive.test.ts for the
  // dedicated coverage) so a tall/large monitor no longer renders an
  // oversized media field; the architecture itself (growable min-height,
  // right gutter, viewport-aware headline scale) is otherwise untouched.
  assert.match(heroCover, /lg:min-h-\[clamp\(560px,62vh,700px\)\]/);
  assert.match(heroCover, /lg:mr-\[var\(--grid-margin\)\]/);
  assert.match(heroCover, /display-hero/);
});

test("Hero: image src is local, never hotlinked/external, and alt text does not identify photographed people", () => {
  const heroBlock = home.slice(
    home.indexOf("<HeroCover"),
    home.indexOf("/>", home.indexOf("<HeroCover")) + 2,
  );
  assert.match(heroBlock, /src="\/fotos\/topo-home\.jpg"/);
  assert.doesNotMatch(heroBlock, /src="https?:\/\//);
  const altMatch = heroBlock.match(/alt="([^"]*)"/);
  assert.ok(altMatch, "Hero image is missing an alt attribute");
  assert.doesNotMatch(altMatch![1] ?? "", /marcel|marta|mauro/i);
});

// ---------------------------------------------------------------------------
// 01 — 30 ANOS DE HISTÓRIA
// ---------------------------------------------------------------------------

test("01: heading and approved paragraph remain exactly unchanged", () => {
  const chapter = home.slice(home.indexOf('id="trinta-anos"'), home.indexOf("<CapabilityStrip"));
  assert.match(chapter, /label="30 anos de história"/);
  assert.match(
    chapter,
    /A MM Editorial nasceu há mais de 30 anos, a partir da experiência de profissionais que/,
  );
  assert.match(
    chapter,
    /novas formas de gerar visibilidade, reputação e valor para seus\s+clientes\./,
  );
});

test("01: 30-anos-de-historia.jpg renders as the chapter's single supporting photograph", () => {
  const chapter = home.slice(home.indexOf('id="trinta-anos"'), home.indexOf("<CapabilityStrip"));
  assert.match(chapter, /src="\/fotos\/30-anos-de-historia\.jpg"/);
  assert.equal((chapter.match(/<img\b/g) ?? []).length, 1);
});

test('01: the old "Trabalho da MM em ação" placeholder text never returns', () => {
  assert.doesNotMatch(home, /Trabalho da MM em ação/);
});

// ---------------------------------------------------------------------------
// QUEM SOMOS (chapter 03 at the time of this microfix, renumbered to 02 by
// a later client feedback round)
// ---------------------------------------------------------------------------

test("Quem Somos: exact heading/body remain, CTA text and href are unchanged", () => {
  const chapter = home.slice(home.indexOf('id="quem-somos-teaser"'), home.indexOf("<LogoMarquee"));
  assert.match(chapter, /Uma equipe para cada necessidade/);
  assert.match(
    chapter,
    /A força da MM Editorial está na experiência e na diversidade de conhecimentos de sua/,
  );
  assert.match(chapter, />\s*Conheça nossa equipe\s*</);
  assert.match(chapter, /href="\/quem-somos"/);
});

test("Quem Somos: quem-somos.jpg renders as restrained supporting media, without restoring Método/Tempo or verbose PeopleHistoryMovement", () => {
  const chapter = home.slice(home.indexOf('id="quem-somos-teaser"'), home.indexOf("<LogoMarquee"));
  assert.match(chapter, /src="\/fotos\/quem-somos\.jpg"/);
  assert.equal((chapter.match(/<img\b/g) ?? []).length, 1);
  assert.doesNotMatch(home, /methodNotes/);
  assert.doesNotMatch(home, /<PeopleHistoryMovement/);
  assert.doesNotMatch(home, /proximityLines/);
});

// ---------------------------------------------------------------------------
// 04 — NOVOS CAPÍTULOS
// ---------------------------------------------------------------------------

test("04: section remains numbered 04, approved copy is unchanged", () => {
  const chapter = home.slice(home.indexOf('id="novos-capitulos"'), home.indexOf('id="contato"'));
  assert.match(chapter, />\s*04\s*</);
  // Content round (Marta): exact client-provided copy replaced the earlier
  // approved text — see tests/home-chapter-04-content.test.ts for the full
  // four-paragraph + CTA coverage of this later round.
  assert.match(
    chapter,
    /A experiência construída em mais de 30 anos também abre espaço para novos\s+mercados\s+e\s+possibilidades\s+de\s+atuação\./,
  );
  assert.match(
    chapter,
    /Turismo, hospitalidade, gastronomia e outros segmentos fazem parte dessa nova etapa\s+da MM Editorial, ampliando nosso campo de atuação/,
  );
  assert.match(chapter, /Marcel Vincenti/);
});

test("04: novos-capitulos.jpg renders in place of the old placeholder — no duplicate media block, no environment gate", () => {
  const chapter = home.slice(home.indexOf('id="novos-capitulos"'), home.indexOf('id="contato"'));
  assert.match(chapter, /src="\/fotos\/novos-capitulos\.jpg"/);
  assert.equal((chapter.match(/<img\b/g) ?? []).length, 1);
  assert.doesNotMatch(chapter, /EditorialImagePlaceholder/);
  assert.doesNotMatch(chapter, /showPresentationPreview/);
});

// ---------------------------------------------------------------------------
// CONTACT — WhatsApp / e-mail
// ---------------------------------------------------------------------------

test("Contact: official WhatsApp exists in centralized configuration with the exact required href/value", () => {
  const contactsArray = site.slice(site.indexOf("contacts: ["), site.indexOf("] as ContactLink[]"));
  assert.match(contactsArray, /label: "WhatsApp"/);
  assert.match(contactsArray, /value: "\+55 11 99369-3707"/);
  assert.match(contactsArray, /href: "https:\/\/wa\.me\/5511993693707"/);
});

test("Contact: renders the real WhatsApp action, no fake action exists, e-mail fallback remains", () => {
  const contato = home.slice(home.indexOf('index="05" label="Contato"'));
  assert.match(contato, /\{whatsapp \? \(/);
  assert.match(contato, /href=\{whatsapp\.href\}/);
  assert.doesNotMatch(contato, /href="#"/);
  assert.doesNotMatch(contato, /wa\.me\/\d/); // href is sourced from config, never hardcoded here
  assert.match(contato, /<ContactLinks \/>/);
});

test("Contact: no photograph was added to the Contact chapter", () => {
  const contato = home.slice(home.indexOf('index="05" label="Contato"'));
  assert.doesNotMatch(contato, /<img\b/);
  assert.doesNotMatch(contato, /fotos\//);
});

// ---------------------------------------------------------------------------
// INSTAGRAM
// ---------------------------------------------------------------------------

test("Instagram: official URL is exactly https://www.instagram.com/mmeditorial/, configured exactly once", () => {
  const socialsArray = site.slice(site.indexOf("socials: ["), site.indexOf("] as SocialLink[]"));
  const matches = socialsArray.match(/https:\/\/www\.instagram\.com\/mmeditorial\/"/g) ?? [];
  assert.equal(matches.length, 1);
  assert.match(
    socialsArray,
    /label: "Instagram", href: "https:\/\/www\.instagram\.com\/mmeditorial\/"/,
  );
});

// ---------------------------------------------------------------------------
// STRUCTURE LOCK — ABAV Home closure order/removals must remain intact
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

test("structure: no previously removed Home section returns", () => {
  // HomeCases is deliberately NOT in this list — client decision (Marta,
  // review round) restored it as chapter 03, replacing
  // HomeCurrentOrganizations/"O Que Estamos Fazendo Agora" (see the
  // STRUCTURE LOCK test above and tests/editorial-public-home.test.ts).
  assert.doesNotMatch(home, /<HomeCurrentOrganizations/);
  assert.doesNotMatch(home, /<EditorialStream/);
  assert.doesNotMatch(home, /<BackstageReel/);
  assert.doesNotMatch(home, /<PeopleHistoryMovement/);
  const code = home.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
  assert.doesNotMatch(code, /Profundidade/);
});

test("capabilities: CapabilityStrip is wired to the shared communicationServices source (see tests/communication-services.test.ts for the current official list)", () => {
  const call = home.slice(
    home.indexOf("<CapabilityStrip"),
    home.indexOf("{siteMetrics.length > 0"),
  );
  assert.match(call, /communicationServices\.map/);
});

test("metrics: hybrid real-metric/preview behavior unchanged", () => {
  assert.match(home, /\{siteMetrics\.length > 0 \? \(\s*\n\s*<MetricsStrip/);
  assert.match(home, /extraSlots=\{/);
  assert.match(home, /<MetricsPreview label="MM Editorial em números" \/>/);
});

// ---------------------------------------------------------------------------
// REGRESSIONS
// ---------------------------------------------------------------------------

test("regression: /quem-somos page itself is unchanged by this microfix", () => {
  const page = source("src/routes/quem-somos.tsx");
  assert.match(page, /createFileRoute\("\/quem-somos"\)/);
  // The microfix's quem-somos.jpg lives only in index.tsx's Home teaser —
  // never inside the /quem-somos route itself.
  assert.doesNotMatch(page, /fotos\/quem-somos\.jpg/);
});

test("regression: Event Admin routes are unchanged (nav entry temporarily renamed to Serviços by a later polish round)", () => {
  // /eventos itself later became real public delivery in Slice D (its own
  // data-aware indexability — see tests/public-events.test.ts), unrelated
  // to this ABAV Home microfix round. A later "Marcel micro-polish" round
  // temporarily swapped the nav item pointing at /eventos to "Serviços" →
  // /servicos (see tests/eventos-navigation.test.ts) — Admin routes and
  // the public route itself were never touched.
  assert.doesNotMatch(site, /label: "Eventos", to: "\/eventos"/);
  assert.match(site, /label: "Serviços", to: "\/servicos"/);
  for (const path of ["src/routes/admin.eventos.tsx", "src/routes/admin.eventos_.$contentId.tsx"]) {
    assert.doesNotThrow(() => source(path));
  }
});

// This ABAV Home slice itself never touched migrations. The intent isn't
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

test("regression: no public routing changes — /clientes still loads real public Organizations", () => {
  const page = source("src/routes/clientes.tsx");
  assert.match(page, /createFileRoute\("\/clientes"\)/);
  assert.match(page, /loadPublicOrganizations/);
});
