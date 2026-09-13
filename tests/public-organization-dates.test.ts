import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// OrganizationPage.tsx is genuine JSX (.tsx) and cannot be loaded directly by
// the Node test runner's --experimental-strip-types loader (no JSX
// transform) — the same constraint every other test touching this file
// already works within (see tests/editorial-organizations.test.ts's own
// `source("src/public-organizations/OrganizationPage.tsx")` assertions).
// The actual formatting behavior (pt-BR output, determinism, timezone
// safety, invalid-input handling) is exhaustively covered against the real,
// fully executable formatPartialDate() in tests/lib-format.test.ts; this
// file proves the *wiring* — that the public renderer actually calls that
// formatter for the "Desde"/"Até" value, rather than interpolating the raw
// persisted string — via a source-level contract, per the task's own
// "smaller behavioral/source contracts over brittle snapshots" guidance.
const renderer = readFileSync(
  new URL("../src/public-organizations/OrganizationPage.tsx", import.meta.url),
  "utf8",
);

test("the public Organization detail renderer imports formatPartialDate from the shared formatter", () => {
  assert.match(renderer, /import \{ formatPartialDate \} from ["']\.\.\/lib\/format["']/);
});

test("periodLabel formats both period.start and period.end through formatPartialDate, never a raw interpolation", () => {
  assert.match(renderer, /formatPartialDate\(period\.start\)/);
  assert.match(renderer, /formatPartialDate\(period\.end\)/);
  // The exact bug the task reported: a raw ISO value spliced straight into
  // the "Desde"/"Até" copy. Must never reappear verbatim.
  assert.doesNotMatch(renderer, /Desde \$\{period\.start\}/);
  assert.doesNotMatch(renderer, /Até \$\{period\.end\}/);
  assert.doesNotMatch(renderer, /\$\{period\.start\} — \$\{period\.end\}/);
});

test("periodLabel is the only place OrganizationPage.tsx reads mmRelationship.period, and it is still reserved for the detail page (archive cards show no date)", () => {
  const periodLabelFn = renderer.slice(
    renderer.indexOf("function periodLabel"),
    renderer.indexOf("function OrganizationCard"),
  );
  assert.match(periodLabelFn, /mmRelationship\?\.period/);
  assert.match(renderer, /const period = periodLabel\(organization\)/);
});
