import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  METRIC_PREVIEW_CATEGORIES,
  METRIC_PREVIEW_PENDING_LABEL,
  remainingPreviewCategories,
} from "../src/components/editorial/metrics-preview.ts";
import { mockSiteMetrics } from "../src/cms/mock/metrics.ts";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// ---------------------------------------------------------------------------
// HYBRID METRICS — "30+ anos de experiência" was the first real,
// client-confirmed SiteMetric; the client has since approved a complete
// four-metric set ("Quem somos + MM em números" round), fully replacing the
// old partial/pending state. These tests protect the hybrid architecture
// (still exercised below zero/partial real-metric counts) and confirm no
// preview placeholder remains once the full approved set is present.
// Source-string assertions are this codebase's established technique (see
// visual-closure.test.ts, presentation-integrity.test.ts) —
// remainingPreviewCategories itself is pure logic, imported and exercised
// directly, the same convention metrics-preview.ts already documents.
// ---------------------------------------------------------------------------

test("1/8. the four client-approved metrics are exactly as supplied, in order", () => {
  assert.equal(mockSiteMetrics.length, 4);
  const [years, clients, stories, contractLength] = mockSiteMetrics;
  assert.equal(years.id, "mm-experience-years");
  assert.equal(years.prefix, "+ de ");
  assert.equal(years.value, 30);
  assert.equal(years.suffix, " anos");
  assert.equal(years.label, "atuando no mercado");
  assert.equal(clients.id, "mm-clients-served");
  assert.equal(clients.prefix, "+ de ");
  assert.equal(clients.value, 100);
  assert.equal(clients.suffix, undefined);
  assert.equal(clients.label, "clientes atendidos");
  assert.equal(stories.id, "mm-stories-generated");
  assert.equal(stories.prefix, "+ de ");
  assert.equal(stories.value, 10000);
  assert.equal(stories.suffix, undefined);
  assert.equal(stories.label, "matérias geradas");
  assert.equal(contractLength.id, "mm-average-contract-length");
  assert.equal(contractLength.prefix, "+ de ");
  assert.equal(contractLength.value, 5);
  assert.equal(contractLength.suffix, " anos");
  assert.equal(contractLength.label, "é a média dos nossos contratos com os clientes");
  for (const metric of mockSiteMetrics) {
    assert.equal(metric.status, "published");
    assert.equal(metric.publicationApproved, true);
  }
});

test("3/4. remainingPreviewCategories returns no remaining categories once the complete four-metric approved set is present", () => {
  const remaining = remainingPreviewCategories(mockSiteMetrics);
  assert.deepEqual(remaining, []);
});

test("remainingPreviewCategories returns all four categories when no real metric fills any of them", () => {
  assert.deepEqual(remainingPreviewCategories([]), [...METRIC_PREVIEW_CATEGORIES]);
  assert.deepEqual(remainingPreviewCategories([{ id: "some-unrelated-metric" }]), [
    ...METRIC_PREVIEW_CATEGORIES,
  ]);
});

