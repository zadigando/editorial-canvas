import { publicArticleHead } from "../public-editorial/seo";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { ArticleReviewPage } from "../presentation/article-review/ArticleReviewPage";
import articleCss from "../presentation/article-review/article-review.css?url";
import documentCss from "../rendering/editorial-document/editorial-document.css?url";

import { loadPublicArticle } from "../public-editorial/load";
import { PublicArticlePage } from "../public-editorial/ArticlePage";

// Root child: /releases remains a standalone index, not a layout route.
export const Route = createFileRoute("/releases_/$slug")({
  staleTime: 0,
  gcTime: 0,
  loader: async ({ params, location }) => {
    const published = await loadPublicArticle(location.pathname);
    if (published) return { published, review: null };
    if (!import.meta.env.DEV) throw notFound();
    const { loadArticleReview } = await import("../presentation/article-review/registry");
    const result = await loadArticleReview(params.slug, {
      development: import.meta.env.DEV,
      now: new Date().toISOString(),
    });
    if (!result.ok) {
      if (result.reason === "not-found" || result.reason === "review-unavailable") throw notFound();
      throw new Error(`Article review withheld: ${result.reason}`);
    }
    return { published: null, review: result.value };
  },
  head: ({ loaderData }) =>
    loaderData?.published
      ? {
          ...publicArticleHead(loaderData.published, {
            staging: import.meta.env.VITE_STAGING_MODE === "true",
            presentation: import.meta.env.VITE_PRESENTATION_MODE === "true",
          }),
          links: [
            ...publicArticleHead(loaderData.published, {
              staging: import.meta.env.VITE_STAGING_MODE === "true",
              presentation: import.meta.env.VITE_PRESENTATION_MODE === "true",
            }).links,
            { rel: "stylesheet", href: documentCss },
          ],
        }
      : {
          meta: [
            {
              title: loaderData
                ? `${loaderData.review?.title} — Revisão | MM Editorial`
                : "Revisão indisponível — MM Editorial",
            },
            { name: "robots", content: "noindex, nofollow, noarchive" },
          ],
          // Historical canonical paths stay in metadata; no canonical migration decision here.
          links: [
            { rel: "stylesheet", href: articleCss },
            { rel: "stylesheet", href: documentCss },
          ],
        },
  component: ArticleReviewRoute,
});

function ArticleReviewRoute() {
  const data = Route.useLoaderData();
  if (data.published) return <PublicArticlePage article={data.published} />;
  return <ArticleReviewPage article={data.review!} />;
}
