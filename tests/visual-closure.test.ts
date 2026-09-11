import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  METRIC_PREVIEW_CATEGORIES,
  METRIC_PREVIEW_PENDING_LABEL,
  shouldShowMetricsPreview,
} from "../src/components/editorial/metrics-preview.ts";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// ---------------------------------------------------------------------------
// "MM em números" preview — real behavior, not source strings: these are
// plain exported functions/constants (deliberately kept outside the .tsx
// component — see metrics-preview.ts's own comment — so this test runner,
// which never transforms JSX, can import and exercise them directly).
// ---------------------------------------------------------------------------

test("metrics preview never wins when real metrics exist, regardless of environment", () => {
  assert.equal(shouldShowMetricsPreview(0, true), true);
  assert.equal(shouldShowMetricsPreview(0, false), false);
  assert.equal(shouldShowMetricsPreview(1, true), false);
  assert.equal(shouldShowMetricsPreview(3, false), false);
});

test("metrics preview categories carry no numeric value and omit the Events vertical", () => {
  assert.ok(METRIC_PREVIEW_CATEGORIES.length > 0);
  for (const category of METRIC_PREVIEW_CATEGORIES) {
    assert.doesNotMatch(category, /\d/);
  }
  assert.ok(!METRIC_PREVIEW_CATEGORIES.some((c) => /evento/i.test(c)));
  assert.deepEqual(METRIC_PREVIEW_CATEGORIES, [
    "Anos de experiência",
    "Clientes atendidos",
    "Histórias publicadas",
    "Setores atendidos",
  ]);
});

test("metrics preview's pending label is never a fake zero or empty value", () => {
  assert.equal(METRIC_PREVIEW_PENDING_LABEL, "Dado em validação");
  assert.doesNotMatch(METRIC_PREVIEW_PENDING_LABEL, /^0+$/);
  assert.ok(METRIC_PREVIEW_PENDING_LABEL.length > 0);
});

// ---------------------------------------------------------------------------
// Institutional punctuation/copy — em dash removed from visible Home/
// quem-somos/Footer marketing copy, meaning preserved, Redação/Agência and
// the rest of the locked Hero untouched. Source-string checks are the
// established technique in this codebase for "does this exact copy appear
// in this exact route" (see tests/presentation-integrity.test.ts) — there
// is no component-rendering harness to assert on rendered DOM text instead.
// ---------------------------------------------------------------------------

test("Hero lede uses the explicitly approved comma version, never the former em dash", () => {
  const home = source("src/routes/index.tsx");
  assert.match(
    home,
    /lede="Uma agência completa de comunicação, DNA jornalístico, inteligência de comunicação e visão de marca, com os sócios acompanhando cada projeto de perto\."/,
  );
  assert.doesNotMatch(home, /comunicação — DNA jornalístico/);
  // Redação/Agência framing itself — untouched, not part of this change.
  assert.match(home, /primary="Redação"/);
  assert.match(home, /secondary="Agência"/);
});

test("CapabilityStrip lead drops its generic connective em dash", () => {
  const home = source("src/routes/index.tsx");
  assert.match(home, /lead="O que a MM faz, da estratégia de marca à execução no dia a dia\."/);
  assert.doesNotMatch(home, /O que a MM faz — da estratégia/);
});

test("Footer institutional copy uses a colon to introduce its list, not an em dash", () => {
  const footer = source("src/components/layout/Footer.tsx");
  assert.match(
    footer,
    /Comunicação corporativa com raiz jornalística: estratégia, imprensa e marca\./,
  );
  assert.doesNotMatch(footer, /jornalística — estratégia/);
});

test("historical/trajectory marquee label never reads as a current-client showcase", () => {
  const home = source("src/routes/index.tsx");
  // Home has two LogoMarquee calls (media mentions + trajectory brands) —
  // match the specific literal label text, not just any <LogoMarquee>.
  assert.match(home, /label="Marcas na trajetória da MM"/);
  assert.doesNotMatch(home, /Marcas que fizeram parte da história da MM/);
});

// ---------------------------------------------------------------------------
// Presentation/dev-only visual closure elements — gate wiring and absence
// from the final-production branch.
// ---------------------------------------------------------------------------

