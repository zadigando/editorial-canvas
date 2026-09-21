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
    ["<HomeCurrentOrganizations", "03 O Que Estamos Fazendo Agora"],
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

test("removals: HomeCases is not rendered on Home (component/CMS/route untouched elsewhere)", () => {
  assert.doesNotMatch(home, /<HomeCases/);
  assert.doesNotMatch(home, /Cases selecionados/);
  assert.doesNotMatch(home, /getHistoricalBrands\(\),\s*\n\s*getCases/);
  // The component itself remains fully exported and usable.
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

test("03: HomeCurrentOrganizations is chapter 03, positioned after Quem Somos/trajectory and immediately before Novos capítulos, with the exact client paragraph and real currentOrganizations data", () => {
  const call = home.slice(
    home.indexOf("<HomeCurrentOrganizations"),
    home.indexOf("/>", home.indexOf("<HomeCurrentOrganizations")) + 2,
  );
  assert.match(call, /items=\{currentOrganizations\}/);
  assert.match(call, /index="03"/);
  assert.match(call, /label="O Que Estamos Fazendo Agora"/);
  assert.match(
    call,
    /lead="Hoje, a MM Editorial cuida da comunicação de empresas que são referência em seus mercados\. Entre elas: a Foton, maior fabricante de veículos comerciais do mundo\. A ZF, uma das principais empresas globais de tecnologia para mobilidade\. A ACAV, a Associação das Concessionárias Volkswagen Caminhões e Ônibus\."/,
  );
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

test("03: HomeCurrentOrganizations sits between LogoMarquee and Novos capítulos, immediately before the latter", () => {
  const afterLogos = home.slice(home.indexOf("<LogoMarquee"));
  const chapterAt = afterLogos.indexOf("<HomeCurrentOrganizations");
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

test("02: /quem-somos route is unchanged (still the CTA destination, still has its own contact CTA back to Home)", () => {
  const page = source("src/routes/quem-somos.tsx");
  assert.match(page, /createFileRoute\("\/quem-somos"\)/);
  assert.match(page, /contactCta/);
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

test('Toyota: real asset landed later ("NEW LOGOS" commit) and is now wired; Assobens remains unaddressed — never fabricated', () => {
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
  // Assobens still has no real asset anywhere in the repository — still
  // never fabricated.
  assert.doesNotMatch(data, /name: "Assobens"/);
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

test("Pre-deploy polish (Marcel): current/main-client logos (ACAV, Foton, ZF/Grupo ZF, Librelato, SVD/Grupo SVD) render larger via a name-matched `emphasize` flag, never hardcoded inside LogoMarquee itself", () => {
  const component = source("src/components/editorial/LogoMarquee.tsx");
  // LogoMarquee stays generic: only a boolean prop, no brand names/
  // filenames baked into the component.
  assert.match(component, /emphasize\?:\s*boolean/);
  assert.doesNotMatch(component, /"ACAV"|"Foton"|"Librelato"|"SVD"/);
  assert.match(component, /item\.emphasize \? "h-14 md:h-16" : "h-10 md:h-12"/);
  // Height-only sizing (w-auto + object-contain untouched) — aspect ratio
  // is always preserved, no logo is ever stretched to hit a fixed width.
  assert.match(component, /w-auto object-contain/);

  const home = source("src/routes/index.tsx");
  // The name list — the actual "which brands" decision — lives at the one
  // call site that already does name-based matching (the dedup logic),
  // never inside LogoMarquee.
  const emphasisBlock = home.slice(
    home.indexOf("EMPHASIZED_BRAND_NAMES"),
    home.indexOf("function isEmphasizedBrand"),
  );
  for (const name of ["ACAV", "Foton", "ZF", "Grupo ZF", "Librelato", "SVD", "Grupo SVD"]) {
    assert.match(emphasisBlock, new RegExp(`"${name}"`));
  }
  // Applied to both data paths that can feed the marquee: a persisted
  // current Organization (has a real logo) and, absent that, the
  // historical-brand mock entry — so it works whichever one actually
  // renders a given brand in production.
  const currentBlock = home.slice(
    home.indexOf("const currentBrandItems"),
    home.indexOf("const currentBrandNames"),
  );
  assert.match(currentBlock, /isEmphasizedBrand\(item\.name\)/);
  const historicalBlock = home.slice(
    home.indexOf("const historicalBrandItems"),
    home.indexOf("const trajectoryItems"),
  );
  assert.match(historicalBlock, /isEmphasizedBrand\(brand\.name\)/);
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
  assert.match(
    contato,
    /Fale com a MM Editorial\. Nossa equipe está pronta para entender seus objetivos e\s+trabalhar para alcançá-los\./,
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

test("regression: no D1 migration was added or changed by this round (9 migrations, 0009 hash unchanged)", () => {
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
