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

test("MetricCounter's counter duration is 1800ms (slower, more noticeable per client feedback), still one-time on viewport entry, and now always animates regardless of reduced-motion (product decision, matches LogoMarquee)", () => {
  const strip = source("src/components/editorial/MetricsStrip.tsx");
  const counterBody = strip.slice(strip.indexOf("function MetricCounter"));
  assert.match(counterBody, /const duration = 1800;/);
  assert.doesNotMatch(counterBody, /1200/);
  // Reduced-motion follow-up (Marcel): the bypass that resolved straight to
  // the final value is gone — MetricCounter always runs its count-up now,
  // the same exception already applied to LogoMarquee. The unused
  // `prefersReducedMotion` import was removed along with it. The effect
  // remains gated by startedRef so it only ever runs once per mount.
  assert.doesNotMatch(counterBody, /prefersReducedMotion/);
  assert.doesNotMatch(strip, /import \{ prefersReducedMotion \}/);
  assert.match(counterBody, /if \(!inView \|\| startedRef\.current\) return;/);
});
