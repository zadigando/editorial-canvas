import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// ---------------------------------------------------------------------------
// ABAV Hero responsive hotfix — on a wide-but-short desktop viewport
// (1366×768, 1280×720), display-xl's width-only `9vw` clamp produced a
// headline tall enough to overflow the old fixed-height (`lg:h-[80vh]`),
// vertically-centered Hero panel; the overflow bled upward and clipped
// under the sticky site Header. These tests pin the architectural fix in
// place — a viewport-height-aware headline scale, plus a Hero panel that
// grows downward instead of centering into a fixed box — so the same class
// of bug (a fixed-height + centered container under an unconstrained
// width-only clamp) cannot silently return.
//
// Round 2 (scale refinement): the first hotfix's `3vw + 3vh` blend
// over-corrected — it shrank the headline even on tall/large desktops
// where nothing was ever at risk, losing the large editorial-cover impact
// that's the whole point of this Hero. The formula assertion below is
// deliberately semantic, not locked to one exact implementation: it
// protects the two real product requirements (width-driven large-display
// behavior preserved; an explicit height ceiling exists) and guards
// against reintroducing an additive vw+vh blend, without pinning the
// precise vh number, so a future close-but-different value (e.g. 11vh vs
// 12vh) isn't treated as a regression on its own. Source-string assertions
// are this codebase's established technique (see visual-closure.test.ts,
// presentation-integrity.test.ts) — there is no component-rendering
// harness.
// ---------------------------------------------------------------------------

test("the Hero headline no longer uses the shared, unconstrained display-xl scale", () => {
  const hero = source("src/components/editorial/HeroCover.tsx");
  assert.doesNotMatch(hero, /<h1 className="display-xl">/);
  assert.match(hero, /<h1 className="display-hero">/);
});

