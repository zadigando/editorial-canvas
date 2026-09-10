import { publicArticleHead } from "../public-editorial/seo";
import { createFileRoute, notFound } from "@tanstack/react-router";
import { loadPublicArticle } from "../public-editorial/load";
import { PublicArticlePage } from "../public-editorial/ArticlePage";
import documentCss from "../rendering/editorial-document/editorial-document.css?url";

export const Route = createFileRoute("/blog_/$slug")({
  staleTime: 0,
  gcTime: 0,
  loader: async ({ location }) => {
    const article = await loadPublicArticle(location.pathname);
    if (!article) throw notFound();
    return article;
  },
  head: ({ loaderData }) => {
    if (!loaderData) return { meta: [{ name: "robots", content: "noindex, nofollow" }] };
    const head = publicArticleHead(loaderData, {
      staging: import.meta.env.VITE_STAGING_MODE === "true",
      presentation: import.meta.env.VITE_PRESENTATION_MODE === "true",
    });
    return {
      ...head,
      links: [...head.links, { rel: "stylesheet", href: documentCss }],
    };
  },
  component: BlogArticle,
});

function BlogArticle() {
  return <PublicArticlePage article={Route.useLoaderData()} />;
}
