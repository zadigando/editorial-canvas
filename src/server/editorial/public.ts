import { getEditorialServices } from "./runtime/index.ts";
import { getRequestCloudflareEnv, getRequestServingOrigin } from "./runtime/request-context.ts";

function optionalServices() {
  const env = getRequestCloudflareEnv();
  // Only an absent binding means this environment has no CMS public content.
  // A configured but broken database must surface an error, never an empty list.
  if (!env || typeof env !== "object" || !("EDITORIAL_DB" in env) || env.EDITORIAL_DB === undefined)
    return null;
  return getEditorialServices();
}
export async function publicArticle(path: string) {
  if (!/^\/(releases|blog)\/[a-z0-9-]+\/?$/.test(path)) return null;
  const article = (await optionalServices()?.publicArticles.get(path)) ?? null;
  if (!article) return null;
  const servingOrigin = getRequestServingOrigin();
  if (!servingOrigin) throw new Error("Public Article request origin unavailable");
  return {
    ...article,
    servingOrigin,
    relatedCases: article.relatedCases.map((item) => ({ ...item, servingOrigin })),
  };
}
export async function publicArticles(kind: "release" | "editorial") {
  const items = (await optionalServices()?.publicArticles.list(kind)) ?? [];
  if (!items.length) return [];
  const servingOrigin = getRequestServingOrigin();
  if (!servingOrigin) throw new Error("Public Article request origin unavailable");
  return items.map((item) => ({ ...item, servingOrigin }));
}

/** The Releases archive's fixed page size. Server/boundary-owned — this
 * value never comes from browser input (no `pageSize` query param exists at
 * all), and the archive UI never chooses it dynamically by viewport. Blog is
 * untouched by this in the current slice: only the Releases route calls
 * `publicArticlesPage`, via `?kind=release&page=N`. */
export const RELEASES_ARCHIVE_PAGE_SIZE = 6;

export async function publicArticlesPage(kind: "release" | "editorial", page: number) {
  const services = optionalServices();
  if (!services)
    return { items: [], page: 1, pageSize: RELEASES_ARCHIVE_PAGE_SIZE, total: 0, totalPages: 0 };
  const result = await services.publicArticles.listPage(kind, page, RELEASES_ARCHIVE_PAGE_SIZE);
  if (!result.items.length) return result;
  const servingOrigin = getRequestServingOrigin();
  if (!servingOrigin) throw new Error("Public Article request origin unavailable");
  return { ...result, items: result.items.map((item) => ({ ...item, servingOrigin })) };
}

/** Ordinary anonymous GET for client-side navigation. SSR calls the same read
 * composition directly; neither path uses protected /_serverFn RPC. */
export async function publicArticleResponse(request: Request) {
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
  if (request.method !== "GET")
    return new Response(null, { status: 405, headers: { ...headers, Allow: "GET" } });
  const query = new URL(request.url).searchParams;
  try {
    // `?path=...` never combines with anything else — a detail fetch has no
    // notion of a page.
    if (query.has("path")) {
      if (query.size !== 1) return Response.json({ error: "invalid" }, { status: 400, headers });
      const article = await publicArticle(query.get("path")!);
      return Response.json(article, { status: article ? 200 : 404, headers });
    }
    const kind = query.get("kind");
    if (kind !== "release" && kind !== "editorial")
      return Response.json({ error: "invalid" }, { status: 400, headers });
    // `?kind=...` alone (size 1) is the existing full bounded list — exactly
    // what Blog still uses, byte-for-byte unchanged.
    if (query.size === 1) return Response.json(await publicArticles(kind), { headers });
    // `?kind=...&page=...` together (size 2, and `page` must be that second
    // key — not some other/unknown parameter) is the new paginated archive
    // read. `pageSize` is never an accepted key at all, so it can never
    // arrive as browser input here — the boundary owns RELEASES_ARCHIVE_PAGE_SIZE.
    if (query.size === 2 && query.has("page")) {
      const rawPage = Number(query.get("page"));
      const page = Number.isSafeInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
      return Response.json(await publicArticlesPage(kind, page), { headers });
    }
    return Response.json({ error: "invalid" }, { status: 400, headers });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503, headers });
  }
}