test("a Hero-specific headline utility exists and is viewport-height-aware, not just viewport-width-aware", () => {
  const styles = source("src/styles.css");
  assert.match(styles, /@utility display-hero \{/);
  const block = styles.slice(
    styles.indexOf("@utility display-hero"),
    styles.indexOf("}", styles.indexOf("@utility display-hero")),
  );
  const fontSize = block.slice(
    block.indexOf("font-size:"),
    block.indexOf(";", block.indexOf("font-size:")),
  );

  // Requirement 1 — large-display impact is preserved: the same
  // width-driven curve as display-xl (identical floor/ceiling/growth
  // rate), not a shrunk-down substitute. This is what makes a tall/large
  // desktop render close to the original, un-corrected ABAV Hero.
  assert.match(fontSize, /clamp\(2\.75rem, 9vw, 8\.5rem\)/);

  // Requirement 2 — an explicit viewport-height constraint exists, so a
  // short-but-wide window (1366×768, 1280×720) is still bounded.
  assert.match(fontSize, /vh/);

  // Requirement 3 — the height constraint is a CEILING (min(...)), not an
  // additive blend: guards against reintroducing the over-correction
  // (`3vw + 3vh`), which shrank the headline even on tall desktops where
  // the width-driven value was never actually at risk.
  assert.match(fontSize, /font-size:\s*min\(/);
  assert.doesNotMatch(fontSize, /vw\s*\+\s*\d/);

  // display-xl itself is untouched — it remains the shared page-title
  // scale for Cases/Clientes/Releases/Blog/Eventos/quem-somos, none of
  // which have this Hero's viewport-height constraint.
  assert.match(
    styles,
    /@utility display-xl \{\s*\n\s*font-family: var\(--font-family-display\);\s*\n\s*font-weight: 400;\s*\n\s*font-size: clamp\(2\.75rem, 9vw, 8\.5rem\);/,
  );
});

test("the Hero desktop panel no longer uses a fixed-height + vertically-centered trap", () => {
  // Sliced to the component body only — the file's own doc comment above
  // it legitimately names the old `lg:h-[80vh]` value in prose, as an
  // audit trail explaining what was fixed and why (same established
  // convention as e.g. home-narrative-abav.test.ts's Playfair check).
  const hero = source("src/components/editorial/HeroCover.tsx").slice(
    source("src/components/editorial/HeroCover.tsx").indexOf("export function HeroCover"),
  );
  // The old fixed height forced any overflow to split evenly above and
  // below its center — on this panel, "above" meant under the Header.
  assert.doesNotMatch(hero, /lg:h-\[80vh\]/);
  // A min-height lets the panel grow downward instead of clipping/leaking
  // upward when the headline genuinely needs more room. Home responsive
  // polish rounds: the previously-unbounded `max(80vh,560px)` first gained
  // a ceiling (`clamp(560px,80vh,860px)`), then — after real-monitor
  // review found the Hero still read as an oversized vertical block —
  // `80vh` itself was replaced as the main growth curve by the shallower
  // `62vh`, with the ceiling lowered to `700px` (see tests below).
  assert.match(hero, /lg:min-h-\[clamp\(560px,\s*62vh,\s*700px\)\]/);
  assert.doesNotMatch(hero, /lg:min-h-\[clamp\(560px,\s*80vh/);
  // Top-aligned with intentional padding, not centered: growth can only
  // extend the box downward, never bleed content above the panel's top
  // edge (which sits directly under the sticky site Header).
  assert.match(hero, /lg:justify-start/);
  assert.match(hero, /lg:py-16/);
});

test("Home responsive polish (revision): the Hero media field stretches with the row again — no independent desktop height", () => {
  const hero = source("src/components/editorial/HeroCover.tsx");
  // Real-monitor review round: giving the media panel its own bounded
  // `lg:h-[clamp(...)]` height decoupled it from the row's actual resolved
  // height. The orange divider between text and media has no height of
  // its own and keeps stretching via `align-items: stretch` to the row's
  // real height — so whenever the row grew past the media's own cap (text
  // taller than the ceiling), the divider kept going while the photo
  // stopped, leaving a bare orange tail below the image (seen on both a
  // large external monitor and a MacBook). `lg:h-auto` restores the
  // stretch coupling, so the photo and the divider always end together,
  // at whatever height the row actually resolves to.
  assert.doesNotMatch(hero, /lg:h-\[clamp\(/);
  const mediaStart = hero.indexOf("delay={120}");
  const mediaReveal = hero.slice(mediaStart, hero.indexOf("{media}", mediaStart));
  assert.match(mediaReveal, /lg:h-auto/);
});

test("Final structural fix: the supplied image's own 5260×5774 intrinsic ratio can no longer inflate the desktop row height", () => {
  const hero = source("src/components/editorial/HeroCover.tsx");
  // Root cause: even with `lg:h-auto` (no imposed height) and no aspect-
  // ratio class, the <img> passed as `media` is still a REPLACED element in
  // normal flow — its own intrinsic ratio can participate in the flex
  // item's hypothetical cross-size during row auto-sizing, independent of
  // min-height or the text column. Real-monitor measurement showed this
  // alone inflating the row to ~950px / ~820px. The fix removes the image
  // from normal flow entirely: `{media}` is wrapped in `absolute inset-0`,
  // so it contributes nothing to the media field's own height — the same
  // structural principle already approved for the "30 anos de história"
  // photo (src/routes/index.tsx).
  const mediaStart = hero.indexOf("delay={120}");
  const mediaReveal = hero.slice(mediaStart, hero.indexOf("</Reveal>", mediaStart));
  assert.match(mediaReveal, /<div className="absolute inset-0">\{media\}<\/div>/);
  // The Reveal itself stays a real, relatively-positioned flex item (its
  // own `transform` from the `reveal` CSS class already establishes the
  // containing block for the absolute child, so the photo still moves with
  // the fade-in) — never given its own independent height or max-height.
  assert.match(mediaReveal, /className="relative h-\[280px\] w-full overflow-hidden/);
  assert.doesNotMatch(mediaReveal, /lg:max-h-/);
  // The <img>'s own className is untouched by this fix — it was never the
  // thing that needed to change, only what wraps it.
  const heroBlock = source("src/routes/index.tsx").slice(
    source("src/routes/index.tsx").indexOf("<HeroCover"),
    source("src/routes/index.tsx").indexOf(
      "/>",
      source("src/routes/index.tsx").indexOf("<HeroCover"),
    ) + 2,
  );
  assert.match(heroBlock, /className="h-full w-full object-cover"/);
});

test("Final structural fix: photo and orange divider are still driven by the same flex-row height", () => {
  const hero = source("src/components/editorial/HeroCover.tsx");
  // The divider has no height of its own (still stretches via
  // `align-items: stretch`, the row's default); the media field's OWN
  // height source is now purely `lg:h-auto` (auto/stretch, zero own
  // content contribution thanks to the absolute wrapper) — never an
  // independent height. Both therefore still resolve to exactly the same
  // row height, whatever that turns out to be.
  assert.match(hero, /<span aria-hidden className="hidden lg:block lg:w-px lg:bg-brand" \/>/);
  const mediaStart = hero.indexOf("delay={120}");
  const mediaReveal = hero.slice(mediaStart, hero.indexOf("</Reveal>", mediaStart));
  assert.match(mediaReveal, /lg:h-auto/);
  assert.doesNotMatch(mediaReveal, /lg:h-\[/);
});

test("Marcel's approved Hero headline is unchanged by the responsive fix (supportingStatement copy is owned by the ABAV Home closure round — see tests/home-abav-closure.test.ts)", () => {
  const home = source("src/routes/index.tsx");
  assert.match(home, /headline="Comunicação que gera visibilidade, reputação e negócios\."/);
  assert.match(home, /supportingStatement="[^"]+"/);
});

// ---------------------------------------------------------------------------
// Right-gutter microfix — the Hero row has no `shell`/padding of its own (the
// text panel supplies its own left margin via `px-[var(--grid-margin)]`), so
// the media panel ran flush to the physical viewport edge; on platforms with
// a persistent scrollbar, it visually sat on top of the future photograph.
// ---------------------------------------------------------------------------

test("Hero media reserves a desktop-only right gutter using the grid-margin design token, not a random pixel value", () => {
  const hero = source("src/components/editorial/HeroCover.tsx").slice(
    source("src/components/editorial/HeroCover.tsx").indexOf("export function HeroCover"),
  );
  // Gutter uses the same --grid-margin token the rest of the editorial grid
  // uses (e.g. the text panel's own px-[var(--grid-margin)]) — never an
  // invented pixel value, and only at lg: (desktop) so mobile/tablet's
  // full-width stacked media is unaffected.
  assert.match(hero, /lg:mr-\[var\(--grid-margin\)\]/);
  // The media panel's own width is reduced by that same gutter, so panel
  // width + its right margin still sums to the original 42% flex share —
  // never simply added on top of an unmodified 42%, which would push the
  // row past 100% (58% text + 42% media + a floating extra margin).
  assert.match(hero, /lg:w-\[calc\(42%-var\(--grid-margin\)\)\]/);
  assert.doesNotMatch(hero, /lg:w-\[42%\]/);
});

test("the right-gutter microfix never hides or disables the native scrollbar", () => {
  const hero = source("src/components/editorial/HeroCover.tsx");
  const styles = source("src/styles.css");
  for (const source_ of [hero, styles]) {
    assert.doesNotMatch(source_, /scrollbar-width\s*:\s*none/);
    assert.doesNotMatch(source_, /::-webkit-scrollbar/);
    assert.doesNotMatch(source_, /overflow-y\s*:\s*hidden/);
  }
});
