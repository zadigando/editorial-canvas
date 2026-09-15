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
// width-only clamp) cannot silently return. Source-string assertions are
// this codebase's established technique (see visual-closure.test.ts,
// presentation-integrity.test.ts) — there is no component-rendering harness.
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
  // Blends vw AND vh into the scaling term — a width-only clamp (like
  // display-xl's `9vw`) is exactly the bug: it ignores a short viewport.
  assert.match(block, /clamp\([^)]*vw[^)]*vh[^)]*\)/);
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

test("Marcel's and Marta's approved Hero copy is unchanged by the responsive fix", () => {
  const home = source("src/routes/index.tsx");
  assert.match(home, /headline="Comunicação que gera visibilidade, reputação e negócios\."/);
  assert.match(home, /supportingStatement="Comunicação que transforma informação em reputação\."/);
});
