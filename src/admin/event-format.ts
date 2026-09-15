import { formatPartialDate } from "../lib/format.ts";
import type { EventOccurrence } from "../content/domain/archive.ts";

/** Human-readable occurrence, reusing the same partial-date formatter the
 * public Organization pages already use — never a bespoke date parser. */
export function occurrenceLabel(occurrence: EventOccurrence): string {
  const start = formatPartialDate(occurrence.start) ?? occurrence.start;
  const end = occurrence.end ? (formatPartialDate(occurrence.end) ?? occurrence.end) : undefined;
  return end ? `${start} – ${end}` : start;
}

/** A fresh occurrence for a given precision, never fabricated from the
 * current date — the create dialog starts here and the editor requires an
 * explicit start value before it can be saved. */
export function blankOccurrence(precision: EventOccurrence["precision"] = "year"): EventOccurrence {
  return { precision, start: "" };
}
