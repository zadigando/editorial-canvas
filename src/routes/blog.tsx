import { createFileRoute } from "@tanstack/react-router";

import { loadPublicArticles } from "../public-editorial/load";
import { PublicArticleList } from "../public-editorial/ArticlePage";
import { publicArchiveHead } from "../public-editorial/seo";

export const Route = createFileRoute("/blog")({
  loader: () => loadPublicArticles("editorial"),
  staleTime: 0,
  gcTime: 0,
  head: ({ loaderData }) =>
    publicArchiveHead(
      "editorial",
      {
        staging: import.meta.env.VITE_STAGING_MODE === "true",
        presentation: import.meta.env.VITE_PRESENTATION_MODE === "true",
        development: import.meta.env.DEV,
      },
      Boolean(loaderData?.length),
    ),
  component: BlogPage,
});

function BlogPage() {
  const items = Route.useLoaderData();
  return <PublicArticleList items={items} kind="editorial" />;
}
