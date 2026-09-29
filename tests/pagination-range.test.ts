import assert from "node:assert/strict";
import { test } from "node:test";
import { paginationRange } from "../src/public-editorial/pagination-range.ts";

test("0 total pages returns an empty range", () => {
  assert.deepEqual(paginationRange(1, 0), []);
});

test("1 total page returns just [1]", () => {
  assert.deepEqual(paginationRange(1, 1), [1]);
});

test("2 total pages returns [1, 2] with no ellipsis", () => {
  assert.deepEqual(paginationRange(1, 2), [1, 2]);
  assert.deepEqual(paginationRange(2, 2), [1, 2]);
});

test("5 total pages (below the ellipsis threshold) always shows every page", () => {
  for (let page = 1; page <= 5; page++) {
    assert.deepEqual(paginationRange(page, 5), [1, 2, 3, 4, 5]);
  }
});

test("32 total pages, first page: no left ellipsis, right ellipsis present", () => {
  assert.deepEqual(paginationRange(1, 32), [1, 2, 3, 4, 5, "ellipsis", 32]);
});

test("32 total pages, second page: still no left ellipsis (siblings would touch page 1)", () => {
  assert.deepEqual(paginationRange(2, 32), [1, 2, 3, 4, 5, "ellipsis", 32]);
});

test("32 total pages, middle page (15): both ellipses present, exact window around current", () => {
  assert.deepEqual(paginationRange(15, 32), [1, "ellipsis", 14, 15, 16, "ellipsis", 32]);
});

test("32 total pages, penultimate page (31): no right ellipsis (siblings would touch the last page)", () => {
  assert.deepEqual(paginationRange(31, 32), [1, "ellipsis", 28, 29, 30, 31, 32]);
});

test("32 total pages, final page: no right ellipsis, left ellipsis present", () => {
  assert.deepEqual(paginationRange(32, 32), [1, "ellipsis", 28, 29, 30, 31, 32]);
});

test("never renders two consecutive ellipses, and every ellipsis is bounded by distinct numbers", () => {
  for (let page = 1; page <= 32; page++) {
    const items = paginationRange(page, 32);
    for (let i = 0; i < items.length - 1; i++) {
      if (items[i] === "ellipsis") assert.notEqual(items[i + 1], "ellipsis");
    }
  }
});

test("an ellipsis never sits directly next to the single number it would represent", () => {
  for (let page = 1; page <= 32; page++) {
    const items = paginationRange(page, 32);
    for (let i = 0; i < items.length; i++) {
      if (items[i] !== "ellipsis") continue;
      const prev = items[i - 1];
      const next = items[i + 1];
      if (typeof prev === "number" && typeof next === "number") {
        assert.ok(next - prev > 2, `ellipsis between ${prev} and ${next} represents only one page`);
      }
    }
  }
});

test("the current page is always included in the range for any page/totalPages combination", () => {
  for (let totalPages = 1; totalPages <= 40; totalPages++) {
    for (let page = 1; page <= totalPages; page++) {
      const items = paginationRange(page, totalPages);
      assert.ok(items.includes(page), `page ${page} of ${totalPages} missing from ${JSON.stringify(items)}`);
    }
  }
});

test("page 1 and totalPages are always present when totalPages > 0", () => {
  for (let totalPages = 1; totalPages <= 40; totalPages++) {
    for (let page = 1; page <= totalPages; page++) {
      const items = paginationRange(page, totalPages);
      assert.ok(items.includes(1));
      assert.ok(items.includes(totalPages));
    }
  }
});

test("out-of-range page input is clamped rather than producing an invalid range", () => {
  assert.deepEqual(paginationRange(0, 5), paginationRange(1, 5));
  assert.deepEqual(paginationRange(999, 5), paginationRange(5, 5));
});

test("siblingCount 0 (mobile-tightened window) still always includes first, current, and last", () => {
  const items = paginationRange(15, 32, 0);
  assert.deepEqual(items, [1, "ellipsis", 15, "ellipsis", 32]);
});