test("Home gates image-placeholder and metrics-preview visibility on the same dev/presentation criterion", () => {
  const home = source("src/routes/index.tsx");
  assert.match(
    home,
    /const showPresentationPreview =\s*\n\s*import\.meta\.env\.DEV \|\| import\.meta\.env\.VITE_PRESENTATION_MODE === "true";/,
  );
  // Team-image placeholder is wired through PeopleHistoryMovement's own
  // placeholder prop, gated by showPresentationPreview, never unconditional.
  assert.match(home, /placeholder=\{[\s\S]{0,40}showPresentationPreview/);
  // Metrics: real metrics branch always wins; the preview branch is gated
  // directly on showPresentationPreview (a plain, build-time-foldable
  // boolean) rather than through the imported shouldShowMetricsPreview
  // call — an opaque cross-module call defeats production dead-code
  // elimination, which this exact wiring is what makes disappear from a
  // real `npm run build` output (verified against .output/public, not
  // assumed — see the comment at this call site in index.tsx itself).
  assert.match(home, /siteMetrics\.length > 0 \? \(\s*\n\s*<MetricsStrip/);
  assert.match(home, /\) : showPresentationPreview \? \(\s*\n/);
  assert.doesNotMatch(home, /\? shouldShowMetricsPreview\(/);
});

test("quem-somos gates its main+secondary placeholder composition identically and only when no real people exist", () => {
  const page = source("src/routes/quem-somos.tsx");
  assert.match(
    page,
    /const showPresentationPreview =\s*\n\s*import\.meta\.env\.DEV \|\| import\.meta\.env\.VITE_PRESENTATION_MODE === "true";/,
  );
  assert.match(page, /people\.length === 0 && showPresentationPreview/);
  // Main portrait placeholder — unchanged label/note from the prior phase.
  assert.match(page, /label="Retrato institucional"/);
  assert.match(page, /note="Imagem em curadoria"/);
  // Secondary tiles evolve the single placeholder into a restrained
  // main+secondary composition (request: suggest future team/people
  // imagery without inventing real content) — both gated by the exact
  // same condition as the main tile, never a separate one.
  assert.match(page, /label="Equipe"/);
  // Deliberately not "Bastidores" — that literal string is the always-
  // rendered, real BackstageReel section label on the Home route, and
  // reusing it here for a presentation-only placeholder would blur two
  // unrelated things under one grep-able string.
  assert.match(page, /label="Dia a dia"/);
  assert.match(page, /aspect="square"/);
});

test("Home's proximity statement renders as two separate emphasis lines, not one <br/>-joined paragraph", () => {
  const component = source("src/components/editorial/PeopleHistoryMovement.tsx");
  // The old single-paragraph, <br/>-joined rendering must be gone...
  assert.doesNotMatch(component, /\{proximityLines\[0\]\}\s*<br\s*\/>\s*\{proximityLines\[1\]\}/);
  // ...replaced by iterating both lines into their own emphasized block.
  assert.match(component, /proximityLines\.map/);
});

test("Home's team placeholder sits beside the proximity statement on desktop, not in a full-width row below it", () => {
  const component = source("src/components/editorial/PeopleHistoryMovement.tsx");
  // Statement and placeholder live in the same editorial-grid as sibling
  // columns (not the statement's grid followed by a separate full-width
  // grid further down the markup) — the placeholder's column starts
  // partway across the 12-column grid at lg, leaving room beside it for
  // the statement rather than stacking under it.
  assert.match(component, /lg:col-start-8/);
  assert.doesNotMatch(component, /lg:col-span-5"\s*>\s*\{placeholder\}/);
});

test("EditorialImagePlaceholder never ships a crude wireframe label and keeps decoration out of the a11y tree", () => {
  const component = source("src/components/editorial/EditorialImagePlaceholder.tsx");
  assert.doesNotMatch(component, /AQUI VAI UMA IMAGEM/i);
  assert.doesNotMatch(component, /placeholder\.(jpg|png|svg)/i);
  // Decorative rule/corners are aria-hidden; the label/note are plain,
  // unhidden text nodes — the accessible name, not a duplicate of it.
  // Matches the JSX attribute on a <span>, not this file's own prose
  // explaining the choice (which also says "aria-hidden" in passing).
  assert.equal(component.match(/<span\s[^>]*aria-hidden/g)?.length, 5);
  assert.match(component, /<p className="meta text-brand-accent">\{label\}<\/p>/);
});

test("no new component hardcodes a fresh brand-orange hex value outside the existing token", () => {
  for (const path of [
    "src/components/editorial/EditorialImagePlaceholder.tsx",
    "src/components/editorial/MetricsPreview.tsx",
  ]) {
    assert.doesNotMatch(source(path), /#ff8300/i);
  }
});
