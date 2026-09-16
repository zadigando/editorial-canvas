import { createFileRoute } from "@tanstack/react-router";
import { ReleasesReviewPage } from "../presentation/article-review/ReleasesReviewPage";
import reviewCss from "../presentation/article-review/releases-review.css?url";

import { loadPublicArticles } from "../public-editorial/load";
import { PublicArticleList } from "../public-editorial/ArticlePage";
import { publicArchiveHead } from "../public-editorial/seo";

export const Route = createFileRoute("/releases")({
  loader: async () => {
    const published = await loadPublicArticles("release");
    if (!import.meta.env.DEV) return { published, review: null };
    const { loadReleasesReview } = await import("../presentation/article-review/registry");
    const result = await loadReleasesReview({
      development: import.meta.env.DEV,
      now: new Date().toISOString(),
    });
    if (!result.ok) throw new Error(`Releases review withheld: ${result.reason}`);
    const { deduplicateReview } = await import("../presentation/article-review/deduplicate");
    return { published, review: deduplicateReview(result.value, published) };
  },
  staleTime: 0,
  gcTime: 0,
  head: ({ loaderData }) => {
    const { meta, links } = publicArchiveHead(
      "release",
      {
        staging: import.meta.env.VITE_STAGING_MODE === "true",
        presentation: import.meta.env.VITE_PRESENTATION_MODE === "true",
        development: import.meta.env.DEV,
      },
      Boolean(loaderData?.published.length),
    );
    return {
      meta,
      links: import.meta.env.DEV ? [...links, { rel: "stylesheet", href: reviewCss }] : links,
    };
  },
  component: ReleasesPage,
});

function ReleasesPage() {
  const releases = Route.useLoaderData();
  return (
    <>
      <PublicArticleList items={releases.published} kind="release" />
      {import.meta.env.DEV && releases.review && <ReleasesReviewPage releases={releases.review} />}
    </>
  );
}
