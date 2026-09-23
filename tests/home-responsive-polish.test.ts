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
//   1. SectorIndex's line-wrapping is deterministic (breakpoint-driven), not
//      emergent from natural flex-wrap — composed as 3/3/3/4 at normal
//      desktop (lg…2xl) and 4/4/5 at large desktop (2xl+). Two earlier
//      attempts were rejected on real screens: a 3/3/2/3/2 composition
//      (never orphaned, but visibly fragmented), then a natural-width
//      3/3/3/4 / 4/4/5 that left a large blank block on the right of each
//      row. `lg:justify-between` now distributes each row across the full
//      width, and the local font size is back up near display-lg's own
//      ceiling (a client-requested slight reduction, not the much smaller
//      size an earlier round used).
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

test("SectorIndex: no longer a bare natural-width flex-wrap — layout is breakpoint-controlled", () => {
  // The old implementation wrapped wherever width happened to run out
  // (`flex flex-wrap` with no other layout control). The new one switches
  // display strategy by breakpoint instead of leaving it to chance.
  assert.doesNotMatch(component, /className="mt-10 flex flex-wrap/);
  assert.match(component, /grid-cols-1/);
  assert.match(component, /sm:grid-cols-2/);
  assert.match(component, /lg:flex lg:flex-wrap/);
});

test("SectorIndex: desktop row breaks encode 3/3/3/4 at normal desktop and 4/4/5 at large desktop — not width-emergent", () => {
  assert.match(component, /NORMAL_DESKTOP_BREAK_AFTER = new Set\(\[2, 5, 8\]\)/);
  assert.match(component, /LARGE_DESKTOP_BREAK_AFTER = new Set\(\[3, 7\]\)/);
  // The 3/3/3/4 marker is visible only between lg and 2xl; the 4/4/5 marker
  // takes over from 2xl up — never both active for the same viewport.
  assert.match(component, /className="hidden basis-full lg:block 2xl:hidden"/);
  assert.match(component, /className="hidden basis-full 2xl:block"/);
  // The earlier 3/3/2/3/2 composition is gone.
  assert.doesNotMatch(component, /FORCED_BREAK_AFTER_INDEX/);
  assert.doesNotMatch(component, /new Set\(\[2, 5, 7, 10\]\)/);
});

test("SectorIndex (revision): each desktop row distributes across the full width instead of packing left with a blank block on the right", () => {
  // justify-content with flex-wrap distributes independently per wrapped
  // line — each forced-break row gets its own space-between treatment, so
  // the first item anchors the left edge, the last reaches the right edge,
  // and the leftover space spreads through the internal gaps. No separate
  // row wrapper elements were introduced — the flat <ol><li> list (and its
  // list semantics) is unchanged; only the flex distribution strategy is.
  assert.match(component, /lg:flex lg:flex-wrap lg:justify-between/);
  // The 2xl (4/4/5) row uses a tighter gap than the 3/3/3/4 row so the
  // wider rows still fit with real slack at the tightest point of that
  // tier's own range (1536px) — not a card grid, still a plain gap tune.
  assert.match(component, /2xl:gap-x-6/);
  // Still no cards: no rounded corners, no shadows, no equal-width bordered
  // cells (the existing `border-t border-rule` is the pre-existing thin
  // top rule of the whole list, not a per-item card treatment).
  assert.doesNotMatch(stripComments(component), /rounded|shadow/);
});

test("SectorIndex: still exactly 13 real sector <li>s, in the original order, index numbers intact", () => {
  // Source-string technique (established in tests/home-served-sectors.test.ts
  // — no component-rendering harness exists here).
  const liOpens = [...component.matchAll(/<li key=\{sector\}/g)];
  assert.equal(liOpens.length, 1); // one template site in the map body
  assert.match(component, /padStart\(2, "0"\)/);
  assert.match(component, /sectors\.flatMap\(\(sector, index\) => \{/);
  assert.equal(servedSectors.length, 13);
});

test("SectorIndex: sector label font size is a local override, never a change to the shared display-lg utility", () => {
  const styles = source("src/styles.css");
  // display-lg itself is byte-for-byte unchanged — Quem Somos and any
  // other consumer keep the original 4.5rem ceiling.
  assert.match(
    styles,
    /@utility display-lg \{\s*\n\s*font-family: var\(--font-family-display\);\s*\n\s*font-weight: 400;\s*\n\s*font-size: clamp\(2rem, 5\.2vw, 4\.5rem\);/,
  );
  // The override lives only in SectorIndex, as an inline style (the only
  // reliable way to win the cascade over the display-lg class without
  // duplicating it), still responsive via clamp() — never a fixed pixel
  // value. Revision: the ceiling is back up near display-lg's own 4.5rem
  // (Marcel asked for only a SLIGHT reduction; an earlier round's 3.25rem
  // ceiling read too small on real-monitor review) — still smaller than
  // display-lg, never equal to or larger than it.
  assert.match(component, /const SECTOR_FONT_SIZE = "clamp\(2rem, 4\.8vw, 3\.9rem\)";/);
  // Comments legitimately name the rejected 3.25rem value as an audit
  // trail; only the live constant declaration is checked above.
  assert.doesNotMatch(stripComments(component), /3\.25rem/);
  assert.match(component, /style=\{\{ fontSize: SECTOR_FONT_SIZE \}\}/);
  assert.match(component, /className="display-lg whitespace-nowrap"/);
});

test("SectorIndex: no cards, icons, pills, links were introduced", () => {
  // Comments legitimately discuss the old faixa-laranja hover semantics in
  // prose ("sem hover"), so this checks live code only.
  assert.doesNotMatch(stripComments(component), /lucide-react|<svg|<Link|<a\s|shadow|rounded/);
});

test("SectorIndex: component still only imports the same two editorial primitives (no new dependency for the layout fix)", () => {
  const imports = [...component.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(imports.sort(), ["./EditorialThread", "./Reveal"]);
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
