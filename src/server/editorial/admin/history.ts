import type { DraftView } from "../../../admin/contracts.ts";
import type { PublicationEvent, PublishedArticlePointer } from "../persistence/publication.ts";

/** Audit IDs are commit order. Wall clocks and UUID ordering never assign labels. */
export function publicationHistory(
  events: PublicationEvent[],
  head: PublishedArticlePointer | null,
): NonNullable<DraftView["history"]> {
  const versions = new Map<string, number>();
  let withdrawn = false;
  let published = false;
  return [...events]
    .sort((a, b) => a.sequence - b.sequence)
    .map((event) => {
      if (event.operation === "publish" && event.revisionId && !versions.has(event.revisionId))
        versions.set(event.revisionId, versions.size + 1);
      const action =
        event.operation === "withdraw"
          ? "withdrawn"
          : withdrawn
            ? "republished"
            : published
              ? "updated"
              : "published";
      withdrawn = event.operation === "withdraw";
      if (!withdrawn) published = true;
      return {
        action,
        at: event.occurredAt,
        version: event.revisionId ? (versions.get(event.revisionId) ?? null) : null,
        current:
          event.operation === "publish" &&
          !!head &&
          head.revisionId === event.revisionId &&
          !events.some(
            (later) =>
              later.sequence > event.sequence &&
              later.operation === "publish" &&
              later.revisionId === event.revisionId,
          ),
      };
    });
}
