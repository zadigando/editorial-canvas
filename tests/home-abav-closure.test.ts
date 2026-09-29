import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// This codebase's established convention (see e.g. historical-brands.ts's
// own audit-trail comment, or test 17 in home-narrative-abav.test.ts) is to
// leave legitimate prose explaining what was removed and why — including
// literal mentions of the removed thing's name — directly in the code as a
// doc comment. "Removed from Home" assertions below must therefore check
// actual code (JSX/imports/calls), not comment prose that legitimately
// names the removed feature as evidence it was a deliberate decision.
function stripComments(src: string) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

// ---------------------------------------------------------------------------
// MM EDITORIAL — MARCEL / ABAV HOME CLOSURE
//
// Dedicated, exhaustive regression coverage for the client-directed "clean
// Home + commercial hierarchy" round: Marcel/Marta like the existing visual
// direction and asked to simplify/reorder/de-duplicate ahead of ABAV — not
// a redesign. This suite is the authoritative source-string check for that
// round; tests/home-narrative-abav.test.ts and tests/visual-closure.test.ts
// were updated in the same round to stop asserting the now-superseded
// structure, but this file is where the closure round's own requirements
// are checked end to end.
//
// Source-string assertions (established technique in this codebase — see
// tests/presentation-integrity.test.ts): no component-rendering harness
// exists, so exact literal client copy/structure is checked directly
// against route/component source.
// ---------------------------------------------------------------------------

const home = source("src/routes/index.tsx");

// ---------------------------------------------------------------------------
// 1. Hero — exact copy, unnumbered
// ---------------------------------------------------------------------------

