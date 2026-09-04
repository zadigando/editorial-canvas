import { createFileRoute, notFound } from "@tanstack/react-router";
import { ArticleReviewPage } from "../presentation/article-review/ArticleReviewPage";
import articleCss from "../presentation/article-review/article-review.css?url";
import documentCss from "../presentation/editorial-document/editorial-document.css?url";

// Root child: /releases remains a standalone index, not a layout route.
export const Route = createFileRoute("/releases_/$slug")({
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw notFound();
  },
  loader: async ({ params }) => {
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
    return result.value;
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData
          ? `${loaderData.title} — Revisão | MM Editorial`
          : "Revisão indisponível — MM Editorial",
      },
      { name: "robots", content: "noindex, nofollow, noarchive" },
    ],
    // Historical canonical paths stay in metadata; no canonical migration decision here.
    links: [
      { rel: "stylesheet", href: articleCss },
      { rel: "stylesheet", href: documentCss },
    ],
  }),
  component: ArticleReviewRoute,
});

function ArticleReviewRoute() {
  return <ArticleReviewPage article={Route.useLoaderData()} />;
}
