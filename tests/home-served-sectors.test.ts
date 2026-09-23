import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { servedSectors } from "../src/config/served-sectors.ts";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// Same comment-stripping convention as tests/home-abav-closure.test.ts:
// audit-trail prose may legitimately name things; assertions about live
// code check code only.
function stripComments(src: string) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

// ---------------------------------------------------------------------------
// HOME — "SETORES ATENDIDOS"
//
// Source-string assertions (established technique for Home — no
// component-rendering harness exists; components import through the `@/`
// alias, which plain Node cannot resolve) plus a direct import of the pure,
// dependency-free data module.
// ---------------------------------------------------------------------------

const home = source("src/routes/index.tsx");
const component = source("src/components/editorial/SectorIndex.tsx");
const data = source("src/config/served-sectors.ts");

/** The client-provided list, exactly as supplied (unordered set). */
const CLIENT_SECTORS = [
  "Automotivo",
  "Agrícola",
  "Logístico",
  "Transporte",
  "Ferroviário",
  "Lifestyle",
  "Turismo",
  "Financeiro",
  "Tecnologia",
  "Sustentabilidade",
  "Gastronomia",
  "Saúde",
  "Serviços",
];

test("sectors: exactly the 13 client-provided labels, verbatim — none added, none missing", () => {
  assert.equal(servedSectors.length, 13);
  assert.deepEqual([...servedSectors].sort(), [...CLIENT_SECTORS].sort());
});

test("sectors: no duplicates (exact or case-insensitive)", () => {
  assert.equal(new Set(servedSectors).size, servedSectors.length);
  assert.equal(
    new Set(servedSectors.map((sector) => sector.toLocaleLowerCase("pt-BR"))).size,
    servedSectors.length,
  );
});

test("sectors: deliberate editorial order from the historical core outward — not alphabetical", () => {
  assert.deepEqual(servedSectors, [
    "Automotivo",
    "Transporte",
    "Logístico",
    "Ferroviário",
    "Agrícola",
    "Tecnologia",
    "Financeiro",
    "Sustentabilidade",
    "Turismo",
    "Gastronomia",
    "Saúde",
    "Lifestyle",
    "Serviços",
  ]);
  assert.notDeepEqual(
    servedSectors,
    [...servedSectors].sort((a, b) => a.localeCompare(b)),
  );
  assert.ok(Object.isFrozen(servedSectors));
});

test("sectors: static institutional data — no CMS, Organization or current-client dependency", () => {
  // The data module imports nothing at all.
  assert.doesNotMatch(stripComments(data), /\bimport\b/);
  // The component only composes existing editorial primitives.
  const imports = [...stripComments(component).matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(imports.sort(), ["./EditorialThread", "./Reveal"]);
  // Home passes the static list, never loader/CMS data; the loader itself
  // gained no sector source.
  assert.match(home, /sectors=\{servedSectors\}/);
  assert.match(home, /import \{ servedSectors \} from "@\/config\/served-sectors";/);
  const loader = home.slice(home.indexOf("loader: async"), home.indexOf("head: () =>"));
  assert.doesNotMatch(loader, /sector/i);
});

test("Home: SectorIndex renders with the exact label, heading and supporting copy", () => {
  const call = home.slice(
    home.indexOf("<SectorIndex"),
    home.indexOf("/>", home.indexOf("<SectorIndex")) + 2,
  );
  assert.match(call, /id="setores"/);
  assert.match(call, /label="Setores atendidos"/);
  assert.match(call, /heading="Experiência que atravessa mercados"/);
  assert.match(
    call,
    /support="Da indústria automotiva e do transporte, onde a MM Editorial construiu sua história, a mercados como tecnologia, saúde, turismo e gastronomia\."/,
  );
  // Breadth without inflation: never framed as "novos mercados", no
  // invented counts/years in the section's copy.
  assert.doesNotMatch(call, /novos mercados/i);
  assert.doesNotMatch(call, /\d/);
  assert.equal(home.match(/<SectorIndex\b/g)?.length, 1);
});

test("Home: placed right after the trajectory marquee and before 03 Cases, unnumbered — no renumbering", () => {
  const order = [
    "<HeroCover",
    'index="01" label="30 anos de história"',
    "<CapabilityStrip",
    'index="02" label="Quem Somos"',
    '<LogoMarquee label="Marcas na trajetória da MM Editorial"',
    "<SectorIndex",
    '<HomeCases items={cases} index="03" label="Cases selecionados" />',
    'id="novos-capitulos"',
    'index="05" label="Contato"',
  ];
  let cursor = -1;
  for (const needle of order) {
    const at = home.indexOf(needle);
    assert.ok(at > cursor, `${needle} out of order or missing`);
    cursor = at;
  }
  const call = home.slice(
    home.indexOf("<SectorIndex"),
    home.indexOf("/>", home.indexOf("<SectorIndex")),
  );
  assert.doesNotMatch(call, /index=/);
  // The component never draws a chapter number of its own.
  assert.match(stripComments(component), /<ThreadRule label=\{label\} \/>/);
});

test("Home: present in every build mode — never gated by presentation/dev/staging flags", () => {
  const code = stripComments(home);
  const between = code.slice(code.indexOf("<LogoMarquee"), code.indexOf("<HomeCases"));
  assert.match(between, /<SectorIndex/);
  assert.doesNotMatch(between, /showPresentationPreview|import\.meta\.env|\?\s*\(|&&/);
  assert.doesNotMatch(component, /import\.meta\.env/);
  assert.doesNotMatch(data, /import\.meta\.env/);
});

test("SectorIndex: semantic, accessible typographic index — no icons, cards or hover-only meaning", () => {
  const code = stripComments(component);
  assert.match(code, /<section[\s\S]*aria-labelledby=\{headingId\}/);
  assert.match(code, /<h2 id=\{headingId\}/);
  assert.match(code, /<ol\s+role="list"/);
  // Decorative index numbers are hidden from assistive tech.
  assert.match(code, /<span\s+aria-hidden[\s\S]*padStart\(2, "0"\)/);
  // No icon sets/SVG glyphs, no links, no hover-dependent content.
  assert.doesNotMatch(code, /lucide-react|<svg|<Link|<a\s|hover:/);
  // Motion only through the existing Reveal (reduced-motion aware).
  assert.match(code, /<Reveal/);
});

test("existing Home chapters still render (01, 02, 03 Cases, 04 Novos capítulos, 05 Contato)", () => {
  assert.match(home, /<ThreadRule index="01" label="30 anos de história" \/>/);
  assert.match(home, /<ThreadRule index="02" label="Quem Somos" \/>/);
  assert.match(home, /<HomeCases items=\{cases\} index="03" label="Cases selecionados" \/>/);
  assert.match(home, /id="novos-capitulos"/);
  assert.match(home, /<ThreadRule index="05" label="Contato" \/>/);
  assert.match(
    home,
    /<LogoMarquee label="Marcas na trajetória da MM Editorial" items=\{trajectoryItems\} \/>/,
  );
});
