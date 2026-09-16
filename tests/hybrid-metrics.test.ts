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
// HYBRID METRICS — once "30+ anos de experiência" became the first real,
// client-confirmed SiteMetric, the old binary (real metrics only, or full
// preview only, never both) made the other three preview categories vanish
// from presentation review entirely. These tests protect the hybrid
// architecture that restores them alongside the real value, without
// duplicating "Anos de experiência" and without leaking preview text into
// production. Source-string assertions are this codebase's established
// technique (see visual-closure.test.ts, presentation-integrity.test.ts) —
// remainingPreviewCategories itself is pure logic, imported and exercised
// directly, the same convention metrics-preview.ts already documents.
// ---------------------------------------------------------------------------

test("1/8. the 30+ metric remains the real, approved SiteMetric — unchanged by this round", () => {
  assert.equal(mockSiteMetrics.length, 1);
  const metric = mockSiteMetrics[0];
  assert.equal(metric.id, "mm-experience-years");
  assert.equal(metric.value, 30);
  assert.equal(metric.suffix, "+");
  assert.equal(metric.label, "anos de experiência em comunicação");
  assert.equal(metric.status, "published");
  assert.equal(metric.publicationApproved, true);
});

test("3/4. remainingPreviewCategories excludes 'Anos de experiência' (filled by the real 30+ metric) and returns exactly the other three, in order", () => {
  const remaining = remainingPreviewCategories(mockSiteMetrics);
  assert.deepEqual(remaining, ["Clientes atendidos", "Histórias publicadas", "Setores atendidos"]);
  assert.ok(!remaining.includes("Anos de experiência"));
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
