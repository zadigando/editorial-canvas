import { articleJsonLd, buildArticleMeta } from "../seo/article-seo.ts";
import { robotsContent } from "../seo/indexability.ts";
import type { PublicArticle } from "./contracts.ts";

export function publicArticleHead(
  article: PublicArticle,
  options: { staging: boolean; presentation: boolean },
) {
  const cover =
    article.cover && article.servingOrigin
      ? {
          src: `/media/${encodeURIComponent(article.cover.mediaId)}`,
          alt: article.cover.alt,
          width: article.cover.sourceDimensions.width,
          height: article.cover.sourceDimensions.height,
        }
      : undefined;
  const seo = buildArticleMeta({
    kind: article.kind,
    title: article.title,
    excerpt: article.summary,
    canonicalPath: article.path,
    datePublished: article.publishedAt,
    // A publication event is not an editorial edit date. Do not invent dateModified.
    ...(article.byline && article.byline.kind !== "none" ? { author: article.byline } : {}),
    ...(cover ? { cover } : {}),
    ...(cover ? { mediaOrigin: article.servingOrigin } : {}),
  });
  const meta = [
    ...seo.meta,
    {
      name: "robots",
      content: robotsContent(
        options.presentation ? "REVIEW_NOINDEX" : "PUBLIC_INDEXABLE",
        options.staging,
      ),
    },
    {
      "script:ld+json": articleJsonLd({
        kind: article.kind,
        title: article.title,
        excerpt: article.summary,
        canonicalPath: article.path,
        datePublished: article.publishedAt,
        ...(article.byline && article.byline.kind !== "none" ? { author: article.byline } : {}),
        ...(cover ? { cover } : {}),
        ...(cover ? { mediaOrigin: article.servingOrigin } : {}),
      }),
    },
  ];
  return {
    ...seo,
    // TanStack supports script:ld+json at runtime, but its route-head
    // MetaHTMLAttributes type does not model that documented entry.
    meta: meta as unknown as typeof seo.meta,
  };
}
