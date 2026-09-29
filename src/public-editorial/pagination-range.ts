/** A page number, or a non-interactive gap between two shown ranges. */
export type PaginationRangeItem = number | "ellipsis";

/** Deterministic, pure: always includes page 1 and totalPages, the current
 * page, and up to `siblingCount` pages on either side of it — collapsing
 * any omitted run into a single "ellipsis" token. Never returns more than
 * one consecutive ellipsis, and never returns an ellipsis adjacent to the
 * number it would have stood in for (i.e. never "1, ellipsis, 2").
 *
 * `totalPages <= 0` returns an empty array — callers that already guard on
 * `totalPages <= 1` before rendering pagination at all still get a safe,
 * defined result here rather than needing a second check. */
export function paginationRange(
  page: number,
  totalPages: number,
  siblingCount = 1,
): PaginationRangeItem[] {
  if (totalPages <= 0) return [];
  const clampedPage = Math.min(Math.max(page, 1), totalPages);
  const totalNumbersShownWithoutEllipsis = siblingCount * 2 + 5; // first + last + current + 2*siblings + slack
  if (totalPages <= totalNumbersShownWithoutEllipsis) {
    return range(1, totalPages);
  }

  const leftSibling = Math.max(clampedPage - siblingCount, 1);
  const rightSibling = Math.min(clampedPage + siblingCount, totalPages);
  const showLeftEllipsis = leftSibling > 2;
  const showRightEllipsis = rightSibling < totalPages - 2;

  if (!showLeftEllipsis && showRightEllipsis) {
    const leftItemCount = 3 + siblingCount * 2;
    return closeSingleGaps([...range(1, leftItemCount), "ellipsis", totalPages]);
  }
  if (showLeftEllipsis && !showRightEllipsis) {
    const rightItemCount = 3 + siblingCount * 2;
    return closeSingleGaps([1, "ellipsis", ...range(totalPages - rightItemCount + 1, totalPages)]);
  }
  return closeSingleGaps([1, "ellipsis", ...range(leftSibling, rightSibling), "ellipsis", totalPages]);
}

function range(start: number, end: number): number[] {
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}

/** An ellipsis that only ever stood for exactly one hidden page number is
 * worse than just showing that number — replace it in place. This can only
 * ever affect at most one page's worth of gap on each side (the boundary
 * conditions above already guarantee any larger gap stays a real ellipsis). */
function closeSingleGaps(items: PaginationRangeItem[]): PaginationRangeItem[] {
  return items.map((item, i) => {
    if (item !== "ellipsis") return item;
    const prev = items[i - 1];
    const next = items[i + 1];
    if (typeof prev === "number" && typeof next === "number" && next - prev === 2) return prev + 1;
    return item;
  });
}
