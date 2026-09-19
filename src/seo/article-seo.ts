/**
 * Reusable SEO contract for an authorized public Article page (release or
 * editorial post). The three DEV review articles stay REVIEW_NOINDEX and
 * never pass through here (see src/presentation/article-review/, which builds
 * its own ArticleDetailViewModel and does not import this file).
 *
 * This exists so that when a real article is approved for production,
 * its route only has to supply verified fields to `buildArticleMeta` /
 * `articleJsonLd` instead of the route re-deriving SEO/OG/JSON-LD from
 * raw WordPress or CMS data itself.
 *
 * Every optional field must stay unset unless the caller has a verified
 * value: no invented author, no dateModified fabricated from
 * datePublished, no cover conjured from a filename.
 */
import { absoluteUrl } from "./site.ts";
import { robotsContent, type Indexability } from "./indexability.ts";
import { organizationRef, type JsonLdNode } from "./structured-data.ts";
import { isDocumentWebUrl } from "../content/domain/document-urls.ts";

export type ArticleSeoByline = { kind: "person" | "institution"; name: string };

export type ArticleSeoCover = { src: string; alt: string; width: number; height: number };

function coverUrl(src: string, mediaOrigin?: string): string {
  if (!mediaOrigin) return absoluteUrl(src);
  if (/^https?:\/\//.test(src)) throw new Error("Expected an Article cover path");
  const base = new URL(mediaOrigin);
  if (
    base.origin !== mediaOrigin ||
    !isDocumentWebUrl(mediaOrigin) ||
    base.username ||
    base.password
  )
    throw new Error("Invalid Article media origin");
  const resolved = new URL(src, base);
  if (resolved.origin !== base.origin || !isDocumentWebUrl(resolved.toString()))
    throw new Error("Invalid Article cover URL");
  return resolved.toString();
}

export type ArticleSeoInput = {
  kind: "release" | "editorial";
  title: string;
  /** Verified excerpt/summary — never an AI-written synopsis. */
  excerpt: string;
  /** Path only (e.g. "/releases/my-slug"); absolute URLs are built here. */
  canonicalPath: string;
  /** Same policy as buildPageMeta's PageSeoInput (see meta.ts/indexability.ts):
   * gates robots content AND whether the public canonical link / og:url are
   * emitted at all. Only "PUBLIC_INDEXABLE" ever asserts the real
   * mmeditorial.com.br canonical identity — a review/presentation caller
   * must pass "REVIEW_NOINDEX" (or "PUBLIC_NOINDEX") to withhold it, exactly
   * as every other route's SEO contract already does. */
  indexability: Indexability;
  /** See indexability.ts's own doc comment — never read from env here; the caller decides. */
  staging?: boolean;
  /** The verified public publication date — either a full ISO datetime (the
   * existing first-CMS-publish fallback) or, when a canonical editorial date
   * exists, a bare YYYY-MM-DD calendar date. Schema.org's `datePublished`
   * accepts either shape truthfully, so this feeds articleJsonLd() directly
   * regardless of which one it is. */
  datePublished: string;
  /** True only when datePublished above is a genuine ISO datetime — gates
   * article:published_time (buildArticleMeta below), which is a
   * datetime-only Open Graph tag. False for a calendar-only editorial date:
   * that tag is omitted rather than fabricating a synthetic time-of-day
   * (e.g. "T00:00:00Z"). Never both a date and a fabricated datetime. */
  datePublishedIsDateTime: boolean;
  /** ISO datetime — only when a genuine, verified edit date exists. */
  dateModified?: string;
  cover?: ArticleSeoCover;
  /** Trusted serving origin for a request-local native cover path. */
  mediaOrigin?: string;
  /** Only when a verified byline exists; omit rather than guess. */
  author?: ArticleSeoByline;
};

export function buildArticleMeta(input: ArticleSeoInput) {
  const meta: Array<{ title: string } | Record<string, string>> = [
    { title: `${input.title} — ${input.kind === "release" ? "Releases" : "Blog"} | MM Editorial` },
    { name: "description", content: input.excerpt },
    { name: "robots", content: robotsContent(input.indexability, input.staging) },
    { property: "og:title", content: input.title },
    { property: "og:description", content: input.excerpt },
    { property: "og:type", content: "article" },
  ];
  const links: Array<{ rel: string; href: string }> = [];
  if (input.indexability === "PUBLIC_INDEXABLE") {
    const canonical = absoluteUrl(input.canonicalPath);
    meta.push({ property: "og:url", content: canonical });
    links.push({ rel: "canonical", href: canonical });
  }
  meta.push(
    { name: "twitter:title", content: input.title },
    { name: "twitter:description", content: input.excerpt },
  );
  if (input.datePublishedIsDateTime)
    meta.push({ property: "article:published_time", content: input.datePublished });
  if (input.dateModified)
    meta.push({ property: "article:modified_time", content: input.dateModified });
  if (input.cover) {
    const imageUrl = coverUrl(input.cover.src, input.mediaOrigin);
    meta.push(
      { property: "og:image", content: imageUrl },
      { property: "og:image:width", content: String(input.cover.width) },
      { property: "og:image:height", content: String(input.cover.height) },
      { property: "og:image:alt", content: input.cover.alt },
      { name: "twitter:image", content: imageUrl },
    );
  }
  return { meta, links };
}

/**
 * "release" -> NewsArticle (press-release/news content); "editorial" ->
 * Article (general editorial writing). Both are real schema.org types;
 * neither is chosen for aesthetic/validator-pleasing reasons.
 */
export function articleJsonLd(input: ArticleSeoInput): JsonLdNode {
  const node: JsonLdNode = {
    "@context": "https://schema.org",
    "@type": input.kind === "release" ? "NewsArticle" : "Article",
    headline: input.title,
    datePublished: input.datePublished,
    mainEntityOfPage: absoluteUrl(input.canonicalPath),
    publisher: organizationRef(),
  };
  if (input.dateModified) node["dateModified"] = input.dateModified;
  if (input.cover) {
    node["image"] = {
      "@type": "ImageObject",
      url: coverUrl(input.cover.src, input.mediaOrigin),
      width: input.cover.width,
      height: input.cover.height,
    };
  }
  if (input.author) {
    node["author"] = {
      "@type": input.author.kind === "person" ? "Person" : "Organization",
      name: input.author.name,
    };
  }
  return node;
}

/** MM Editorial -> Releases/Blog -> Article. Only valid for an authorized public article page. */
export function articleBreadcrumbJsonLd(input: ArticleSeoInput): JsonLdNode {
  const sectionPath = input.kind === "release" ? "/releases" : "/blog";
  const sectionLabel = input.kind === "release" ? "Releases" : "Blog";
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "MM Editorial", item: absoluteUrl("/") },
      { "@type": "ListItem", position: 2, name: sectionLabel, item: absoluteUrl(sectionPath) },
      {
        "@type": "ListItem",
        position: 3,
        name: input.title,
        item: absoluteUrl(input.canonicalPath),
      },
    ],
  };
}
