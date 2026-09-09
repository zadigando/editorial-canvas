import type { ReleasesReviewViewModel } from "./registry.ts";
/** D1 owns live delivery. Non-colliding review entries retain their order. */
export function deduplicateReview(
  releases: ReleasesReviewViewModel,
  published: readonly { path: string }[],
): ReleasesReviewViewModel | null {
  const normalize = (path: string) => path.replace(/\/$/, "");
  const occupied = new Set(published.map((item) => normalize(item.path)));
  const remaining = [releases.lead, ...releases.secondary].filter((item) => {
    const key = normalize(item.href);
    if (occupied.has(key)) return false;
    occupied.add(key);
    return true;
  });
  const [lead, ...secondary] = remaining;
  return lead ? { lead, secondary } : null;
}
