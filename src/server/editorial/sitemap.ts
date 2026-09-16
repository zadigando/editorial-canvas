import { absoluteUrl } from "../../seo/site.ts";
import { buildSitemapXml, sitemapUrls } from "../../seo/sitemap.ts";
import { getEditorialServices } from "./runtime/index.ts";
import { getRequestCloudflareEnv } from "./runtime/request-context.ts";

/**
 * Same "missing binding vs. broken binding" distinction `public.ts`'s
 * `optionalServices()` already establishes, duplicated here (not imported)
 * because it is pure infrastructure-detection with no Article-specific
 * meaning — only an ABSENT EDITORIAL_DB means "no CMS content in this
 * environment," never an error. A configured-but-broken binding must
 * surface as a real failure below, never a silently incomplete sitemap.
 */
function optionalServices() {
  const env = getRequestCloudflareEnv();
  if (!env || typeof env !== "object" || !("EDITORIAL_DB" in env) || env.EDITORIAL_DB === undefined)
    return null;
  return getEditorialServices();
}

/**
 * Every currently publicly-deliverable CMS-backed detail URL, in the
 * deterministic group order the task specifies (Organizations, Cases,
 * Releases, editorial Articles, Events), each group internally sorted by
 * path. Reuses only the dedicated, unbounded sitemap projections (never the
 * PUBLIC_LIST_LIMIT/PUBLIC_CASE_LIST_LIMIT/PUBLIC_ORGANIZATION_LIST_LIMIT/
 * PUBLIC_EVENT_LIST_LIMIT browsable-archive queries), so this is never
 * capped by a UI page size.
 *
 * `Promise.all` is deliberate: if ANY of the five lookups throws (a
 * configured-but-broken D1 binding, corrupt persisted data, etc.), the
 * whole call rejects rather than silently returning a partial sitemap —
 * a partial "200 OK" here would tell search engines the missing URLs
 * genuinely don't exist, which is worse than a loud failure.
 *
 * Every archive here — Organizations, Cases, Releases, editorial Articles,
 * Events — is data-aware: the archive route itself (/clientes, /cases,
 * /releases, /blog, /eventos) is included alongside its detail paths only
 * when at least one item of that kind is currently published, matching
 * each archive's own *ArchiveHead()/publicArchiveHead() indexability rule.
 * An empty inventory contributes nothing here at all — never an archive
 * URL search engines would find empty.
 */
async function dynamicUrls(): Promise<string[]> {
  const services = optionalServices();
  if (!services) return [];
  const [organizations, cases, releases, blog, events] = await Promise.all([
    services.organizations.public.listAllPaths(),
    services.cases.public.listAllPaths(),
    services.publicArticles.listAllPaths("release"),
    services.publicArticles.listAllPaths("editorial"),
    services.events.public.listAllPaths(),
  ]);
  const organizationPaths = organizations.length ? ["/clientes", ...organizations] : [];
  const casePaths = cases.length ? ["/cases", ...cases] : [];
  const releasePaths = releases.length ? ["/releases", ...releases] : [];
  const blogPaths = blog.length ? ["/blog", ...blog] : [];
  const eventPaths = events.length ? ["/eventos", ...events] : [];
  return [...organizationPaths, ...casePaths, ...releasePaths, ...blogPaths, ...eventPaths].map(
    (path) => absoluteUrl(path),
  );
}

/**
 * GET /sitemap.xml — the one authoritative sitemap response. Dispatched
 * directly from src/server.ts ahead of the SSR handler, the same raw-route
 * pattern already used for /api/public-articles and /media/:mediaId; there
 * is no checked-in public/sitemap.xml anymore (a static file at that exact
 * path would otherwise be served by Cloudflare's Assets binding without
 * ever reaching this handler — confirmed against the build's own generated
 * wrangler.json, which has no `run_worker_first`).
 *
 * Cache-Control: no-store, matching this codebase's existing, explicitly
 * documented policy for anything reflecting live publication state
 * ("Public editorial responses use no-store to avoid serving withdrawn
 * content from HTTP caches" — src/server/editorial/README.md): the sitemap
 * changes the moment content is published/withdrawn/restored, so it must
 * never be served stale from an intermediate cache. No X-Robots-Tag is set
 * — a sitemap file is not itself a page to index or deindex.
 */
export async function sitemapResponse(request: Request): Promise<Response> {
  const headers = { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "no-store" };
  if (request.method !== "GET" && request.method !== "HEAD")
    return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, HEAD" } });
  try {
    const urls = [...sitemapUrls(), ...(await dynamicUrls())];
    const body = request.method === "HEAD" ? null : buildSitemapXml(urls);
    return new Response(body, { status: 200, headers });
  } catch {
    // Never leak raw DB/runtime diagnostics; never fall back to a
    // stable-routes-only "200 OK" that would misrepresent a real failure
    // as a complete, successful sitemap.
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
