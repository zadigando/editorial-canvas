/**
 * Single source of truth for which STABLE routes exist and what their
 * indexability policy is. `/sitemap.xml` is served dynamically at runtime
 * (src/server/editorial/sitemap.ts) by combining `sitemapUrls()` below with
 * every currently publicly-deliverable CMS-backed detail URL (Organizations,
 * Cases, Releases, editorial Articles) — there is no checked-in static
 * projection of this file anymore; a static asset at `public/sitemap.xml`
 * would be served by Cloudflare's Assets binding without ever reaching the
 * Worker (confirmed against this repo's own generated wrangler.json, which
 * has no `run_worker_first`), silently shadowing the dynamic result.
 *
 * DEV-only review routes (/releases/$slug fixtures) are intentionally
 * absent: they are REVIEW_NOINDEX and 404 in production, so they were
 * never eligible and are not "excluded" so much as never candidates.
 *
 * Stable archive routes belong here. Individual CMS-backed Organization/
 * Case/Article URLs remain dynamic and must come from publication-approved
 * data rather than being hand-appended to this list.
 */
import { absoluteUrl } from "./site.ts";
import { isSitemapEligible, type Indexability } from "./indexability.ts";

export type SitemapRoute = { path: string; indexability: Indexability };

// /eventos is deliberately NOT a stable entry here: unlike every other
// route above, its indexability is data-aware — it becomes eligible only
// once at least one Event is currently published (src/public-events/seo.ts's
// eventArchiveHead). The runtime sitemap composer (server/editorial/
// sitemap.ts) adds it to the dynamic URL list under that same rule instead
// of it being unconditionally (non-)listed here.
export const SITE_ROUTES: readonly SitemapRoute[] = [
  { path: "/", indexability: "PUBLIC_INDEXABLE" },
  { path: "/quem-somos", indexability: "PUBLIC_INDEXABLE" },
  { path: "/clientes", indexability: "PUBLIC_INDEXABLE" },
  { path: "/cases", indexability: "PUBLIC_INDEXABLE" },
  { path: "/releases", indexability: "PUBLIC_INDEXABLE" },
  { path: "/blog", indexability: "PUBLIC_INDEXABLE" },
];

export function sitemapUrls(): string[] {
  return SITE_ROUTES.filter((route) => isSitemapEligible(route.indexability)).map((route) =>
    absoluteUrl(route.path),
  );
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Serializes a list of absolute URLs into sitemap XML. Defaults to the
 * stable routes alone (`sitemapUrls()`) so every existing caller — the
 * test suite included — keeps working unchanged; the runtime `/sitemap.xml`
 * handler passes the combined stable + dynamic list explicitly. No
 * `lastmod`/`changefreq`/`priority` is ever emitted: this repository has no
 * authoritative public timestamp it would be honest to attach here.
 */
export function buildSitemapXml(urls: readonly string[] = sitemapUrls()): string {
  const items = urls.map((url) => `  <url>\n    <loc>${escapeXml(url)}</loc>\n  </url>`).join("\n");
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items}\n</urlset>\n`
  );
}
