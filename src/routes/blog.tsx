import { createFileRoute } from "@tanstack/react-router";
import { ChapterInProgress } from "@/components/editorial/ChapterInProgress";
import { buildPageMeta } from "@/seo/meta";

import { loadPublicArticles } from "../public-editorial/load";
import { PublicArticleList } from "../public-editorial/ArticlePage";

export const Route = createFileRoute("/blog")({
  loader: () => loadPublicArticles("editorial"),
  staleTime: 0,
  gcTime: 0,
  head: () => ({
    // Chapter placeholder, no substantive content yet — noindex, follow
    // (see src/seo/indexability.ts) until the route carries real posts.
    ...buildPageMeta({
      title: "Blog — MM Editorial",
      description: "O pensamento da MM Editorial sobre comunicação, imprensa, reputação e mercado.",
      indexability: "PUBLIC_NOINDEX",
      staging: import.meta.env.VITE_STAGING_MODE === "true",
    }),
  }),
  component: BlogPage,
});

function BlogPage() {
  const items = Route.useLoaderData();
  if (items.length) return <PublicArticleList items={items} kind="editorial" />;
  return <ChapterInProgress index="05" label="Pensamento" title="Blog" />;
}
