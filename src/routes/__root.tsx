import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  useRouterState,
} from "@tanstack/react-router";
import { type ReactNode } from "react";

import appCss from "../styles.css?url";
import { Header } from "../components/layout/Header";
import { Footer } from "../components/layout/Footer";
import { siteConfig } from "../config/site";
import { socialAssetUrl } from "../seo/presentation";
import { FAVICON_PATH, GLOBAL_OG_IMAGE } from "../seo/site";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Página não encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          A página que você procura não existe ou foi movida.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-brand-accent"
          >
            Voltar ao início
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Não foi possível carregar esta página
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Ocorreu um erro ao carregar esta página. Tente novamente ou volte ao início.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-brand-accent"
          >
            Tentar novamente
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Voltar ao início
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: (ctx) => {
    // A real 404 status is already returned by SSR for an unmatched path
    // (verified: see docs/SEO.md); this noindex is defense-in-depth
    // against any future soft-404. Checked here — not as a second
    // `<meta>` rendered inside NotFoundComponent's JSX — because that
    // would land in a different match's meta array and TanStack Router's
    // head merge does not dedupe across separate rendered tags, only
    // across declared `head()` meta entries.
    const isNotFound = ctx.matches.some(
      (match) => match.status === "notFound" || "globalNotFound" in match,
    );
    const presentationMode = import.meta.env.VITE_PRESENTATION_MODE === "true";
    const socialImageUrl = socialAssetUrl(
      GLOBAL_OG_IMAGE.path,
      presentationMode
        ? {
            presentationMode: true,
            presentationOrigin: import.meta.env.VITE_PRESENTATION_ORIGIN,
          }
        : { presentationMode: false },
    );
    return {
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1" },
        { title: siteConfig.name },
        { name: "description", content: siteConfig.description },
        { name: "author", content: siteConfig.name },
        // Sane site-wide default; any route can override by declaring its
        // own "robots" meta entry (child entries win — see docs/SEO.md).
        {
          name: "robots",
          content:
            import.meta.env.VITE_STAGING_MODE === "true"
              ? "noindex, nofollow"
              : isNotFound
                ? "noindex, follow"
                : "index, follow, max-image-preview:large",
        },
        { property: "og:site_name", content: siteConfig.name },
        { property: "og:title", content: siteConfig.name },
        { property: "og:description", content: siteConfig.description },
        { property: "og:type", content: "website" },
        { property: "og:locale", content: "pt_BR" },
        // Global fallback social-preview image — any route with a more
        // specific cover overrides these same keys individually.
        { property: "og:image", content: socialImageUrl },
        { property: "og:image:width", content: String(GLOBAL_OG_IMAGE.width) },
        { property: "og:image:height", content: String(GLOBAL_OG_IMAGE.height) },
        { property: "og:image:alt", content: GLOBAL_OG_IMAGE.alt },
        { name: "twitter:card", content: "summary_large_image" },
        // Explicit rather than relying on Twitter/X's og:image fallback:
        // a distinct meta key ("twitter:image" vs "property":"og:image"),
        // so this cannot collide/dedupe against the og:image entry above,
        // and a future Article page's own twitter:image (src/seo/article-seo.ts)
        // overrides this exact key the same way it already overrides og:image.
        { name: "twitter:image", content: socialImageUrl },
        { name: "twitter:image:alt", content: GLOBAL_OG_IMAGE.alt },
      ],
      links: [
        { rel: "icon", href: FAVICON_PATH },
        {
          rel: "stylesheet",
          href: appCss,
        },
      ],
    };
  },
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const isAdmin = useRouterState({
    select: (state) =>
      state.location.pathname === "/admin" || state.location.pathname.startsWith("/admin/"),
  });
  // Home Contact microfix: only "/" gets the compact Footer top margin —
  // every other route keeps the default spacing (see Footer.tsx's own
  // comment on `compact`).
  const isHome = useRouterState({ select: (state) => state.location.pathname === "/" });

  return (
    <QueryClientProvider client={queryClient}>
      {!isAdmin && <Header />}
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      {!isAdmin && <Footer compact={isHome} />}
    </QueryClientProvider>
  );
}
