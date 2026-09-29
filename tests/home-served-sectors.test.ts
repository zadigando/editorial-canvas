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
  // The component only composes existing editorial primitives and the
  // shared in-view hook — never a CMS/data source, never an animation or
  // icon library.
  const imports = [...stripComments(component).matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(imports.sort(), [
    "./EditorialThread",
    "./Reveal",
    "@/hooks/use-in-view",
    "@/lib/utils",
    "react",
  ]);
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

// --- Constellation metadata, parsed from the component source (no
// rendering harness exists; see the note at the top of this file). ---

const code = stripComments(component);
const styles = source("src/styles.css");
const constellationsBlock = code.slice(
  code.indexOf("const CONSTELLATIONS"),
  code.indexOf("const TABLET_ALIGN"),
);

type ParsedWord = {
  name: string;
  tier: string;
  accent: boolean;
  mobile: { x: number; y: number };
  desktop: { x: number; y: number };
  from: string;
  delay: number;
  drift: { x: number; y: number; duration: number };
};

const WORD_RE =
  /name: "([^"]+)",\s*tier: "(\w+)",\s*(accent: true,\s*)?at: \{ mobile: \{ x: ([\d.]+), y: ([\d.]+) \}, desktop: \{ x: ([\d.]+), y: ([\d.]+) \} \},\s*from: "(\w+)",\s*delay: (\d+),\s*drift: \{ x: (-?[\d.]+), y: (-?[\d.]+), duration: (\d+) \}/g;

/** Groups split on each constellation's `orbit:` entry. */
const parsedGroups: ParsedWord[][] = constellationsBlock
  .split(/orbit: \{/)
  .slice(1)
  .map((chunk) =>
    [...chunk.matchAll(WORD_RE)].map((m) => ({
      name: m[1]!,
      tier: m[2]!,
      accent: Boolean(m[3]),
      mobile: { x: Number(m[4]), y: Number(m[5]) },
      desktop: { x: Number(m[6]), y: Number(m[7]) },
      from: m[8]!,
      delay: Number(m[9]),
      drift: { x: Number(m[10]), y: Number(m[11]), duration: Number(m[12]) },
    })),
  );
const parsedWords = parsedGroups.flat();

function cssBlock(css: string, selector: string) {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `missing CSS block: ${selector}`);
  return css.slice(at, css.indexOf("}", at) + 1);
}

