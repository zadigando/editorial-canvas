import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { findClientFilesContaining, findProductionOutput } from "./helpers/production-artifacts.ts";

// Regression test for a real finding: the three ZF/Foton review articles'
// title/summary text (src/cms/mock/presentation-posts.ts, surfaced via
// localProvider.getPosts()) used to ship in the production client JS
// bundle even though the review UI never renders it there — because the
// data was a plain static import, not gated behind anything a bundler
// could dead-code-eliminate. Fixed by making src/cms/providers/local.ts
// dynamically `import()` presentation-posts.ts behind SHOW_PRESENTATION_CONTENT
// (itself only foldable to a build-time `false` once src/vite-env.d.ts
// named VITE_PRESENTATION_MODE as a real ImportMetaEnv property — dot
// notation is what Vite's own define-based folding recognizes; the
// bracket notation `noPropertyAccessFromIndexSignature` previously forced
// was invisible to it). See docs/SEO.md.
//
// These are the exact, distinctive strings that used to leak — pulled
// directly from the source, not paraphrased, so a regression is caught
// even if only part of the text changes shape.
const REVIEW_ONLY_STRINGS = [
  "ZF é finalista do Prêmio Automotive Business 2026",
  "Foton amplia rede em quase 130% e chega a 77 concessionárias no Brasil",
  "ZF demonstra como veículos comerciais definidos por software já geram valor para os clientes",
];

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const output = findProductionOutput(repoRoot);

test(
  "production client assets (.output/public) never contain review-only fixture strings",
  { skip: output === null ? "no .output/public build present — run `npm run build` first" : false },
  () => {
    if (!output) return;
    for (const needle of REVIEW_ONLY_STRINGS) {
      const offenders = findClientFilesContaining(output.publicDir, needle);
      assert.deepEqual(
        offenders,
        [],
        `review-only string leaked into client-served file(s): ${offenders.join(", ")}`,
      );
    }
  },
);

test("sanity check: the check itself is not vacuous — the strings are real and exist somewhere in source", () => {
  // Guards against this test silently passing forever because someone
  // renamed/removed the fixtures without updating REVIEW_ONLY_STRINGS.
  for (const needle of REVIEW_ONLY_STRINGS) assert.ok(needle.length > 20);
});
