import { articleJsonLd, buildArticleMeta } from "../seo/article-seo.ts";
import { buildPageMeta } from "../seo/meta.ts";
import { robotsContent } from "../seo/indexability.ts";
import { deriveArticleSeoExcerpt } from "../content/article-excerpt.ts";
import type { PublicArticle } from "./contracts.ts";

const archiveSeo = {
  release: {
    baseTitle: "Releases",
    title: "Releases — MM Editorial",
    description:
      "Releases, notícias e pautas produzidas pela MM Editorial para imprensa e comunicação corporativa.",
    path: "/releases",
  },
  editorial: {
    baseTitle: "Blog",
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
 * priority either way, exactly as before.
 *
 * `page` is optional and defaults to 1 so every existing caller (Blog, and
 * every existing test) is unaffected — page 1's canonical identity is always
 * the bare archive path, exactly as before. Only page N > 1 (Releases only,
 * in the current slice) gets a distinct canonical (`${path}?page=N`) and a
 * page-specific title suffix; the marketing copy/description never changes
 * per page. */
export function publicArchiveHead(
  kind: "release" | "editorial",
  options: { staging: boolean; presentation: boolean; development: boolean },
  hasPublishedItems: boolean,
  page = 1,
) {
  const seo = archiveSeo[kind];
  const title = page > 1 ? `${seo.baseTitle} — Página ${page} — MM Editorial` : seo.title;
  const canonicalPath = page > 1 ? `${seo.path}?page=${page}` : seo.path;
  if (options.development)
    return buildPageMeta({
      title,
      description: seo.description,
      indexability: "REVIEW_NOINDEX",
      staging: options.staging,
    });
  if (options.presentation)
    return buildPageMeta({
      title,
      description: seo.description,
      indexability: "PUBLIC_NOINDEX",
      staging: options.staging,
    });
  if (!hasPublishedItems)
    return buildPageMeta({
      title,
      description: seo.description,
      indexability: "PUBLIC_NOINDEX",
      staging: options.staging,
    });
  return buildPageMeta({
    title,
    description: seo.description,
    indexability: "PUBLIC_INDEXABLE",
    canonicalPath,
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
  // The canonical editorial date, when it exists, is the truthful public
  // publication date — never both it and the technical CMS timestamp. It is
  // a calendar-only YYYY-MM-DD value, so article:published_time (a
  // datetime-only Open Graph tag) is omitted for it rather than fabricating
  // a synthetic time-of-day; datePublished in JSON-LD accepts it truthfully
  // either way (schema.org's datePublished allows Date or DateTime).
  const datePublished = article.editorialDate ?? article.publishedAt;
  const datePublishedIsDateTime = !article.editorialDate;
  const seo = buildArticleMeta({
    kind: article.kind,
    title: article.title,
    excerpt,
    canonicalPath: article.path,
    datePublished,
    datePublishedIsDateTime,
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
        datePublished,
        datePublishedIsDateTime,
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