test("SectorIndex: 3 constellations with the agreed grouping — all 13 sectors exactly once", () => {
  assert.deepEqual(
    parsedGroups.map((group) => group.map((word) => word.name)),
    [
      ["Automotivo", "Transporte", "Logístico", "Ferroviário"],
      ["Agrícola", "Tecnologia", "Financeiro", "Sustentabilidade"],
      ["Turismo", "Gastronomia", "Saúde", "Lifestyle", "Serviços"],
    ],
  );
  // Every metadata entry was parsed (no entry silently skipped by the regex).
  assert.equal((constellationsBlock.match(/\bname: "/g) ?? []).length, 13);
  assert.deepEqual([...parsedWords.map((w) => w.name)].sort(), [...servedSectors].sort());
  // DOM order inside each constellation follows served-sectors.ts.
  assert.deepEqual(
    parsedWords.map((w) => w.name),
    [...servedSectors],
  );
  // Rendering is driven by the received list; an unplaced sector is never
  // dropped (it falls back to a plain list).
  assert.match(code, /sectors\.includes\(w\.name\)/);
  assert.match(code, /const unplaced = sectors\.filter/);
});

test("SectorIndex: deterministic layout metadata — explicit positions per preset, never random", () => {
  assert.doesNotMatch(code, /Math\.random|crypto\.|Date\.now|performance\.now|useState/);
  assert.match(code, /const FIELD_HEIGHT: Record<Preset, number> = \{ mobile: 84, desktop: 72 \}/);
  for (const word of parsedWords) {
    for (const [preset, height] of [
      ["mobile", 84],
      ["desktop", 72],
    ] as const) {
      const point = word[preset];
      assert.ok(point.x > 0 && point.x < 100, `${word.name} ${preset} x`);
      assert.ok(point.y > 0 && point.y < height, `${word.name} ${preset} y`);
    }
    // Mobile is its own composition, not the desktop one squeezed.
  }
  assert.ok(parsedWords.some((w) => w.mobile.x !== w.desktop.x || w.mobile.y !== w.desktop.y));
  // Positions reach CSS as custom properties; breakpoint swap happens in CSS.
  assert.match(code, /"--x": mobile\.x/);
  assert.match(code, /"--x-lg": desktop\.x/);
  const slot = styles.slice(styles.indexOf(".sector-slot {"));
  assert.match(slot, /left: var\(--x\);\s*top: var\(--y\);/);
  assert.match(slot, /left: var\(--x-lg\);\s*top: var\(--y-lg\);/);
});

test("SectorIndex: estimated word boxes never collide or leave their field (both presets)", () => {
  // Conservative estimate: DM Serif Display ≈ 0.55em per glyph, line box
  // 1.1em, 1.5 field units of breathing room. Real-browser measurement
  // (320–1920px) showed ≥15px gaps; this guards future position edits.
  const cqi: Record<string, number> = {};
  for (const m of code.matchAll(/(anchor|medium|supporting): \{ cqi: ([\d.]+),/g)) {
    cqi[m[1]!] = Number(m[2]);
  }
  assert.deepEqual(Object.keys(cqi).sort(), ["anchor", "medium", "supporting"]);
  const box = (word: ParsedWord, preset: "mobile" | "desktop") => {
    const size = cqi[word.tier]!;
    const w = word.name.length * 0.55 * size;
    const h = 1.1 * size;
    const { x, y } = word[preset];
    return { l: x - w / 2, r: x + w / 2, t: y - h / 2, b: y + h / 2 };
  };
  for (const [preset, height] of [
    ["mobile", 84],
    ["desktop", 72],
  ] as const) {
    for (const group of parsedGroups) {
      for (const word of group) {
        const b = box(word, preset);
        assert.ok(
          b.l >= 1 && b.r <= 99 && b.t >= 1 && b.b <= height - 1,
          `${word.name} leaves its ${preset} field`,
        );
      }
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          const a = box(group[i]!, preset);
          const b = box(group[j]!, preset);
          const gap = Math.max(b.l - a.r, a.l - b.r, b.t - a.b, a.t - b.b);
          assert.ok(gap >= 1.5, `${group[i]!.name}/${group[j]!.name} collide (${preset})`);
        }
      }
    }
  }
});

test("SectorIndex: per-word motion — own entrance direction/delay and a small, slow ambient drift", () => {
  for (const word of parsedWords) {
    assert.ok(Math.abs(word.drift.x) >= 2 && Math.abs(word.drift.x) <= 6, `${word.name} drift x`);
    assert.ok(Math.abs(word.drift.y) >= 2 && Math.abs(word.drift.y) <= 6, `${word.name} drift y`);
    assert.ok(word.drift.duration >= 8000, `${word.name} drift is slow`);
    assert.ok(word.delay > 0 && word.delay < 1000, `${word.name} entrance delay`);
  }
  // Not one shared animation: several entrance directions, distinct cycles.
  assert.ok(new Set(parsedWords.map((w) => w.from)).size >= 4);
  assert.equal(new Set(parsedWords.map((w) => w.drift.duration)).size, parsedWords.length);
  // Each constellation assembles anchor-first.
  for (const group of parsedGroups) {
    const anchor = group.find((w) => w.tier === "anchor");
    assert.ok(anchor, "each constellation has an anchor");
    assert.equal(Math.min(...group.map((w) => w.delay)), anchor.delay);
  }
  // Entrance: offset + 0.96 scale → settled, only transform/opacity/color.
  assert.match(
    cssBlock(styles, ".sector-enter"),
    /transform: translate\(var\(--enter-x\), var\(--enter-y\)\) scale\(0\.96\)/,
  );
  assert.match(cssBlock(styles, ".sector-field-in .sector-enter"), /transform: none/);
  // Ambient drift: infinite keyframe loop, started after the entrance.
  assert.match(styles, /@keyframes sector-drift \{/);
  assert.match(
    cssBlock(styles, ".sector-field-in .sector-drift"),
    /animation: sector-drift var\(--drift-duration\) ease-in-out[\s\S]*infinite/,
  );
  // Orbit draws in; triggered by the shared useInView (no animation lib).
  assert.match(cssBlock(styles, ".sector-field-in .sector-orbit-line"), /stroke-dashoffset: 0/);
  assert.match(code, /useInView<HTMLDivElement>\(\)/);
  assert.match(code, /inView && "sector-field-in"/);
});

test("SectorIndex: prefers-reduced-motion disables travel, drift and orbit drawing", () => {
  const blocks = [...styles.matchAll(/@media \(prefers-reduced-motion: reduce\) \{/g)].map((m) =>
    styles.slice(m.index, styles.indexOf("\n}\n", m.index)),
  );
  const reduced = blocks.find((b) => b.includes(".sector-drift"));
  assert.ok(reduced, "a reduced-motion block covers the constellations");
  assert.match(reduced, /\.sector-drift \{\s*animation: none !important;/);
  assert.match(reduced, /\.sector-enter \{\s*transform: none !important;/);
  assert.match(reduced, /\.sector-orbit-line \{\s*stroke-dashoffset: 0 !important;/);
  assert.match(reduced, /\.sector-word:hover \{\s*transform: none !important;/);
});

test("SectorIndex: hover responds only on fine pointers, with transform/color only", () => {
  const at = styles.indexOf("@media (hover: hover) and (pointer: fine) {");
  assert.ok(at >= 0);
  const hover = styles.slice(at, styles.indexOf("\n}\n", at));
  assert.match(
    hover,
    /\.sector-word:hover \{\s*color: var\(--brand-accent\);\s*transform: translateY\(-2px\) scale\(1\.05\);/,
  );
  // The nearby orange orbit accent reacts (glides) when a word is hovered.
  assert.match(hover, /\.sector-field-in:has\(\.sector-word:hover\) \.sector-orbit-accent/);
  // Never layout-affecting properties in the reaction.
  assert.doesNotMatch(hover, /\b(width|height|margin|padding|top|left|font-size):/);
});

test("SectorIndex: accessible semantics — real list items, decorative orbit hidden, no label noise", () => {
  assert.match(code, /<section[\s\S]*aria-labelledby=\{headingId\}/);
  assert.match(code, /<h2 id=\{headingId\}/);
  assert.match(code, /<ul role="list" className="absolute inset-0">/);
  assert.match(code, /<li key=\{word\.name\} className="sector-slot"/);
  // Each name rendered as DOM text exactly once (single map, no copies).
  assert.equal((code.match(/>\s*\{word\.name\}\s*</g) ?? []).length, 1);
  assert.match(code, /<svg\s+aria-hidden/);
  assert.doesNotMatch(code, /aria-label=|sr-only|tabIndex/);
  assert.doesNotMatch(code, /<Link|<a\s/);
});

test("SectorIndex: pure typography within the brand — no icons, no old cloud/grid, no global type changes", () => {
  assert.doesNotMatch(code, /lucide-react|<Icon|SECTOR_ICONS/);
  // The failed static cloud (centered rows) and the icon grid are gone.
  assert.doesNotMatch(code, /\bCLUSTERS\b|layoutClusters|TIER_SIZE|justify-center|grid-cols-2/);
  assert.doesNotMatch(code, /rounded|shadow|gradient|bg-brand\b|bg-muted/);
  // Local scale only: display utilities untouched and unused here.
  assert.doesNotMatch(code, /display-lg|display-xl/);
  assert.match(
    styles,
    /@utility display-lg \{\s*font-family: var\(--font-family-display\);\s*font-weight: 400;\s*font-size: clamp\(2rem, 5\.2vw, 4\.5rem\);\s*line-height: 0\.98;/,
  );
  // Orange: static accents on a minority of words, in the AA text tone.
  const accents = parsedWords.filter((w) => w.accent).length;
  assert.ok(accents >= 3 && accents <= 5, `accent count ${accents}`);
  assert.match(code, /word\.accent \? "var\(--brand-accent\)" : "var\(--foreground\)"/);
  // Layout: stacked below lg, three constellations side by side from lg.
  assert.match(code, /lg:grid-cols-3/);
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
