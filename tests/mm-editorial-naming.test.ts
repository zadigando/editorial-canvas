import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// Mirrors the stripComments() convention already established in
// tests/home-abav-closure.test.ts: code comments legitimately discuss the
// company by shorthand (design rationale, audit trails) without that being
// user-visible copy — only live code (JSX/string literals) is checked here.
function stripComments(src: string) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

// "AAAA-MM"/"YYYY-MM"(-DD) are partial-date format hints (see
// src/lib/format.ts's formatPartialDate) — "MM" there is a month token,
// never the company. Strip these before scanning so they can never produce
// a false positive.
function withoutDateFormatTokens(code: string) {
  return code.replace(/[AY]{4}-MM(-DD)?/g, "");
}

/**
 * Client-confirmed rule (Mauro): whenever the company is mentioned in
 * user-visible copy, it must always read "MM Editorial", never bare "MM".
 * This is a targeted inventory of the files known to carry that copy —
 * exactly the files this task's sweep touched — rather than a blind
 * whole-tree regex, which would false-positive on technical identifiers
 * (mmeditorial.com.br, @mmeditorial, env vars, code symbols, date-format
 * hints, etc.) that must never be rewritten.
 */
const COPY_BEARING_FILES = [
  "src/routes/index.tsx",
  "src/routes/quem-somos.tsx",
  "src/config/site.ts",
  "src/components/admin/BodyEditor.tsx",
  "src/components/admin/CaseEditor.tsx",
  "src/components/admin/CoverEditor.tsx",
  "src/components/admin/OrganizationEditor.tsx",
  "src/components/admin/OrganizationList.tsx",
  "src/components/admin/OrganizationLogoEditor.tsx",
  "src/components/editorial/BackstageReel.tsx",
  "src/components/editorial/CasesCuration.tsx",
  "src/components/editorial/HomeCommercialProof.tsx",
  "src/cms/mock/home-proof.ts",
  "src/server/editorial/admin/operations.ts",
];

test('company shorthand "MM" never appears alone in known copy-bearing files — must always read "MM Editorial"', () => {
  for (const path of COPY_BEARING_FILES) {
    const code = withoutDateFormatTokens(stripComments(source(path)));
    const offenders = code.match(/(^|[^A-Za-z])MM(?! Editorial)(?![A-Za-z])/g) ?? [];
    assert.deepEqual(
      offenders,
      [],
      `${path} contains "MM" not followed by "Editorial": ${JSON.stringify(offenders)}`,
    );
  }
});

test("sanity check: the guard above is not vacuous — it actually catches bare shorthand", () => {
  const code = 'const label = "Fale com a MM.";';
  const offenders = code.match(/(^|[^A-Za-z])MM(?! Editorial)(?![A-Za-z])/g) ?? [];
  assert.equal(offenders.length, 1);
});

test("sanity check: the guard never flags technical identifiers or the correct full name", () => {
  const safe = [
    'const url = "https://mmeditorial.com.br/";',
    'const handle = "@mmeditorial";',
    'const wa = "https://wa.me/5511993693707";',
    'const label = "Fale com a MM Editorial.";',
    "/** (AAAA, AAAA-MM ou AAAA-MM-DD) */",
  ].join("\n");
  const code = withoutDateFormatTokens(stripComments(safe));
  const offenders = code.match(/(^|[^A-Za-z])MM(?! Editorial)(?![A-Za-z])/g) ?? [];
  assert.deepEqual(offenders, []);
});
