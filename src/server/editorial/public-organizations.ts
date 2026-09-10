import { getEditorialServices } from "./runtime/index.ts";
import { getRequestCloudflareEnv, getRequestServingOrigin } from "./runtime/request-context.ts";

function optionalServices() {
  const env = getRequestCloudflareEnv();
  if (!env || typeof env !== "object" || !("EDITORIAL_DB" in env) || env.EDITORIAL_DB === undefined)
    return null;
  return getEditorialServices();
}

function origin() {
  const value = getRequestServingOrigin();
  if (!value) throw new Error("Public Organization request origin unavailable");
  return value;
}

export async function publicOrganizations() {
  const items = (await optionalServices()?.organizations.public.list()) ?? [];
  if (!items.length) return [];
  const servingOrigin = origin();
  return items.map((item) => ({ ...item, servingOrigin }));
}

export async function publicOrganization(path: string) {
  const item = (await optionalServices()?.organizations.public.get(path)) ?? null;
  return item ? { ...item, servingOrigin: origin() } : null;
}

export async function publicOrganizationResponse(request: Request) {
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
  if (request.method !== "GET")
    return new Response(null, { status: 405, headers: { ...headers, Allow: "GET" } });
  const query = new URL(request.url).searchParams;
  if (query.size > 1) return Response.json({ error: "invalid" }, { status: 400, headers });
  try {
    if (query.has("path")) {
      const item = await publicOrganization(query.get("path")!);
      return Response.json(item, { status: item ? 200 : 404, headers });
    }
    return Response.json(await publicOrganizations(), { headers });
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503, headers });
  }
}
