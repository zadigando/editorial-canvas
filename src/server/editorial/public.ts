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

/** Ordinary anonymous GET for client-side navigation. SSR calls the same read
 * composition directly; neither path uses protected /_serverFn RPC. */
export async function publicArticleResponse(request: Request) {
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
  if (request.method !== "GET")
    return new Response(null, { status: 405, headers: { ...headers, Allow: "GET" } });
  const query = new URL(request.url).searchParams;
  if (query.size !== 1) return Response.json({ error: "invalid" }, { status: 400, headers });
  try {
    if (query.has("path")) {
      const article = await publicArticle(query.get("path")!);
      return Response.json(article, { status: article ? 200 : 404, headers });
    }
    const kind = query.get("kind");
    if (kind !== "release" && kind !== "editorial")
      return Response.json({ error: "invalid" }, { status: 400, headers });
    return Response.json(await publicArticles(kind), { headers });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503, headers });
  }
}
