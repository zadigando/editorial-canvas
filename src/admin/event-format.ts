import type { EventOccurrence } from "../content/domain/archive.ts";

/** occurrenceLabel() now lives in ../lib/format.ts (shared, not Admin-only —
 * the public Event archive/detail pages need it too). Re-exported here so
 * existing Admin imports keep working without churn. */
export { occurrenceLabel } from "../lib/format.ts";

/** A fresh occurrence for a given precision, never fabricated from the
 * current date — the create dialog starts here and the editor requires an
 * explicit start value before it can be saved. */
export function blankOccurrence(precision: EventOccurrence["precision"] = "year"): EventOccurrence {
  return { precision, start: "" };
}
