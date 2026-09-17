import { articleJsonLd, buildArticleMeta } from "../seo/article-seo.ts";
import { buildPageMeta } from "../seo/meta.ts";
import { robotsContent } from "../seo/indexability.ts";
import { deriveArticleSeoExcerpt } from "../content/article-excerpt.ts";
import type { PublicArticle } from "./contracts.ts";

const archiveSeo = {
  release: {
    title: "Releases — MM Editorial",
    description:
      "Releases, notícias e pautas produzidas pela MM Editorial para imprensa e comunicação corporativa.",
    path: "/releases",
  },
  editorial: {
    title: "Blog — MM Editorial",
    description:
      "Análises e perspectivas da MM Editorial sobre comunicação, imprensa, reputação e mercado.",
    path: "/blog",
  },
} as const;

/** Eventos-style content-aware indexability for the normal-production case
 * only: the archive becomes indexable there just once it has at least one
 * real, currently-published item — never merely because the route exists.
 * Development/presentation review gating is unaffected by content and takes
 * priority either way, exactly as before. */
export function publicArchiveHead(
  kind: "release" | "editorial",
  options: { staging: boolean; presentation: boolean; development: boolean },
  hasPublishedItems: boolean,
) {
  const seo = archiveSeo[kind];
  if (options.development)
    return buildPageMeta({
      title: seo.title,
      description: seo.description,
      indexability: "REVIEW_NOINDEX",
      staging: options.staging,
    });
  if (options.presentation)
    return buildPageMeta({
      title: seo.title,
      description: seo.description,
      indexability: "PUBLIC_NOINDEX",
      staging: options.staging,
    });
  if (!hasPublishedItems)
    return buildPageMeta({
      title: seo.title,
      description: seo.description,
      indexability: "PUBLIC_NOINDEX",
      staging: options.staging,
    });
  return buildPageMeta({
    title: seo.title,
    description: seo.description,
    indexability: "PUBLIC_INDEXABLE",
    canonicalPath: seo.path,
    staging: options.staging,
  });
}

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
  const excerpt = deriveArticleSeoExcerpt({
    summary: article.summary,
    document: article.document,
    title: article.title,
  });
  const seo = buildArticleMeta({
    kind: article.kind,
    title: article.title,
    excerpt,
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
        excerpt,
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