test("2. the presentation/dev path renders pending slots alongside the real metric via MetricsStrip's extraSlots, not a second component", () => {
  const home = source("src/routes/index.tsx");
  // Sliced to just the <MetricsStrip ... /> element itself (its own closing
  // tag), not the sibling branch after it — that sibling's comment
  // legitimately names shouldShowMetricsPreview in past-tense prose (an
  // established, existing audit-trail comment, not new code from this
  // round), which would otherwise false-positive the check below.
  const metricsStripStart = home.indexOf("<MetricsStrip");
  const metricsBlock = home.slice(metricsStripStart, home.indexOf("/>", metricsStripStart) + 2);
  assert.match(metricsBlock, /items=\{siteMetrics\}/);
  assert.match(metricsBlock, /extraSlots=\{/);
  assert.match(
    metricsBlock,
    /showPresentationPreview\s*\n\s*\?\s*remainingPreviewCategories\(siteMetrics\)/,
  );
  // Gated directly on the plain, build-time-foldable showPresentationPreview
  // boolean — never through an opaque function call as the condition
  // itself, which would defeat production dead-code elimination (see the
  // established convention documented at this exact call site).
  assert.doesNotMatch(metricsBlock, /shouldShowMetricsPreview\(/);
});

test("5. exactly one shared orange Metrics surface exists — MetricsStrip and MetricsPreview are mutually exclusive branches, never both rendered", () => {
  const home = source("src/routes/index.tsx");
  assert.match(
    home,
    /\{siteMetrics\.length > 0 \? \(\s*\n\s*<MetricsStrip[\s\S]*?\) : showPresentationPreview \? \(\s*[\s\S]*?<MetricsPreview label="MM Editorial em números" \/>\s*\n\s*\) : null\}/,
  );
  // MetricsStrip itself only ever renders a single bg-brand container,
  // whether or not extraSlots are present — never two stacked sections for
  // one call.
  const strip = source("src/components/editorial/MetricsStrip.tsx");
  assert.equal((strip.match(/bg-brand/g) ?? []).length, 1);
});

test("6/7. MetricsStrip.tsx never imports preview-only content directly — only the already-eliminable showPresentationPreview branch in index.tsx does, preserving production leakage protection", () => {
  const strip = source("src/components/editorial/MetricsStrip.tsx");
  // Real import/code syntax only — not prose: the component's own doc
  // comments legitimately name "metrics-preview.ts" and quote "Dado em
  // validação" to explain WHY it deliberately avoids importing from it
  // (same established convention as e.g. home-narrative-abav.test.ts's
  // Playfair check). A comment-only mention ships as zero risk — comments
  // are always stripped from the built bundle — so this check is sliced to
  // the actual function body, past the props/doc comments, to test only
  // reachable code.
  assert.doesNotMatch(strip, /from ["'].\/metrics-preview/);
  const functionBody = strip.slice(strip.indexOf("export function MetricsStrip"));
  assert.doesNotMatch(functionBody, /Dado em validação/);
});

test("9. no fake numeric value was introduced for the pending preview slots — they always use the existing text label, never a digit", () => {
  const home = source("src/routes/index.tsx");
  const extraSlotsBlock = home.slice(
    home.indexOf("extraSlots={"),
    home.indexOf("/>", home.indexOf("extraSlots={")),
  );
  assert.match(extraSlotsBlock, /METRIC_PREVIEW_PENDING_LABEL/);
  assert.doesNotMatch(extraSlotsBlock, />\s*0\s*</);
  assert.equal(METRIC_PREVIEW_PENDING_LABEL, "Dado em validação");
});

// ---------------------------------------------------------------------------
// CLIENT CONTENT INTEGRATION — "MM em números" round: number formatting,
// prefix/suffix rendering and the slower counter duration. MetricCounter
// itself uses useEffect/requestAnimationFrame/useInView (real browser APIs),
// so — consistent with this file's own established technique — these are
// source-string assertions against the reachable function body, not a jsdom
// render.
// ---------------------------------------------------------------------------

test("MetricCounter formats every displayed value with Intl.NumberFormat('pt-BR'), not manual string replacement, for both the final and animated intermediate values", () => {
  const strip = source("src/components/editorial/MetricsStrip.tsx");
  assert.match(strip, /new Intl\.NumberFormat\("pt-BR"\)/);
  assert.doesNotMatch(strip, /\.replace\(\s*\/\\d/);
  const counterBody = strip.slice(strip.indexOf("function MetricCounter"));
  // The same formatter call wraps `display` (state updated every animation
  // frame in tick()), so intermediate frames are formatted identically to
  // the final value — no separate/duplicated formatting path.
  assert.match(counterBody, /ptBRNumberFormat\.format\(display\)/);
  assert.doesNotMatch(counterBody, /\{display\}/);
});

test("MetricCounter renders prefix, value and suffix as three separate spans in order, so the number alone can carry the high-impact scale", () => {
  const strip = source("src/components/editorial/MetricsStrip.tsx");
  const counterBody = strip.slice(strip.indexOf("function MetricCounter"));
  // Order preserved — prefix, then the formatted number, then suffix —
  // but each is now its own conditionally-rendered span rather than one
  // flat text run, which is what lets the number alone use the large scale.
  assert.match(
    counterBody,
    /item\.prefix \? \([\s\S]*?\{item\.prefix\}[\s\S]*?\) : null[\s\S]*?\{ptBRNumberFormat\.format\(display\)\}[\s\S]*?item\.suffix \? \([\s\S]*?\{item\.suffix\}[\s\S]*?\) : null/,
  );
  // The large/high-impact scale lands only on the number's own span — the
  // prefix/suffix spans use a substantially smaller, non-bold size, so the
  // number is the only headline-scale element.
  const valueSpanStart = counterBody.lastIndexOf(
    "<span",
    counterBody.indexOf("ptBRNumberFormat.format(display)"),
  );
  const valueSpanOpenTag = counterBody.slice(
    valueSpanStart,
    counterBody.indexOf(">", valueSpanStart) + 1,
  );
  assert.match(valueSpanOpenTag, /text-\[clamp\(1\.875rem,6vw,4\.5rem\)\] font-bold/);
  assert.doesNotMatch(
    counterBody,
    /text-\[clamp\(1\.875rem,6vw,4\.5rem\)\][^"]*"[^>]*>\s*\{item\.prefix\}/,
  );
  assert.doesNotMatch(
    counterBody,
    /text-\[clamp\(1\.875rem,6vw,4\.5rem\)\][^"]*"[^>]*>\s*\{item\.suffix\}/,
  );
});

test("MetricCounter's value row never wraps (prefix, number and suffix always stay on one line) and the mobile-only clamp floor trim doesn't touch the desktop/tablet ceiling", () => {
  const strip = source("src/components/editorial/MetricsStrip.tsx");
  const counterBody = strip.slice(strip.indexOf("function MetricCounter"));
  const rowOpenTag = counterBody.slice(
    counterBody.indexOf("<p className="),
    counterBody.indexOf(">", counterBody.indexOf("<p className=")) + 1,
  );
  assert.match(rowOpenTag, /\bflex\b/);
  assert.doesNotMatch(rowOpenTag, /flex-wrap/);
  // Only the clamp's floor moved (2.5rem -> 1.875rem); the 6vw scaling and
  // the 4.5rem ceiling — what actually renders at tablet/desktop widths —
  // are byte-for-byte unchanged.
  assert.match(counterBody, /6vw,4\.5rem\)/);
});

test("MetricCounter's counter duration is 1800ms (slower, more noticeable per client feedback), still one-time on viewport entry (product decision, matches LogoMarquee's always-animates stance)", () => {
  const strip = source("src/components/editorial/MetricsStrip.tsx");
  const counterBody = strip.slice(strip.indexOf("function MetricCounter"));
  assert.match(counterBody, /const duration = 1800;/);
  assert.doesNotMatch(counterBody, /1200/);
  assert.match(counterBody, /if \(!inView \|\| startedRef\.current\) return;/);
});

// ---------------------------------------------------------------------------
// MM EM NÚMEROS — follow-up round (Marta: "no computador os números não
// estão dinâmicos"). Investigated with real measured scroll (Playwright,
// not presumed): the counter has no opacity of its own — it's only as
// visible as the parent <Reveal>'s own ~900ms fade currently is — so an
// un-delayed count-up was already ~87% done by the time the block reached
// full opacity, leaving only the slow, nearly-static tail of the ease-out
// curve visible at full contrast. Fix: delay the start of the count by
// REVEAL_FADE_MS (900ms) in normal motion, so the whole count plays out
// against an already fully-visible block. useInView itself is untouched;
// every other Reveal consumer is unaffected (this lives entirely inside
// MetricCounter).
// ---------------------------------------------------------------------------

test("MetricCounter: normal motion delays the count start by REVEAL_FADE_MS (900ms) — matching the parent Reveal's own fade duration in styles.css — rather than starting the instant it enters the viewport", () => {
  const strip = source("src/components/editorial/MetricsStrip.tsx");
  const styles = source("src/styles.css");
  assert.match(strip, /const REVEAL_FADE_MS = 900;/);
  // The 900 isn't an arbitrary guess — it matches the real `reveal` utility
  // transition duration, so the delay is justified by the actual CSS, not a
  // second, independently-tuned number.
  assert.match(styles, /@utility reveal \{[\s\S]*?transition:\s*\n\s*opacity 900ms/);
  const counterBody = strip.slice(strip.indexOf("function MetricCounter"));
  assert.match(counterBody, /setTimeout\(startCounting, REVEAL_FADE_MS\)/);
});

test("MetricCounter: reduced motion counts immediately, with no REVEAL_FADE_MS delay — the parent Reveal's own transition is already globally zeroed, so the block is fully visible the instant this runs; delaying would show a blank/zero number against visible content", () => {
  const strip = source("src/components/editorial/MetricsStrip.tsx");
  const counterBody = strip.slice(strip.indexOf("function MetricCounter"));
  assert.match(strip, /import \{ prefersReducedMotion \} from "@\/config\/motion";/);
  const reducedBranch = counterBody.slice(
    counterBody.indexOf("if (prefersReducedMotion())"),
    counterBody.indexOf("const timeout = setTimeout"),
  );
  assert.match(reducedBranch, /startCounting\(\);/);
  assert.doesNotMatch(reducedBranch, /setTimeout/);
  // Same documented product stance as before this round: reduced motion
  // still gets the real count (never a frozen/hidden/absent number) — it
  // just isn't additionally delayed on top of that.
  assert.doesNotMatch(strip, /prefersReducedMotion\(\)\s*\?\s*0\s*:/);
});

test("MetricCounter: never a double count — startedRef still gates the whole effect (delay included), and the delayed path only ever calls requestAnimationFrame once per mount", () => {
  const strip = source("src/components/editorial/MetricsStrip.tsx");
  const counterBody = strip.slice(strip.indexOf("function MetricCounter"));
  // startedRef is set before either branch (reduced-motion or delayed) runs,
  // so a re-run of the effect (e.g. StrictMode's extra invoke) can't
  // schedule a second timeout/rAF chain.
  const beforeBranches = counterBody.slice(
    counterBody.indexOf("useEffect"),
    counterBody.indexOf("if (prefersReducedMotion())"),
  );
  assert.match(beforeBranches, /startedRef\.current = true;/);
  // Exactly one requestAnimationFrame call site (inside startCounting/tick,
  // shared by both the immediate and delayed paths) — not a duplicated
  // second animation loop for the delayed branch.
  assert.equal((counterBody.match(/requestAnimationFrame\(/g) ?? []).length, 2);
});

test("MetricCounter: cleanup clears both the setTimeout and the pending requestAnimationFrame on unmount, in every branch (reduced-motion and delayed)", () => {
  const strip = source("src/components/editorial/MetricsStrip.tsx");
  const counterBody = strip.slice(strip.indexOf("function MetricCounter"));
  // Reduced-motion branch: no timeout was ever scheduled, so cleanup is
  // just the animation frame.
  const reducedBranch = counterBody.slice(
    counterBody.indexOf("if (prefersReducedMotion())"),
    counterBody.indexOf("const timeout = setTimeout"),
  );
  assert.match(reducedBranch, /return \(\) => cancelAnimationFrame\(frame\);/);
  // Delayed branch: both the timeout AND whatever frame it may have already
  // scheduled are cleared — covers unmounting either before or after the
  // delay elapses.
  const delayedBranch = counterBody.slice(counterBody.indexOf("const timeout = setTimeout"));
  assert.match(delayedBranch, /clearTimeout\(timeout\);/);
  assert.match(delayedBranch, /cancelAnimationFrame\(frame\);/);
});

test("MetricCounter: SSR/hydration stay safe — initial render is always 0 on both server and client, the delay/count only ever runs inside the effect (post-hydration)", () => {
  const strip = source("src/components/editorial/MetricsStrip.tsx");
  const counterBody = strip.slice(strip.indexOf("function MetricCounter"));
  // The lazy-init trap: display must start as a plain 0, never computed
  // from prefersReducedMotion() (which would differ between the
  // window-less server render and the client's first hydration pass).
  assert.match(counterBody, /const \[display, setDisplay\] = useState\(0\);/);
  assert.doesNotMatch(counterBody, /useState\(\(\) => /);
  // Both the reduced-motion check and the delayed setTimeout live strictly
  // inside the effect body (post-hydration), never in the render path.
  const renderBody = counterBody.slice(
    counterBody.indexOf("return (", counterBody.indexOf("}, [inView, item.value]);")),
  );
  assert.doesNotMatch(renderBody, /prefersReducedMotion|setTimeout|REVEAL_FADE_MS/);
});
