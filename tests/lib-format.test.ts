import assert from "node:assert/strict";
import { test } from "node:test";
import { formatPartialDate } from "../src/lib/format.ts";

test("a full YYYY-MM-DD value never renders as the raw ISO string", () => {
  const result = formatPartialDate("2018-10-15");
  assert.equal(result, "15 de outubro de 2018");
  assert.doesNotMatch(result ?? "", /2018-10-15/);
});

test("formatting is deterministic across repeated calls", () => {
  const first = formatPartialDate("2018-10-15");
  const second = formatPartialDate("2018-10-15");
  assert.equal(first, second);
  assert.equal(formatPartialDate("2026"), formatPartialDate("2026"));
  assert.equal(formatPartialDate("2026-03"), formatPartialDate("2026-03"));
});

test("a full date never shifts calendar day because of timezone interpretation", () => {
  // The classic off-by-one trap: new Date("2018-10-15") interpreted in a
  // negative-offset local timezone (e.g. America/Sao_Paulo, UTC-3) without
  // an explicit UTC formatter would render as "14 de outubro" instead of
  // "15". formatPartialDate must render the 15th regardless of the host
  // machine's local timezone.
  assert.equal(formatPartialDate("2018-10-15"), "15 de outubro de 2018");
  assert.equal(formatPartialDate("2018-01-01"), "01 de janeiro de 2018");
  assert.equal(formatPartialDate("2018-12-31"), "31 de dezembro de 2018");
});

test("a year-only value renders as exactly the year — never a fabricated day or month", () => {
  assert.equal(formatPartialDate("2018"), "2018");
  assert.doesNotMatch(formatPartialDate("2018") ?? "", /janeiro|\//);
});

test("a year-month value renders month + year — never a fabricated day", () => {
  assert.equal(formatPartialDate("2018-10"), "outubro de 2018");
  assert.doesNotMatch(formatPartialDate("2018-10") ?? "", /\b\d{1,2} de outubro\b/);
});

test("invalid or out-of-range input follows the existing integrity policy: undefined, never a fabricated date", () => {
  for (const invalid of [
    "",
    "not-a-date",
    "2018-13",
    "2018-02-30",
    "2018-00",
    "2018-10-00",
    "18-10-15",
    "2018/10/15",
    "2018-10-15T00:00:00Z",
  ]) {
    assert.equal(formatPartialDate(invalid), undefined, invalid);
  }
  assert.equal(formatPartialDate(undefined), undefined);
});

test("the three precisions the admin authoring field documents are all supported (AAAA, AAAA-MM, AAAA-MM-DD)", () => {
  assert.equal(formatPartialDate("1998"), "1998");
  assert.equal(formatPartialDate("1998-06"), "junho de 1998");
  assert.equal(formatPartialDate("1998-06-01"), "01 de junho de 1998");
});