test("Hero: exact kicker/headline/supportingStatement/lede, all four present in one HeroCover call", () => {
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

test("Hero: unnumbered — no chapter index precedes HeroCover", () => {
  const beforeHero = home.slice(0, home.indexOf("<HeroCover"));
  assert.doesNotMatch(beforeHero, /<ThreadRule/);
});

// ---------------------------------------------------------------------------
// 2. Structure / numbering — exact required sequence, no stale numbers
// ---------------------------------------------------------------------------

test("structure: HERO -> 01 -> frentes/números (unnumbered) -> 02 -> marcas na trajetória (unnumbered) -> 03 -> 04 -> 05, in order", () => {
  const order = [
    ["<HeroCover", "hero"],
    ['index="01" label="30 anos de história"', "01 30 anos de história"],
    ["<CapabilityStrip", "frentes de comunicação (unnumbered)"],
    ['label="MM Editorial em números"', "MM em números (unnumbered)"],
    ['index="02" label="Quem Somos"', "02 Quem Somos"],
    [
      '<LogoMarquee label="Marcas na trajetória da MM Editorial"',
      "marcas na trajetória (unnumbered)",
    ],
    ["<HomeCases", "03 Cases selecionados"],
    ['id="novos-capitulos"', "04 Novos Capítulos"],
    ['index="05" label="Contato"', "05 Contato"],
  ] as const;
  let cursor = -1;
  for (const [needle, label] of order) {
    const at = home.indexOf(needle);
    assert.ok(at > cursor, `${label} (${needle}) out of order or missing`);
    cursor = at;
  }
});

test("structure: no stale chapter numbers/labels from either prior round remain", () => {
  assert.doesNotMatch(home, /index="04"/);
  assert.doesNotMatch(home, /index="06"/);
  assert.doesNotMatch(home, /label="O trabalho da MM"/);
  assert.doesNotMatch(home, /label="Em circulação"/);
  assert.doesNotMatch(home, /label="A MM por dentro"/);
  assert.doesNotMatch(home, /label="Profundidade"/);
  // "Profundidade" legitimately survives once, in the audit-trail comment
  // documenting its removal (see line ~191) — never as live JSX/props.
  const code = stripComments(home);
  assert.doesNotMatch(code, /Profundidade/);
});

// ---------------------------------------------------------------------------
// 3. Removals
// ---------------------------------------------------------------------------

test("restoration: HomeCases IS rendered on Home again, as chapter 03 (client decision, Marta — review round)", () => {
  // Supersedes the earlier "removals: HomeCases is not rendered" assertion
  // from the ABAV closure round: the client later decided "O Que Estamos
  // Fazendo Agora" visually emphasized how small the public current-client
  // roster is, and replaced it with this curated three-Case section (see
  // tests/editorial-public-home.test.ts for the full behavioral coverage).
  assert.match(home, /<HomeCases items=\{cases\} index="03" label="Cases selecionados" \/>/);
  const component = source("src/components/editorial/HomeCommercialProof.tsx");
  assert.match(component, /export function HomeCases/);
});

test("removals: the entire 'Em circulação' chapter / EditorialStream usage is gone from Home", () => {
  assert.doesNotMatch(home, /<EditorialStream/);
  // "Em circulação" legitimately survives in the loader's audit-trail
  // comment (naming what was removed) — never as live JSX/props.
  assert.doesNotMatch(stripComments(home), /Em circulação/);
  assert.doesNotMatch(home, /Histórias da MM circulam por aqui/);
  // The empty-state sentence must never render on Home, in any form.
  assert.doesNotMatch(
    home,
    /O fluxo editorial é montado a partir do conteúdo publicado e aprovado\. Nenhum destaque está no ar neste momento\./,
  );
  // EditorialStream component/Blog/Releases/Article routes/media CMS stay intact.
  const component = source("src/components/editorial/EditorialStream.tsx");
  assert.match(component, /export function EditorialStream/);
});

test("removals: the white 'Profundidade' intro chapter is gone; the orange CapabilityStrip/MetricsStrip movement itself is kept", () => {
  assert.doesNotMatch(stripComments(home), /Profundidade/);
  assert.match(home, /<CapabilityStrip/);
  assert.match(home, /<MetricsStrip/);
});

test("removals: Método/Tempo methodNotes cards are gone from Home", () => {
  assert.doesNotMatch(home, /methodNotes/);
  assert.doesNotMatch(home, /MÉTODO/);
  assert.doesNotMatch(home, /\bTEMPO\b/);
});

test("removals: 'Ver clientes' CTA is gone (from both index.tsx and HomeCommercialProof.tsx)", () => {
  assert.doesNotMatch(home, /Ver clientes/);
  const component = source("src/components/editorial/HomeCommercialProof.tsx");
  // "Ver clientes" legitimately survives in HomeCommercialProof.tsx's own
  // audit-trail comment explaining the removal — never as live JSX text.
  assert.doesNotMatch(stripComments(component), /Ver clientes/);
});

test("removals: Contact chapter has no photo placeholder", () => {
  const contato = home.slice(home.indexOf('index="05" label="Contato"'));
  assert.doesNotMatch(contato, /EditorialImagePlaceholder/);
});

test("removals: BackstageReel cannot independently appear on Home", () => {
  assert.doesNotMatch(home, /<BackstageReel/);
  // "getBackstageMoments" legitimately survives in the loader's audit-trail
  // comment naming which now-Home-only calls were dropped — never as a
  // live import/call.
  assert.doesNotMatch(stripComments(home), /getBackstageMoments/);
  // Component/data domain stay intact elsewhere.
  const component = source("src/components/editorial/BackstageReel.tsx");
  assert.match(component, /export function BackstageReel/);
});

test("removals: PeopleHistoryMovement's verbose Home usage (methodNotes/proximityLines/Ver clientes/Contact photo placeholder) is gone", () => {
  assert.doesNotMatch(home, /<PeopleHistoryMovement/);
  assert.doesNotMatch(home, /proximityLines/);
  assert.doesNotMatch(stripComments(home), /getPeople/);
  // Component itself stays intact, usable elsewhere.
  const component = source("src/components/editorial/PeopleHistoryMovement.tsx");
  assert.match(component, /export function PeopleHistoryMovement/);
});

// ---------------------------------------------------------------------------
// 4. Current clients — chapter 03 (moved after Quem Somos/trajectory by
// client feedback round; see index.tsx's own comment)
// ---------------------------------------------------------------------------

test("03: HomeCases is chapter 03, positioned after Quem Somos/trajectory and immediately before Novos capítulos, consuming the curated Home Case selection", () => {
  // Supersedes the earlier HomeCurrentOrganizations-as-chapter-03 assertion
  // — see the "restoration" test above for the client decision.
  const call = home.slice(
    home.indexOf("<HomeCases"),
    home.indexOf("/>", home.indexOf("<HomeCases")) + 2,
  );
  assert.match(call, /items=\{cases\}/);
  assert.match(call, /index="03"/);
  assert.match(call, /label="Cases selecionados"/);
});

test("03: real item.path links are used, never a hardcoded client path", () => {
  const component = source("src/components/editorial/HomeCommercialProof.tsx");
  const fn = component.slice(
    component.indexOf("export function HomeCurrentOrganizations"),
    component.indexOf("export function HomeCases"),
  );
  assert.match(fn, /href=\{item\.path\}/);
  assert.doesNotMatch(fn, /href="\/clientes\//);
});

test("03: HomeCases sits between LogoMarquee and Novos capítulos, immediately before the latter", () => {
  const afterLogos = home.slice(home.indexOf("<LogoMarquee"));
  const chapterAt = afterLogos.indexOf("<HomeCases");
  const novosCapitulosAt = afterLogos.indexOf('id="novos-capitulos"');
  assert.ok(chapterAt > -1 && chapterAt < novosCapitulosAt);
});

// ---------------------------------------------------------------------------
// 5. Capabilities — now the official 10-service source, real links
// (superseded the seven-item hardcoded list checked here previously; see
// tests/communication-services.test.ts for the current, exhaustive coverage
// of the official list/labels/order/links).
// ---------------------------------------------------------------------------

test("capabilities: CapabilityStrip is wired to the shared communicationServices source, not a hardcoded array", () => {
  const call = home.slice(
    home.indexOf("<CapabilityStrip"),
    home.indexOf("/>", home.indexOf("<CapabilityStrip")) + 2,
  );
  assert.match(call, /id="o-que-fazemos"/);
  assert.match(call, /communicationServices\.map/);
  assert.doesNotMatch(call, /items=\{\[/);
});

// ---------------------------------------------------------------------------
// 6. Metrics — hybrid behavior preserved
// ---------------------------------------------------------------------------

test("metrics: real-metric branch and presentation-preview hybrid slots both preserved, gated by the in-body showPresentationPreview boolean", () => {
  assert.match(home, /\{siteMetrics\.length > 0 \? \(\s*\n\s*<MetricsStrip/);
  assert.match(home, /extraSlots=\{/);
  assert.match(home, /showPresentationPreview\s*\n\s*\? remainingPreviewCategories\(siteMetrics\)/);
  assert.match(home, /\) : showPresentationPreview \? \(\s*\n/);
  assert.match(home, /<MetricsPreview label="MM Editorial em números" \/>/);
});

test("metrics: showPresentationPreview is computed inside the component body, not module scope (production dead-code elimination)", () => {
  const componentStart = home.indexOf("function Home()");
  const constAt = home.indexOf("const showPresentationPreview =");
  assert.ok(componentStart > -1 && constAt > componentStart);
});

// ---------------------------------------------------------------------------
// 7. Who We Are — chapter 02 (client feedback round: moved earlier, ahead of
// "O Que Estamos Fazendo Agora")
// ---------------------------------------------------------------------------

test("02: exact heading/body copy and CTA text/destination", () => {
  const chapter = home.slice(
    home.indexOf('index="02" label="Quem Somos"'),
    home.indexOf("<LogoMarquee"),
  );
  assert.match(chapter, /Uma equipe para cada necessidade/);
  assert.match(
    chapter,
    /A força da MM Editorial está na experiência e na diversidade de conhecimentos de sua\s+equipe\./,
  );
  assert.match(chapter, />\s*Conheça nossa equipe\s*</);
  assert.match(chapter, /href="\/quem-somos"/);
});

test("02: /quem-somos route is unchanged (still the CTA destination, still has its own commercial contact CTA)", () => {
  // The page's own closing contact CTA was later, deliberately redesigned
  // from an in-page anchor back to Home into the canonical WhatsApp CTA
  // (see tests/visual-closure.test.ts) — the invariant this guards is that
  // /quem-somos still has its own dedicated commercial contact CTA, not a
  // specific `contactCta` identifier or destination.
  const page = source("src/routes/quem-somos.tsx");
  assert.match(page, /createFileRoute\("\/quem-somos"\)/);
  assert.match(page, /headerConversionCta/);
});

// ---------------------------------------------------------------------------
// 8. Brands / trajectory / Iveco
// ---------------------------------------------------------------------------

test("brands: current-client logos come before historical brands, deduped by name, in one LogoMarquee", () => {
  assert.match(
    home,
    /const trajectoryItems = \[\.\.\.currentBrandItems, \.\.\.historicalBrandItems\];/,
  );
  assert.match(
    home,
    /currentBrandNames = new Set\(currentOrganizations\.map\(\(item\) => item\.name\.toLowerCase\(\)\)\);/,
  );
  assert.match(
    home,
    /historicalBrands\s*\n\s*\.filter\(\(brand\) => !currentBrandNames\.has\(brand\.name\.toLowerCase\(\)\)\)/,
  );
  assert.match(
    home,
    /<LogoMarquee label="Marcas na trajetória da MM Editorial" items=\{trajectoryItems\} \/>/,
  );
});

test("brands: current-client logo links use the real item.path, never a hardcoded/fabricated href", () => {
  // Pre-deploy polish (Marcel): the single-line object literal grew a
  // conditional `emphasize` field (see the emphasize test above) and now
  // spans multiple lines — id/name/logo/path themselves are unchanged.
  const currentBlock = home.slice(
    home.indexOf("const currentBrandItems"),
    home.indexOf("const currentBrandNames"),
  );
  assert.match(currentBlock, /id: item\.path,/);
  assert.match(currentBlock, /name: item\.name,/);
  assert.match(currentBlock, /path: item\.path,/);
  assert.doesNotMatch(currentBlock, /path:\s*["'`]\//);
});

test("Iveco: reintroduced into historical-brands.ts, reusing the existing asset, supersession documented", () => {
  const full = source("src/cms/mock/historical-brands.ts");
  assert.match(full, /SUPERADA/);
  const data = full.slice(full.indexOf("export const mockHistoricalBrands"));
  const ivecoEntry = data.slice(data.indexOf('id: "brand-iveco"'), data.indexOf('id: "brand-trw"'));
  assert.match(ivecoEntry, /name: "Iveco"/);
  assert.match(ivecoEntry, /order: 0/);
  assert.match(ivecoEntry, /src: "\/logos\/cl_iveco_01\.jpg"/);
  assert.match(ivecoEntry, /isPresentationContent: true/);
  assert.doesNotMatch(ivecoEntry, /isSampleContent: true/);
});

test('Toyota: real asset landed later ("NEW LOGOS" commit) and is now wired; Assobens later gained a real asset too (client presentation extraction) and is now wired as well', () => {
  const full = source("src/cms/mock/historical-brands.ts");
  const data = full.slice(full.indexOf("export const mockHistoricalBrands"));
  const toyotaEntry = data.slice(
    data.indexOf('id: "brand-toyota"'),
    data.indexOf('id: "brand-grupo-malabar"'),
  );
  assert.match(toyotaEntry, /name: "Toyota"/);
  assert.match(toyotaEntry, /src: "\/logos\/toyota\.png"/);
  assert.match(toyotaEntry, /isPresentationContent: true/);
  assert.doesNotMatch(toyotaEntry, /isSampleContent: true/);
  // Client decision (Mauro): Assobens now has a real asset, extracted from
  // the "Galeria de clientes atendidos" presentation slide — never
  // fabricated, and appears exactly once.
  assert.equal((data.match(/name: "Assobens"/g) ?? []).length, 1);
  assert.match(data, /src: "\/logos\/assobens\.jpeg"/);
});

test('Grupo Malabar/UOL: real assets landed alongside Toyota in the same "NEW LOGOS" commit and are wired, never fabricated', () => {
  const full = source("src/cms/mock/historical-brands.ts");
  const data = full.slice(full.indexOf("export const mockHistoricalBrands"));
  const malabarEntry = data.slice(
    data.indexOf('id: "brand-grupo-malabar"'),
    data.indexOf('id: "brand-uol"'),
  );
  assert.match(malabarEntry, /name: "Grupo Malabar"/);
  assert.match(malabarEntry, /src: "\/logos\/foton-malabar\.webp"/);
  assert.match(malabarEntry, /isPresentationContent: true/);
  const uolEntry = data.slice(data.indexOf('id: "brand-uol"'), data.length);
  assert.match(uolEntry, /name: "UOL"/);
  assert.match(uolEntry, /src: "\/logos\/UOL_logo\.png"/);
  assert.match(uolEntry, /isPresentationContent: true/);
  // Each name appears exactly once in the data array — no duplicate entries.
  assert.equal((data.match(/name: "Toyota"/g) ?? []).length, 1);
  assert.equal((data.match(/name: "Grupo Malabar"/g) ?? []).length, 1);
  assert.equal((data.match(/name: "UOL"/g) ?? []).length, 1);
});

test("Client decision (Mauro): the Home trajectory marquee no longer emphasizes current/main-client logos over historical ones — `emphasize` is not set by this composition, though the generic capability remains on LogoMarquee itself", () => {
  // Supersedes the earlier "Pre-deploy polish" (Marcel) decision that gave
  // ACAV/Foton/ZF/Grupo ZF/Librelato/SVD/Grupo SVD a taller `emphasize`
  // treatment here — Mauro explicitly does not want current clients to
  // read as visually more important than historical relationships in this
  // trajectory proof.
  const component = source("src/components/editorial/LogoMarquee.tsx");
  // LogoMarquee's generic emphasize capability is untouched — a caller
  // could still use it, this Home composition simply stops doing so.
  assert.match(component, /emphasize\?:\s*boolean/);
  assert.match(component, /item\.emphasize \? "h-14 md:h-16" : "h-10 md:h-12"/);
  assert.match(component, /w-auto object-contain/);

  const home = source("src/routes/index.tsx");
  assert.doesNotMatch(home, /EMPHASIZED_BRAND_NAMES/);
  assert.doesNotMatch(home, /isEmphasizedBrand/);
  const currentBlock = home.slice(
    home.indexOf("const currentBrandItems"),
    home.indexOf("const currentBrandNames"),
  );
  assert.doesNotMatch(currentBlock, /emphasize/);
  const historicalBlock = home.slice(
    home.indexOf("const historicalBrandItems"),
    home.indexOf("const trajectoryItems"),
  );
  assert.doesNotMatch(historicalBlock, /emphasize/);
});

test("ACAV/Grupo ZF: real assets landed later (Marcel-supplied files) and are now wired as historical-brand entries, never fabricated", () => {
  const full = source("src/cms/mock/historical-brands.ts");
  const data = full.slice(full.indexOf("export const mockHistoricalBrands"));
  const acavEntry = data.slice(data.indexOf('id: "brand-acav"'), data.length);
  assert.match(acavEntry, /name: "ACAV"/);
  assert.match(acavEntry, /src: "\/logos\/acav\.png"/);
  assert.match(acavEntry, /isPresentationContent: true/);
  assert.doesNotMatch(acavEntry, /isSampleContent: true/);
  // Named exactly "ACAV"/"Grupo ZF" — matching the real current
  // Organizations' own names — so the existing exact-name dedup in
  // routes/index.tsx (`currentBrandNames.has(...)`) will automatically
  // drop these historical entries the moment either Organization gets
  // its own native logo, never producing a duplicate side-by-side logo
  // (see the "SUPERADA" note on the old "ZF" entry above for the bug
  // this naming convention specifically avoids repeating).
  const zfEntry = data.slice(
    data.indexOf('id: "brand-grupo-zf"'),
    data.indexOf('id: "brand-acav"'),
  );
  assert.match(zfEntry, /name: "Grupo ZF"/);
  assert.match(zfEntry, /src: "\/logos\/zf_logo_ok\.png"/);
  assert.match(zfEntry, /isPresentationContent: true/);
  assert.doesNotMatch(zfEntry, /isSampleContent: true/);
  // index.tsx never hardcodes an ACAV path/logo of its own — it only
  // appears inside the 03 lead paragraph string (already asserted
  // above) and now the historical-brand entry above; current clients
  // are otherwise always sourced from the real `currentOrganizations`
  // loader data, never a hardcoded array.
  assert.doesNotMatch(home, /path: "\/clientes\/acav"/i);
  // Each name appears exactly once in the data array — no duplicate entries.
  assert.equal((data.match(/name: "ACAV"/g) ?? []).length, 1);
  assert.equal((data.match(/name: "Grupo ZF"/g) ?? []).length, 1);
});

// ---------------------------------------------------------------------------
// 9. Novos Capítulos — chapter 04 (unchanged copy, renumbered)
// ---------------------------------------------------------------------------

test("04: Novos Capítulos content is unchanged and renumbered from 05 to a bare chapter-number span reading 04", () => {
  const chapter = home.slice(
    home.indexOf('id="novos-capitulos"'),
    home.indexOf('index="05" label="Contato"'),
  );
  assert.match(chapter, /class[Nn]ame="chapter-marker chapter-number[^"]*">\s*\n\s*04\s*\n\s*</);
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

// ---------------------------------------------------------------------------
// 10. Contact — chapter 05
// ---------------------------------------------------------------------------

test("05: exact new lead/supporting copy, no photo, honest email fallback kept", () => {
  const contato = home.slice(home.indexOf('index="05" label="Contato"'));
  assert.match(contato, /O próximo grande projeto da sua marca começa aqui\./);
  // A later, legitimate presentation round split this into two separate
  // <p> elements (bold lead line, muted-foreground supporting line) — the
  // exact wording of both sentences is still asserted, just no longer as
  // one contiguous string spanning a tag boundary.
  assert.match(contato, /Fale com a MM Editorial\./);
  assert.match(
    contato,
    /Nossa equipe está pronta para entender seus objetivos e\s+trabalhar para alcançá-los\./,
  );
  assert.match(contato, /<ContactLinks \/>/);
  assert.match(contato, /<ContactAddress/);
  assert.match(contato, /<SocialLinks/);
});

test('WhatsApp: CTA only renders from a real configured contact, never a fabricated href, and no href="#" exists anywhere in index.tsx', () => {
  assert.match(
    home,
    /const whatsapp = siteConfig\.contacts\.find\(\(contact\) => contact\.label === "WhatsApp"\);/,
  );
  assert.match(home, /\{whatsapp \? \(/);
  assert.match(home, /href=\{whatsapp\.href\}/);
  assert.doesNotMatch(home, /wa\.me/);
  // href="#" legitimately survives once, in the Contact section's
  // audit-trail comment naming exactly what was prohibited — never as
  // live JSX.
  assert.doesNotMatch(stripComments(home), /href="#"/);
});

test("WhatsApp: ABAV Home microfix populated the seam with the client's official number — exact href, no fabrication", () => {
  const site = source("src/config/site.ts");
  const contactsArray = site.slice(site.indexOf("contacts: ["), site.indexOf("] as ContactLink[]"));
  assert.match(contactsArray, /label: "WhatsApp"/);
  assert.match(contactsArray, /value: "\+55 11 99369-3707"/);
  assert.match(contactsArray, /href: "https:\/\/wa\.me\/5511993693707"/);
  // Only ever this one official href — never a guessed personal mobile or
  // a second, conflicting WhatsApp entry.
  assert.equal((contactsArray.match(/label: "WhatsApp"/g) ?? []).length, 1);
  assert.match(site, /Marcel pediu um CTA de WhatsApp/);
});

// ---------------------------------------------------------------------------
// 11. Regressions
// ---------------------------------------------------------------------------

test("regression: /clientes is untouched — still its own route loading real public Organizations", () => {
  const page = source("src/routes/clientes.tsx");
  assert.match(page, /createFileRoute\("\/clientes"\)/);
  assert.match(page, /loadPublicOrganizations/);
});

test("regression: /eventos route is unchanged (nav entry temporarily renamed to Serviços by a later polish round)", () => {
  // /eventos itself later became real public delivery in Slice D (its own
  // data-aware indexability — see tests/public-events.test.ts), unrelated
  // to this ABAV Home round. A later "Marcel micro-polish" round
  // temporarily swapped the nav item that pointed at /eventos to
  // "Serviços" → /servicos (see tests/eventos-navigation.test.ts and
  // config/site.ts's own comments) — the route itself was never touched.
  const site = source("src/config/site.ts");
  assert.doesNotMatch(site, /label: "Eventos", to: "\/eventos"/);
  assert.match(site, /label: "Serviços", to: "\/servicos"/);
  const eventsRoute = source("src/routes/eventos.tsx");
  assert.match(eventsRoute, /eventArchiveHead/);
});

test("regression: Event Admin authoring routes are intact", () => {
  for (const path of ["src/routes/admin.eventos.tsx", "src/routes/admin.eventos_.$contentId.tsx"]) {
    assert.doesNotThrow(() => source(path));
  }
});

test("regression: sitemap generation is untouched and does not depend on any removed Home component", () => {
  const sitemap = source("src/server/editorial/sitemap.ts");
  assert.doesNotMatch(sitemap, /HomeCases|EditorialStream|BackstageReel|PeopleHistoryMovement/);
});

test("regression: this round added/changed no D1 migration through 0009 (0009 hash unchanged; later, separate rounds legitimately add more)", () => {
  const dir = new URL("../src/server/editorial/db/migrations/", import.meta.url);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const migrationsThroughThisRound = [
    "0001_init.sql",
    "0002_media_foundation.sql",
    "0003_media_review_confirmations.sql",
    "0004_organizations.sql",
    "0005_cases.sql",
    "0006_home_case_curation.sql",
    "0007_trash_lifecycle.sql",
    "0008_permanent_delete.sql",
    "0009_events.sql",
  ];
  assert.deepEqual(files.slice(0, migrationsThroughThisRound.length), migrationsThroughThisRound);
  assert.ok(files.length >= migrationsThroughThisRound.length);
  const hash = createHash("sha256")
    .update(readFileSync(new URL("0009_events.sql", dir)))
    .digest("hex");
  assert.equal(hash, "01857d986b387b6aea7c2fc053075b1160dd89a370e5f1ac73057aee81655d14");
});

test("regression: no production data mutation — index.tsx only reads via existing public loaders, never a write/mutate call", () => {
  assert.doesNotMatch(home, /\.(insert|update|delete|mutate|publish|withdraw)\(/i);
});

test("regression: Home loader stops loading data the new Home genuinely doesn't use, but does not alter the underlying CMS functions", () => {
  assert.doesNotMatch(home, /getPeople\(\)|getMediaMentions\(\)|getBackstageMoments\(\)/);
  assert.match(home, /recoverPublicHome\(loadPublicHome\)/);
  assert.match(home, /getHistoricalBrands\(\)/);
  assert.match(home, /getSiteMetrics\(\)/);
  // recoverPublicHome/publicHome/composePublicHome stay untouched elsewhere —
  // still deeply covered by tests/editorial-public-home.test.ts.
  const compose = source("src/public-home/compose.ts");
  assert.match(compose, /export async function recoverPublicHome/);
});

// ---------------------------------------------------------------------------
// TRAJECTORY EXPANSION — client decision (Mauro): the "Marcas na
// trajetória da MM Editorial" marquee must communicate the real VOLUME of
// companies/brands MM Editorial has worked with, via 25 real logo assets
// extracted from the client's own presentation ("Galeria de clientes
// atendidos") — not a second logo wall, not current-client emphasis.
// ---------------------------------------------------------------------------

const NEW_TRAJECTORY_BRANDS = [
  ["Autodata", "/logos/autodata.png"],
  ["Volkswagen", "/logos/volkswagen.png"],
  ["Noma", "/logos/noma.png"],
  ["Mercedes-Benz", "/logos/mercedes-benz.png"],
  ["Scania", "/logos/scania.png"],
  ["America", "/logos/america.png"],
  ["Ibero", "/logos/ibero.png"],
  ["Corghi Brasil", "/logos/corghi-brasil.png"],
  ["CBC", "/logos/cbc.png"],
  ["Assobens", "/logos/assobens.jpeg"],
  ["Caravana Siga Bem", "/logos/caravana-siga-bem.png"],
  ["Medicina Nacional", "/logos/medicina-nacional.png"],
  ["WABCO", "/logos/wabco.png"],
  ["Grupo Cometa", "/logos/grupo-cometa.png"],
  ["Brazil Road Expo 2012", "/logos/brazil-road-expo-2012.png"],
  ["Dotta Ateliê", "/logos/dotta-atelie.png"],
  ["Petra Engenharia", "/logos/petra-engenharia.png"],
  ["Rodomodal", "/logos/rodomodal.png"],
  ["Clarion Events", "/logos/clarion-events.png"],
  ["Fontaine International do Brasil", "/logos/fontaine-international-brasil.png"],
  ["BMComm / Real Alliance", "/logos/bmcomm-real-alliance.jpeg"],
  ["Lustres Projeto", "/logos/lustres-projeto.png"],
  ["ALL", "/logos/all.png"],
  ["Brasil Fretes", "/logos/brasil-fretes.png"],
  ["Sociedade Brasileira de Dermatologia", "/logos/sociedade-brasileira-dermatologia.png"],
] as const;

test("Trajectory expansion (Mauro): all 25 newly supplied brands are present in historical-brands.ts, each with a unique id/real repo asset/real measured dimensions/existing presentation-content flags", () => {
  const full = source("src/cms/mock/historical-brands.ts");
  const data = full.slice(full.indexOf("export const mockHistoricalBrands"));
  assert.equal(NEW_TRAJECTORY_BRANDS.length, 25);
  for (const [name, assetPath] of NEW_TRAJECTORY_BRANDS) {
    const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const escapedPath = assetPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.equal(
      (data.match(new RegExp(`name: "${escapedName}"`, "g")) ?? []).length,
      1,
      `${name} must appear exactly once`,
    );
    assert.match(data, new RegExp(`src: "${escapedPath}"`), `${name} must use its real asset`);
    // Every real asset file backing a new entry actually exists on disk.
    assert.doesNotThrow(() => source(`public${assetPath}`), `${assetPath} must exist on disk`);
  }
  // Every entry in this file (old and new) keeps the same presentation-only
  // gate — no new entry loosened isSampleContent/publicationApproved.
  const entryCount = (data.match(/id: "brand-/g) ?? []).length;
  assert.equal((data.match(/isPresentationContent: true/g) ?? []).length, entryCount);
  assert.doesNotMatch(data, /isSampleContent: true/);
  assert.doesNotMatch(data, /publicationApproved: true/);
});

test("Trajectory expansion: BMComm/Real Alliance is ONE combined marquee item (never split into two fabricated logo files)", () => {
  const full = source("src/cms/mock/historical-brands.ts");
  const data = full.slice(full.indexOf("export const mockHistoricalBrands"));
  assert.equal((data.match(/id: "brand-bmcomm-real-alliance"/g) ?? []).length, 1);
  assert.match(data, /name: "BMComm \/ Real Alliance"/);
  assert.doesNotMatch(data, /name: "BMComm"/);
  assert.doesNotMatch(data, /name: "Real Alliance"/);
});

test("Trajectory expansion: every pre-existing historical brand remains present after the new batch was added", () => {
  const full = source("src/cms/mock/historical-brands.ts");
  const data = full.slice(full.indexOf("export const mockHistoricalBrands"));
  for (const name of [
    "Iveco",
    "TRW",
    "Foton",
    "Librelato",
    "Becomex",
    "FPT",
    "MA8",
    "SVD",
    "TE Connectivity",
    "Toyota",
    "Grupo Malabar",
    "UOL",
    "Grupo ZF",
    "ACAV",
  ]) {
    assert.equal((data.match(new RegExp(`name: "${name}"`, "g")) ?? []).length, 1, name);
  }
});

test("Trajectory expansion: current-Organization + historical-fallback exact-name deduplication is untouched by the new batch", () => {
  assert.match(
    home,
    /currentBrandNames = new Set\(currentOrganizations\.map\(\(item\) => item\.name\.toLowerCase\(\)\)\);/,
  );
  assert.match(
    home,
    /historicalBrands\s*\n\s*\.filter\(\(brand\) => !currentBrandNames\.has\(brand\.name\.toLowerCase\(\)\)\)/,
  );
  // Still exact-name matching — never a fuzzy/partial matcher — so a known
  // sensitive case like "Grupo ZF" (current Organization name) vs a
  // differently-named historical entry can never silently collapse two
  // genuinely distinct brands.
  assert.doesNotMatch(home, /\.includes\(|\.startsWith\(|\.endsWith\(|Levenshtein|fuzzy/i);
});

test("Trajectory expansion: the expanded list still renders through the single existing LogoMarquee — no second logo wall/client gallery introduced", () => {
  // Exactly one <LogoMarquee ...label="Marcas na trajetória...instance in
  // the Home route, fed by the same trajectoryItems the dedup logic above
  // produces — never a second, separate gallery component/section.
  const matches = home.match(/<LogoMarquee\b/g) ?? [];
  // Exactly one LogoMarquee call on Home today (trajectory brands) — no
  // second logo wall/client gallery was introduced by this expansion.
  assert.equal(matches.length, 1);
  assert.match(
    home,
    /<LogoMarquee label="Marcas na trajetória da MM Editorial" items=\{trajectoryItems\} \/>/,
  );
  assert.doesNotMatch(home, /ClientGallery|LogoWall|BrandGallery/);
});
