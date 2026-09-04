import { createFileRoute, notFound } from "@tanstack/react-router";
import { ArticleReviewPage } from "../presentation/article-review/ArticleReviewPage";
import articleCss from "../presentation/article-review/article-review.css?url";
import documentCss from "../presentation/editorial-document/editorial-document.css?url";

// Trailing underscore makes this a root child: /releases remains unchanged, not a layout.
export const Route = createFileRoute(
  "/releases_/foton-amplia-rede-em-quase-130-e-chega-a-77-concessionarias-no-brasil",
)({
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw notFound();
  },
  loader: async () => {
    // Both server requests and client navigation fail closed. No query/env presentation bypass.
    if (!import.meta.env.DEV) throw notFound();
    const [{ fotonReviewFixture }, { composeArticleReview }] = await Promise.all([
      import("../presentation/article-review/foton-fixture"),
      import("../presentation/article-review/compose"),
    ]);
    const result = await composeArticleReview(fotonReviewFixture, {
      development: import.meta.env.DEV,
      now: new Date().toISOString(),
    });
    if (!result.ok) throw new Error(`Article review withheld: ${result.reason}`);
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
    // No canonical: this URL is NOT a decision to migrate the historical root-level URL.
    links: [
      { rel: "stylesheet", href: articleCss },
      { rel: "stylesheet", href: documentCss },
    ],
  }),
  component: FotonArticleReviewRoute,
});

function FotonArticleReviewRoute() {
  return <ArticleReviewPage article={Route.useLoaderData()} />;
}
