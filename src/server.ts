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
