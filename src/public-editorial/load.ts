import { createIsomorphicFn } from "@tanstack/react-start";
import type { PublicArticle, PublicArticleItem, PublicArticlesPage } from "./contracts.ts";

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
