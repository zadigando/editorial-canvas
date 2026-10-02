import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { runWithEditorialRuntimeEnv } from "./server/editorial/runtime/request-context.ts";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const handler = await getServerEntry();
      // Makes this request's raw Cloudflare env reachable to server-side
      // editorial code (src/server/editorial/runtime/) for the duration of
      // this call only — see request-context.ts for why this is safe under
      // concurrent Worker requests, unlike a module-global. Everything else
      // about this handler (error capture, SSR normalization) is untouched.
      const response = await runWithEditorialRuntimeEnv(
        env,
        async () => {
          const pathname = new URL(request.url).pathname;
          const adminPage = pathname === "/admin" || pathname.startsWith("/admin/");
          if (adminPage) {
            const { guardAdminRequest } =
              await import("./server/editorial/admin/access-response.ts");
            const denied = await guardAdminRequest();
            if (denied) return denied;
          }
          const publicEndpoint = pathname === "/api/public-articles";
          const publicOrganizationsEndpoint = pathname === "/api/public-organizations";
          const publicCasesEndpoint = pathname === "/api/public-cases";
          const publicEventsEndpoint = pathname === "/api/public-events";
          const publicHomeEndpoint = pathname === "/api/public-home";
          // Scoped public search (Releases/Blog/Cases/Clientes archives
          // only) — see server/editorial/public-search.ts.
          const publicSearchEndpoint = pathname === "/api/public-search";
          // Slice 4A: a raw binary upload/delivery pair, deliberately not
          // createServerFn RPC or SSR — see admin/media-upload.ts's own
          // comment for why. mediaUploadEndpoint is treated as admin-like
          // below (never cached/indexed); mediaDeliveryEndpoint is not —
          // it sets its own long-lived immutable Cache-Control itself.
          const mediaUploadEndpoint = pathname === "/api/admin-media-upload";
          const mediaDeliveryEndpoint = pathname.startsWith("/media/");
          // No checked-in public/sitemap.xml exists anymore — see
          // server/editorial/sitemap.ts's own doc comment for why a static
          // file at this exact path would otherwise shadow this route
          // entirely under Cloudflare's Assets binding.
          const sitemapEndpoint = pathname === "/sitemap.xml";
          const result = publicEndpoint
            ? await (await import("./server/editorial/public.ts")).publicArticleResponse(request)
            : publicOrganizationsEndpoint
              ? await (
                  await import("./server/editorial/public-organizations.ts")
                ).publicOrganizationResponse(request)
              : publicCasesEndpoint
                ? await (
                    await import("./server/editorial/public-cases.ts")
                  ).publicCaseResponse(request)
                : publicEventsEndpoint
                  ? await (
                      await import("./server/editorial/public-events.ts")
                    ).publicEventResponse(request)
                  : publicHomeEndpoint
                    ? await (
                        await import("./server/editorial/public-home.ts")
                      ).publicHomeResponse(request)
                    : publicSearchEndpoint
                      ? await (
                          await import("./server/editorial/public-search.ts")
                        ).publicSearchResponse(request)
                      : mediaUploadEndpoint
                        ? await (
                            await import("./server/editorial/admin/media-upload.ts")
                          ).uploadMediaResponse(request)
                        : mediaDeliveryEndpoint
                          ? await (
                              await import("./server/editorial/media-delivery.ts")
                            ).mediaDeliveryResponse(request)
                          : sitemapEndpoint
                            ? await (
                                await import("./server/editorial/sitemap.ts")
                              ).sitemapResponse(request)
                            : await handler.fetch(request, env, ctx);
          // SEO Slice 4 (legacy URL migration foundation): a real current
          // route/resource always wins first — this only ever runs once
          // every special-cased endpoint above AND the real SSR router
          // have already both failed to resolve the request (a genuine
          // 404), and never for anything but GET/HEAD. This ordering is
          // what makes it structurally impossible for an alias to hijack
          // `/robots.txt`, `/sitemap.xml`, `/media/*`, `/admin`, or any
          // other real route/endpoint — those either succeed above (never
          // reaching here) or, on their own internal 404 (e.g. an unknown
          // media id), are excluded here by name rather than relying on
          // alias data never colliding with them.
          const isSpecialEndpoint =
            adminPage ||
            publicEndpoint ||
            publicOrganizationsEndpoint ||
            publicCasesEndpoint ||
            publicEventsEndpoint ||
            publicHomeEndpoint ||
            publicSearchEndpoint ||
            mediaUploadEndpoint ||
            mediaDeliveryEndpoint ||
            sitemapEndpoint;
          // HEAD gets the exact same redirect Location/status as GET — this
          // Response already has no body regardless of method, so nothing
          // else here needs to change to satisfy HEAD's no-body contract.
          const isRedirectEligibleMethod = request.method === "GET" || request.method === "HEAD";
          if (!isSpecialEndpoint && isRedirectEligibleMethod && result.status === 404) {
            const { resolveLegacyAliasRedirect } =
              await import("./server/editorial/legacy-redirect.ts");
            const target = await resolveLegacyAliasRedirect(pathname);
            if (target) {
              const search = new URL(request.url).search;
              return new Response(null, {
                status: 301,
                headers: { Location: `${target}${search}`, "Cache-Control": "no-store" },
              });
            }
          }
          const editorialPage = /^\/(releases|blog|clientes|cases|eventos)(?:\/[^/]+)?\/?$/.test(
            pathname,
          );
          // Staging builds (VITE_STAGING_MODE=true) must never be indexed,
          // on top of and independent from the admin-only Cache-Control
          // below — same header-rewrite mechanism, just a second reason to
          // apply it. Unrelated production responses remain unchanged.
          // Editorial public reads additionally avoid caching withdrawn versions.
          const staging = import.meta.env.VITE_STAGING_MODE === "true";
          const adminLike = adminPage || mediaUploadEndpoint;
          if (!adminLike && !staging && !editorialPage) return result;
          const headers = new Headers(result.headers);
          if (adminLike || staging) headers.set("X-Robots-Tag", "noindex, nofollow");
          if (editorialPage) headers.set("Cache-Control", "no-store");
          if (adminLike) headers.set("Cache-Control", "private, no-store");
          return new Response(result.body, {
            status: result.status,
            statusText: result.statusText,
            headers,
          });
        },
        request,
      );
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
