import { composePublicHome } from "../../public-home/compose.ts";
import { EMPTY_PUBLIC_HOME_PROJECTION } from "../../public-home/contracts.ts";
import { HOME_ARTICLES_LIMIT } from "../../public-home/contracts.ts";
import { getEditorialServices } from "./runtime/index.ts";
import { getRequestCloudflareEnv, getRequestServingOrigin } from "./runtime/request-context.ts";

export async function publicHome() {
  const env = getRequestCloudflareEnv();
  if (!env || typeof env !== "object" || !("EDITORIAL_DB" in env) || env.EDITORIAL_DB === undefined)
    return EMPTY_PUBLIC_HOME_PROJECTION;
  const services = getEditorialServices();
  const [organizations, cases, articles] = await Promise.all([
    services.organizations.public.list(),
    // Explicit Home Case curation, not the broader public Case collection
    // — "published" and "selected for Home" are different concepts (see
    // public-home/compose.ts's comment on this). Already ordered and
    // bounded to HOME_CASES_LIMIT by construction (the curation table),
    // and already excludes anything withdrawn.
    services.cases.public.homeCurated(),
    services.publicArticles.listRecent(HOME_ARTICLES_LIMIT),
  ]);
  const servingOrigin = getRequestServingOrigin();
  if (!servingOrigin) {
    if (organizations.length || cases.length || articles.length)
      throw new Error("Public Home request origin unavailable");
    return EMPTY_PUBLIC_HOME_PROJECTION;
  }
  const withOrigin = <T extends object>(item: T) => ({ ...item, servingOrigin });
  return composePublicHome({
    organizations: organizations.map(withOrigin),
    cases: cases.map(withOrigin),
    articles: articles.map(withOrigin),
  });
}

export async function publicHomeResponse(request: Request) {
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
  if (request.method !== "GET")
    return new Response(null, { status: 405, headers: { ...headers, Allow: "GET" } });
  if (new URL(request.url).search) {
    return Response.json({ error: "invalid" }, { status: 400, headers });
  }
  try {
    return Response.json(await publicHome(), { headers });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503, headers });
  }
}
