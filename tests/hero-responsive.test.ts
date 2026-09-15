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
  // upward when the headline genuinely needs more room.
  assert.match(hero, /lg:min-h-\[max\(80vh,\s*560px\)\]/);
  // Top-aligned with intentional padding, not centered: growth can only
  // extend the box downward, never bleed content above the panel's top
  // edge (which sits directly under the sticky site Header).
  assert.match(hero, /lg:justify-start/);
  assert.match(hero, /lg:py-16/);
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
