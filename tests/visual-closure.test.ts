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

test("quem-somos gates its repeatable-portrait placeholder composition identically and only when no real people exist", () => {
  const page = source("src/routes/quem-somos.tsx");
  assert.match(
    page,
    /const showPresentationPreview =\s*\n\s*import\.meta\.env\.DEV \|\| import\.meta\.env\.VITE_PRESENTATION_MODE === "true";/,
  );
  assert.match(page, /people\.length === 0 && showPresentationPreview/);
  // Evolved model: repeatable individual-portrait slots (at least two —
  // "one portrait per person", not one generic institutional image), plus
  // one secondary editorial-work image. All still gated by the exact same
  // condition, never a separate one.
  assert.equal(page.match(/label="Retrato individual"/g)?.length, 2);
  assert.match(page, /note="Imagem em curadoria"/);
  // Deliberately not "Bastidores" — that literal string is the always-
  // rendered, real BackstageReel section label on the Home route, and
  // reusing it here for a presentation-only placeholder would blur two
  // unrelated things under one grep-able string.
  assert.match(page, /label="Dia a dia"/);
  assert.match(page, /aspect="landscape"/);
  // No fake headcount claim: the "square" duplicate-generic-tile model
  // from the prior phase is gone, and nothing here should read as an
  // exact team size (see the file's own comment on this point).
  assert.doesNotMatch(page, /aspect="square"/);
});

test("quem-somos wraps the presentation portrait composition in one contained orange field, tied to the people/proximity moment", () => {
  const page = source("src/routes/quem-somos.tsx");
  // The orange field wraps the placeholder composition specifically (not
  // the whole page, not a NarrativeSection-wide change) — reuses the same
  // bg-brand token MetricsStrip/MetricsPreview already validated for
  // contrast against --brand-on-accent, never a new hex.
  assert.match(page, /<div className="bg-brand p-4 md:p-6">/);
  // A smaller, second orange touch on the same chapter's lead paragraph —
  // "smaller orange details" alongside the "one larger orange surface",
  // not orange flooding every chapter on the page.
  assert.match(page, /Os clientes são acompanhados de perto pelos sócios/);
  const chapter03 = page.slice(
    page.indexOf('label="Como trabalhamos"'),
    page.indexOf('index="04"'),
  );
  assert.equal((chapter03.match(/bg-brand/g) ?? []).length >= 2, true);
  // Chapters 01/02/04 stay untouched — one strong orange moment, not every
  // chapter on the page turned orange.
  const chapter01 = page.slice(
    page.indexOf('label="Origem"'),
    page.indexOf('label="Como pensamos'),
  );
  const chapter04 = page.slice(
    page.indexOf('index="04"'),
    page.indexOf('<div className="shell mt-16 md:mt-20">'),
  );
  assert.doesNotMatch(chapter01, /bg-brand/);
  assert.doesNotMatch(chapter04, /bg-brand/);
});

test("quem-somos real PeopleList renders each person's portrait when present and degrades gracefully without one", () => {
  const page = source("src/routes/quem-somos.tsx");
  const peopleList = page.slice(page.indexOf("function PeopleList"));
  assert.match(peopleList, /person\.portrait \? \(/);
  assert.match(peopleList, /src=\{person\.portrait\.src\}/);
  assert.match(peopleList, /alt=\{person\.portrait\.alt\}/);
  // Graceful fallback — no image, no broken/placeholder src, just the
  // existing text-only card, never a fabricated portrait.
  assert.match(peopleList, /person\.portrait \? \(\s*<img[\s\S]{0,320}?\) : null/);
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

test("Home's presentation placeholder begins alongside the opening institutional statement, not only the later proximity block", () => {
  const component = source("src/components/editorial/PeopleHistoryMovement.tsx");
  // Visual QA found the placeholder starting too low: originStatement and
  // proximityLines used to live in two separate `.shell` blocks, with the
  // placeholder only entering beside the second. Proving they're now in
  // the same shell (no new "shell" boundary between the opening statement
  // and the placeholder reference) is direct evidence the image begins
  // with the chapter's opening, not a late-arriving addition beside
  // proximity alone.
  const openingToPlaceholder = component.slice(
    component.indexOf("{originStatement}"),
    component.indexOf("{placeholder}"),
  );
  assert.doesNotMatch(openingToPlaceholder, /className="shell"/);
  // The placeholder branch is keyed on showPlaceholder (people-empty AND a
  // placeholder was actually supplied) — the real-people path is untouched
  // and keeps rendering PeopleRail full-width, independently of this.
  assert.match(
    component,
    /const showPlaceholder = people\.length === 0 && Boolean\(placeholder\);/,
  );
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
    "src/components/editorial/CapabilityStrip.tsx",
  ]) {
    assert.doesNotMatch(source(path), /#ff8300/i);
  }
});

// ---------------------------------------------------------------------------
// CapabilityStrip — orange field treatment (supersedes the prior light-field
// design; see the component's own comment for the full rationale).
// ---------------------------------------------------------------------------

test("CapabilityStrip is a solid orange field using only existing brand tokens, with on-accent text for contrast", () => {
  const component = source("src/components/editorial/CapabilityStrip.tsx");
  assert.match(component, /bg-brand/);
  // All visible text over the orange field uses the fixed, theme-stable
  // on-accent token (~8.5:1 contrast against #ff8300, validated in the
  // component's own comment) — never `text-foreground`/`text-brand-accent`,
  // which either flip with theme or aren't contrast-safe against a vivid,
  // theme-independent orange field.
  assert.equal(
    (component.match(/text-\[color:var\(--brand-on-accent\)\]/g) ?? []).length >= 2,
    true,
  );
  assert.doesNotMatch(component, /text-foreground/);
  // The old light-field framing (a black rule around a light section) was
  // deliberately dropped, not carried over blindly — the color field
  // itself is now the section break, same principle as MetricsStrip.
  assert.doesNotMatch(component, /border-y-2 border-foreground/);
  // Hover/focus state was revisited for an orange base too: the old
  // "orange chip on a light field" doesn't work once the field itself is
  // already orange, so it inverts to a solid on-accent chip with orange
  // text instead of another orange fill.
  assert.match(component, /hover:bg-\[color:var\(--brand-on-accent\)\] hover:text-brand/);
});

// ---------------------------------------------------------------------------
// EditorialStream — capped at 3 stories, no four-story/two-pair mode left.
// ---------------------------------------------------------------------------

test("EditorialStream never renders more than 3 stories and drops the old four-story mode entirely", () => {
  const component = source("src/components/editorial/EditorialStream.tsx");
  assert.match(component, /items\.slice\(0, 3\)/);
  assert.doesNotMatch(component, /items\.slice\(0, 4\)/);
  assert.doesNotMatch(component, /\bduas duplas\b/);
});

test("EditorialStream keeps distinct 1/2/3-story layouts: trio columns, balanced pair, restrained single", () => {
  const component = source("src/components/editorial/EditorialStream.tsx");
  assert.match(component, /isTrio \? "lg:grid-cols-3"/);
  // Two stories: a balanced pair (stories.length === 2), not the old
  // "more than one" condition that used to also fire for the removed
  // four-story case.
  assert.match(component, /stories\.length === 2 && "md:grid-cols-2"/);
  assert.doesNotMatch(component, /stories\.length > 1 &&/);
  // A single story is restrained (constrained width), not an
  // unnecessarily gigantic full-grid billboard.
  assert.match(component, /const isSingle = stories\.length === 1;/);
  assert.match(component, /isSingle \? "max-w-2xl" : ""/);
});
