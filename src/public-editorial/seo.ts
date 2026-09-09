import { buildArticleMeta } from "../seo/article-seo.ts";
import { robotsContent } from "../seo/indexability.ts";
import type { PublicArticle } from "./contracts.ts";

export function publicArticleHead(
  article: PublicArticle,
  options: { staging: boolean; presentation: boolean },
) {
  const seo = buildArticleMeta({
    kind: article.kind,
    title: article.title,
    excerpt: article.summary,
    canonicalPath: article.path,
    datePublished: article.publishedAt,
    // A publication event is not an editorial edit date. Do not invent dateModified.
    ...(article.byline && article.byline.kind !== "none" ? { author: article.byline } : {}),
  });
  return {
    ...seo,
    meta: [
      ...seo.meta,
      {
        name: "robots",
        content: robotsContent(
          options.presentation ? "REVIEW_NOINDEX" : "PUBLIC_INDEXABLE",
          options.staging,
        ),
      },
    ],
  };
}
