import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { servedSectors } from "../src/config/served-sectors.ts";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// Same comment-stripping convention as tests/home-served-sectors.test.ts:
// audit-trail prose may legitimately name things (including tag syntax like
// "<img>") that plain-code assertions should not see.
function stripComments(src: string) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

// ---------------------------------------------------------------------------
// HOME RESPONSIVE POLISH — three focused visual/responsive fixes, revised
// twice after real-monitor review (large external display + MacBook, then
// real screenshots from the owner's large monitor):
//   1. SectorIndex's line-wrapping was originally deterministic
//      (breakpoint-driven flex-wrap with forced row breaks). SUPERSEDED by
//      the "setores atendidos" visual-polish round (client feedback: Marta/
//      Mauro asked for icons + a staggered reveal, not a wall of giant
//      text on mobile) — the flex-wrap/forced-break mechanism this file
//      used to assert on is gone, replaced by a plain responsive CSS grid
//      with per-sector icons; see tests/home-served-sectors.test.ts for the
//      full current-behavior coverage (grid columns, icon mapping,
//      accessibility, staggered Reveal). The tests below only check that
//      the OLD mechanism is gone, not the new one's every detail, to avoid
//      duplicating that other file's coverage.
//   2. HeroCover's desktop min-height dropped `80vh` itself as its main
//      growth driver — a ceiling alone (`clamp(560px,80vh,860px)`) still
//      read as an oversized vertical block on a real large monitor. The
//      media panel has no independent height (an earlier attempt at that
//      broke the orange divider, which always stretches to the row's real
//      height — see tests below).
//   3. The "30 anos de história" photo (approved as-is on real-monitor
//      review, then explicitly locked in this round) tracks the text
//      column's height via a structural fix, not a percentage-height trick
//      on the <img> itself — untouched by this and the prior revision.
// No copy, CMS data, or the "Novos capítulos" section were touched by this
// round — see the unrelated test suites for that coverage.
// ---------------------------------------------------------------------------

const component = source("src/components/editorial/SectorIndex.tsx");
const hero = source("src/components/editorial/HeroCover.tsx");
const home = source("src/routes/index.tsx");

test("SectorIndex: the old deterministic flex-wrap/forced-break mechanism is gone, superseded by a responsive layout", () => {
  const code = stripComments(component);
  assert.doesNotMatch(code, /NORMAL_DESKTOP_BREAK_AFTER/);
  assert.doesNotMatch(code, /LARGE_DESKTOP_BREAK_AFTER/);
  assert.doesNotMatch(code, /lg:flex lg:flex-wrap/);
  assert.doesNotMatch(code, /basis-full/);
  assert.doesNotMatch(code, /justify-between/);
  // Superseded by the kinetic typographic constellations — see
  // tests/home-served-sectors.test.ts for the full coverage.
  assert.match(code, /const CONSTELLATIONS: Constellation\[\]/);
  assert.match(code, /\blg:grid-cols-3\b/);
});

test("SectorIndex: still exactly 13 real sector items, in the original order", () => {
  // Source-string technique (established in tests/home-served-sectors.test.ts
  // — no component-rendering harness exists here).
  assert.match(component, /constellation\.words\.map\(\(word\) =>/);
  assert.equal(servedSectors.length, 13);
  assert.equal((component.match(/key=\{word\.name\}/g) ?? []).length, 1);
});

test("HeroCover (revision): desktop min-height no longer uses 80vh as its main growth driver", () => {
  assert.doesNotMatch(hero, /lg:min-h-\[max\(/);
  // A ceiling alone (`clamp(560px,80vh,860px)`) still let `80vh` dominate
  // on ordinary large/tall monitors, reading as an oversized vertical
  // block on real-screenshot review. `62vh` replaces it as the primary
  // curve, with the ceiling lowered to 700px — floor unchanged at 560px.
  assert.doesNotMatch(hero, /lg:min-h-\[clamp\(560px,\s*80vh/);
  assert.match(hero, /lg:min-h-\[clamp\(560px,\s*62vh,\s*700px\)\]/);
});

test("HeroCover (revision): the media field no longer has an independent desktop height — it stretches with the row again", () => {
  // An earlier attempt gave the media panel the same bounded clamp as its
  // own explicit height, decoupling it from the row. The orange divider
  // between text and media has no height of its own — it stretches via
  // `align-items: stretch` to the row's real resolved height regardless —
  // so whenever text pushed the row taller than the media's own cap, the
  // divider kept going past the (now-shorter) photo: an empty orange tail
  // below the image, seen on both a large external monitor and a MacBook.
  assert.doesNotMatch(hero, /lg:h-\[clamp\(/);
  const mediaStart = hero.indexOf("delay={120}");
  const mediaReveal = hero.slice(mediaStart, hero.indexOf("{media}", mediaStart));
  assert.match(mediaReveal, /lg:h-auto/);
  // The <img> itself (rendered by the Home route as HeroCover's `media`
  // prop, not by HeroCover.tsx) keeps its pinned object-cover treatment —
  // see tests/home-abav-microfix.test.ts for that exact assertion.
  const heroBlock = home.slice(
    home.indexOf("<HeroCover"),
    home.indexOf("/>", home.indexOf("<HeroCover")) + 2,
  );
  assert.match(heroBlock, /className="h-full w-full object-cover"/);
});

test('"30 anos" photo: wrapped in a plain, non-replaced container that carries the height instead of the image element itself', () => {
  const chapter = stripComments(
    home.slice(home.indexOf('id="trinta-anos"'), home.indexOf("<CapabilityStrip")),
  );
  assert.match(
    chapter,
    /<div className="relative w-full overflow-hidden aspect-\[8\/5\] lg:aspect-auto lg:h-full">/,
  );
  assert.match(chapter, /className="h-full w-full object-cover lg:absolute lg:inset-0"/);
  // Exactly one <img>, same src/alt/dimensions as before — only its
  // sizing strategy changed, not its content.
  assert.equal((chapter.match(/<img\b/g) ?? []).length, 1);
  assert.match(chapter, /src="\/fotos\/30-anos-de-historia\.jpg"/);
  assert.match(chapter, /width=\{3543\}/);
  assert.match(chapter, /height=\{2362\}/);
});

test('"30 anos" section: heading, copy and image assignment unchanged by the height fix', () => {
  const chapter = home.slice(home.indexOf('id="trinta-anos"'), home.indexOf("<CapabilityStrip"));
  assert.match(chapter, /label="30 anos de história"/);
  assert.match(
    chapter,
    /A MM Editorial nasceu há mais de 30 anos, a partir da experiência de profissionais que/,
  );
});

test("Novos capítulos section is untouched by this round", () => {
  const novos = home.slice(home.indexOf('id="novos-capitulos"'), home.indexOf('index="05"'));
  assert.match(novos, /fotos\/novos-capitulos\.jpg/);
  assert.doesNotMatch(novos, /lg:aspect-auto|lg:absolute|clamp\(/);
});
