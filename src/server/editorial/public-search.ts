import { getEditorialServices } from "./runtime/index.ts";
import { getRequestCloudflareEnv, getRequestServingOrigin } from "./runtime/request-context.ts";
import { RELEASES_ARCHIVE_PAGE_SIZE } from "./public.ts";
import type { PublicArticleItem } from "../../public-editorial/contracts.ts";
import type { PublicCaseItem } from "../../public-cases/contracts.ts";
import type { PublicOrganizationItem } from "../../public-organizations/contracts.ts";

type SearchResultItem = PublicArticleItem | PublicCaseItem | PublicOrganizationItem;

function optionalServices() {
  const env = getRequestCloudflareEnv();
  // Only an absent binding means this environment has no CMS public content.
  // A configured but broken database must surface an error, never an empty list.
  if (!env || typeof env !== "object" || !("EDITORIAL_DB" in env) || env.EDITORIAL_DB === undefined)
    return null;
  return getEditorialServices();
}

/** Full-results page size for Blog/Cases/Clientes search — Releases reuses
 * its own existing RELEASES_ARCHIVE_PAGE_SIZE instead, to stay visually
 * consistent with the non-search Releases archive pagination it shares a
 * page with. Server/boundary-owned, like RELEASES_ARCHIVE_PAGE_SIZE itself
 * — never a browser-supplied `pageSize`. Real page-by-page pagination
 * (search.ts's searchPublic*Page already pages any kind generically), never
 * a single generously-bounded list: a term matching more than one page's
 * worth of content must stay reachable, not silently cut off. */
const SEARCH_RESULTS_PAGE_SIZE = 12;

/** Hard maximum length for untrusted query input — matches the existing
 * admin content-filter `q` clamp (admin/contracts.ts's parseContentFilters)
 * rather than inventing a second convention. */
const MAX_QUERY_LENGTH = 200;

type Scope = "release" | "editorial" | "case" | "organization";

function isScope(value: string | null): value is Scope {
  return (
    value === "release" || value === "editorial" || value === "case" || value === "organization"
  );
}

function withServingOrigin<T extends { servingOrigin?: string }>(
  items: T[],
  servingOrigin: string,
): T[] {
  return items.map((item) => ({ ...item, servingOrigin }));
}

function pageSizeFor(scope: Scope) {
  if (scope === "release") return RELEASES_ARCHIVE_PAGE_SIZE;
  return SEARCH_RESULTS_PAGE_SIZE;
}

/** Header-preview search, shared by the raw HTTP endpoint below and the
 * isomorphic loaders' server branch (src/public-editorial/load.ts etc.) —
 * one read composition for both consumption modes, per the product
 * requirement ("prefer sharing one underlying search/read composition").
 * Attaches `servingOrigin` exactly like publicArticles/publicCases/
 * publicOrganizations already do, so result thumbnails resolve. */
export async function publicSearchPreview(scope: Scope, q: string): Promise<SearchResultItem[]> {
  const services = optionalServices();
  if (!services || !q.trim()) return [];
  const items: SearchResultItem[] =
    scope === "release" || scope === "editorial"
      ? await services.search.articlesPreview(scope, q)
      : scope === "case"
        ? await services.search.casesPreview(q)
        : await services.search.organizationsPreview(q);
  if (!items.length) return [];
  const servingOrigin = getRequestServingOrigin();
  if (!servingOrigin) throw new Error("Public search request origin unavailable");
  return withServingOrigin(items, servingOrigin);
}

type SearchResultPage = {
  items: SearchResultItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

/** Full-archive-results search — shared the same way as publicSearchPreview
 * above. `page` is the only caller-supplied value; `pageSize` is always
 * server-owned (pageSizeFor). */
export async function publicSearchPage(
  scope: Scope,
  q: string,
  page: number,
): Promise<SearchResultPage> {
  const pageSize = pageSizeFor(scope);
  const services = optionalServices();
  if (!services || !q.trim()) return { items: [], page: 1, pageSize, total: 0, totalPages: 0 };
  const result: SearchResultPage =
    scope === "release" || scope === "editorial"
      ? await services.search.articlesPage(scope, q, page, pageSize)
      : scope === "case"
        ? await services.search.casesPage(q, page, pageSize)
        : await services.search.organizationsPage(q, page, pageSize);
  if (!result.items.length) return result;
  const servingOrigin = getRequestServingOrigin();
  if (!servingOrigin) throw new Error("Public search request origin unavailable");
  return { ...result, items: withServingOrigin(result.items, servingOrigin) };
}

/**
 * Scoped public search — raw, anonymous GET, same non-RPC convention as
 * publicArticleResponse/publicCaseResponse/publicOrganizationResponse (see
 * those files): noindex/no-store headers, exact accepted-key-set
 * validation, try/catch -> 503 never a leaked stack.
 *
 * Two shapes, both scoped by `?scope=release|editorial|case|organization`:
 *  - Preview (HEADER PREVIEW): `?scope=...&q=...` (size 2) — up to
 *    SEARCH_PREVIEW_LIMIT (5) ranked items, `{ items }`.
 *  - Full results (ARCHIVE RESULTS): `?scope=...&q=...&page=...` (size 3,
 *    `page` must be the third key) — `{ items, page, pageSize, total,
 *    totalPages }`, same shape as the existing Releases pagination
 *    response.
 * A blank/whitespace-only `q` always returns an empty result — never the
 * full archive, never "wrong" input silently falling through to a working
 * query. `q` is hard-capped at MAX_QUERY_LENGTH before it ever reaches a
 * persistence query.
 */
export async function publicSearchResponse(request: Request) {
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
  if (request.method !== "GET")
    return new Response(null, { status: 405, headers: { ...headers, Allow: "GET" } });
  const query = new URL(request.url).searchParams;
  try {
    const scopeParam = query.get("scope");
    if (!isScope(scopeParam) || !query.has("q"))
      return Response.json({ error: "invalid" }, { status: 400, headers });
    const scope = scopeParam;
    const q = (query.get("q") ?? "").slice(0, MAX_QUERY_LENGTH);

    if (query.size === 2) {
      return Response.json({ items: await publicSearchPreview(scope, q) }, { headers });
    }

    if (query.size === 3 && query.has("page")) {
      const rawPage = Number(query.get("page"));
      const page = Number.isSafeInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
      return Response.json(await publicSearchPage(scope, q, page), { headers });
    }

    return Response.json({ error: "invalid" }, { status: 400, headers });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503, headers });
  }
}
