import type { EventOccurrence } from "./domain/archive.ts";

/**
 * Deterministic ordering for the public Event archive: most recent/future
 * occurrence first. `start` is always one of "YYYY", "YYYY-MM" or
 * "YYYY-MM-DD" (see eventOccurrenceSchema) — these forms compare correctly
 * as plain strings for the same precision, and a shorter (less precise)
 * prefix always sorts before a longer string that starts with it, which is
 * an acceptable, non-invented tiebreak (never coerces "2026" into a day).
 * `path` is the final stable key so ties never reorder between renders.
 */
export function compareEventOccurrence(
  a: { occurrence: EventOccurrence; path: string },
  b: { occurrence: EventOccurrence; path: string },
): number {
  if (a.occurrence.start !== b.occurrence.start)
    return a.occurrence.start > b.occurrence.start ? -1 : 1;
  const aEnd = a.occurrence.end ?? "";
  const bEnd = b.occurrence.end ?? "";
  if (aEnd !== bEnd) return aEnd > bEnd ? -1 : 1;
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}
