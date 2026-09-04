/**
 * The one indexing policy for the whole site. No route component decides
 * this ad hoc — every route's `head()` sources its robots directive from
 * here, so the decision is legible in one place and can't drift silently.
 *
 * - PUBLIC_INDEXABLE — substantive, approved public content. `index, follow`.
 * - PUBLIC_NOINDEX   — publicly reachable but thin/transitional (a chapter
 *   placeholder, an unauthorized production section). `noindex, follow`:
 *   still crawlable so link equity flows and the meta tag itself can be
 *   seen, just excluded from the index.
 * - REVIEW_NOINDEX   — development/review-only surfaces that must never
 *   compete with the eventual public URL. `noindex, nofollow, noarchive`.
 * - NOT_AVAILABLE    — must not exist in production; resolved as a real
 *   404, not a robots directive.
 *
 * robots.txt is deliberately not used to hide REVIEW_NOINDEX/NOT_AVAILABLE
 * content: a Disallow would stop crawlers from ever reading the page-level
 * noindex tag, and review routes are already environment-gated (DEV-only)
 * or 404 in production, so there is nothing public left for robots.txt to
 * additionally hide.
 */
export type Indexability = "PUBLIC_INDEXABLE" | "PUBLIC_NOINDEX" | "REVIEW_NOINDEX";

const ROBOTS_CONTENT: Record<Indexability, string> = {
  PUBLIC_INDEXABLE: "index, follow, max-image-preview:large",
  PUBLIC_NOINDEX: "noindex, follow",
  REVIEW_NOINDEX: "noindex, nofollow, noarchive",
};

export function robotsContent(indexability: Indexability): string {
  return ROBOTS_CONTENT[indexability];
}

export function isSitemapEligible(indexability: Indexability): boolean {
  return indexability === "PUBLIC_INDEXABLE";
}
