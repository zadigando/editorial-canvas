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
  // The component only composes existing editorial primitives plus the
  // already-installed icon library (no new dependency — see the icon test
  // below) — never a CMS/data source.
  const imports = [...stripComments(component).matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(imports.sort(), ["./EditorialThread", "./Reveal", "lucide-react"]);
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

test("SectorIndex: semantic, accessible index — icon + typography, no hover-only meaning", () => {
  const code = stripComments(component);
  assert.match(code, /<section[\s\S]*aria-labelledby=\{headingId\}/);
  assert.match(code, /<h2 id=\{headingId\}/);
  assert.match(code, /<ol\s+role="list"/);
  // Icons come from the already-installed lucide-react library, never a
  // hand-rolled/inline SVG set or a new dependency.
  assert.match(code, /from "lucide-react"/);
  // No links, no hover-dependent content — same discipline as before.
  assert.doesNotMatch(code, /<Link|<a\s|hover:/);
  // No heavy-card visual language: no rounded corners, shadows or filled
  // backgrounds on the items (the project's own --radius is 0 everywhere,
  // but this guards against a card-style class creeping in here too).
  assert.doesNotMatch(code, /rounded|shadow|bg-brand\b|bg-muted/);
  // Motion only through the existing Reveal (reduced-motion aware),
  // wrapping every list item individually for the staggered appearance.
  assert.match(code, /<Reveal[\s\S]*as="li"[\s\S]*delay=\{index \* SECTOR_REVEAL_STEP_MS\}/);
});

test("SectorIndex: every sector has exactly one mapped icon, decorative and non-duplicative", () => {
  const code = stripComments(component);
  const mapBlock = code.slice(
    code.indexOf("= {", code.indexOf("SECTOR_ICONS")) + 3,
    code.indexOf("};", code.indexOf("SECTOR_ICONS")),
  );
  for (const sector of servedSectors) {
    assert.match(
      mapBlock,
      new RegExp(`\\b${sector}:\\s*\\w+`),
      `${sector} must have a mapped icon`,
    );
  }
  // The map has exactly 13 entries — one per sector, nothing extra/unmapped.
  assert.equal((mapBlock.match(/:\s*\w+,?/g) ?? []).length, 13);
  // The rendered icon is decorative — aria-hidden, no accessible name of
  // its own (never duplicating the sector label for screen readers).
  assert.match(code, /<Icon\s+aria-hidden/);
  // All icons share the same stroke weight/sizing — one visual language.
  assert.match(code, /strokeWidth=\{1\.5\}/);
  assert.equal((code.match(/h-5 w-5 shrink-0/g) ?? []).length, 1);
});

test("SectorIndex: responsive grid — 2 columns on mobile, 3 on tablet/laptop, 4 on large desktop", () => {
  const code = stripComments(component);
  const list = code.slice(code.indexOf("<ol"), code.indexOf(">", code.indexOf("<ol")) + 1);
  assert.match(list, /\bgrid-cols-2\b/);
  assert.match(list, /\bmd:grid-cols-3\b/);
  assert.match(list, /\b2xl:grid-cols-4\b/);
  // Never a single-column-only layout — the client explicitly asked for at
  // least 2 columns "when safely possible" on mobile.
  assert.doesNotMatch(list, /\bgrid-cols-1\b/);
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
