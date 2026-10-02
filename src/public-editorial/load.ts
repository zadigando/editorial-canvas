import { createIsomorphicFn } from "@tanstack/react-start";
import type { PublicArticle, PublicArticleItem, PublicArticlesPage } from "./contracts.ts";

function searchUrl(kind: "release" | "editorial", q: string, page?: number) {
  const params = new URLSearchParams({ scope: kind, q });
  if (page !== undefined) params.set("page", String(page));
  return `/api/public-search?${params.toString()}`;
}

export const loadPublicArticle = createIsomorphicFn()
  .server(async (path: string): Promise<PublicArticle | null> => {
    const { publicArticle } = await import("../server/editorial/public.ts");
    return publicArticle(path);
  })
  .client(async (path: string): Promise<PublicArticle | null> => {
    const response = await fetch(`/api/public-articles?path=${encodeURIComponent(path)}`, {
      cache: "no-store",
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Não foi possível carregar o artigo.");
    return response.json();
  });
export const loadPublicArticles = createIsomorphicFn()
  .server(async (kind: "release" | "editorial"): Promise<PublicArticleItem[]> => {
    const { publicArticles } = await import("../server/editorial/public.ts");
    return publicArticles(kind);
  })
  .client(async (kind: "release" | "editorial"): Promise<PublicArticleItem[]> => {
    const response = await fetch(`/api/public-articles?kind=${kind}`, { cache: "no-store" });
    if (!response.ok) throw new Error("Não foi possível carregar os conteúdos.");
    return response.json();
  });
/** Real server-side pagination — alongside loadPublicArticles above, never
 * replacing it. Used today only by the Releases archive route; Blog keeps
 * calling loadPublicArticles unchanged. */
export const loadPublicArticlesPage = createIsomorphicFn()
  .server(async (kind: "release" | "editorial", page: number): Promise<PublicArticlesPage> => {
    const { publicArticlesPage } = await import("../server/editorial/public.ts");
    return publicArticlesPage(kind, page);
  })
  .client(async (kind: "release" | "editorial", page: number): Promise<PublicArticlesPage> => {
    const response = await fetch(`/api/public-articles?kind=${kind}&page=${page}`, {
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Não foi possível carregar os conteúdos.");
    return response.json();
  });

/** Scoped search, header preview — bounded, small result set. Blank `q` is
 * the caller's responsibility to avoid calling this for in the first
 * place (the server/client implementations both also treat it as "no
 * results" defensively, never the full archive). */
export const loadPublicArticlesSearchPreview = createIsomorphicFn()
  .server(async (kind: "release" | "editorial", q: string): Promise<PublicArticleItem[]> => {
    const { publicSearchPreview } = await import("../server/editorial/public-search.ts");
    return publicSearchPreview(kind, q) as Promise<PublicArticleItem[]>;
  })
  .client(async (kind: "release" | "editorial", q: string): Promise<PublicArticleItem[]> => {
    const response = await fetch(searchUrl(kind, q), { cache: "no-store" });
    if (!response.ok) throw new Error("Busca indisponível.");
    const body = (await response.json()) as { items: PublicArticleItem[] };
    return body.items;
  });

/** Scoped search, full archive results — same pagination shape as
 * loadPublicArticlesPage above (page is server-owned-pageSize paginated),
 * just filtered by `q` instead of returning the whole archive. */
export const loadPublicArticlesSearchPage = createIsomorphicFn()
  .server(
    async (kind: "release" | "editorial", q: string, page: number): Promise<PublicArticlesPage> => {
      const { publicSearchPage } = await import("../server/editorial/public-search.ts");
      return publicSearchPage(kind, q, page) as Promise<PublicArticlesPage>;
    },
  )
  .client(
    async (kind: "release" | "editorial", q: string, page: number): Promise<PublicArticlesPage> => {
      const response = await fetch(searchUrl(kind, q, page), { cache: "no-store" });
      if (!response.ok) throw new Error("Busca indisponível.");
      return response.json();
    },
  );
