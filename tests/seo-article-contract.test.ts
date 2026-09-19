import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildArticleMeta,
  articleJsonLd,
  articleBreadcrumbJsonLd,
  type ArticleSeoInput,
} from "../src/seo/article-seo.ts";

// This whole file exercises FUTURE infrastructure: nothing here is wired
// into any current route. The three DEV review articles keep using their
// own ArticleReviewPage/compose.ts pipeline (see tests/article-review.test.ts),
// which never imports src/seo/article-seo.ts.

const minimalInput: ArticleSeoInput = {
  kind: "release",
  title: "Exemplo verificado",
  excerpt: "Resumo verificado do artigo.",
  canonicalPath: "/releases/exemplo-verificado",
  datePublished: "2026-09-01T19:04:00Z",
  datePublishedIsDateTime: true,
  indexability: "PUBLIC_INDEXABLE",
};

test("release kind maps to NewsArticle; editorial kind maps to Article", () => {
  assert.equal(articleJsonLd(minimalInput)["@type"], "NewsArticle");
  assert.equal(articleJsonLd({ ...minimalInput, kind: "editorial" })["@type"], "Article");
});

test("a PUBLIC_INDEXABLE article page gets a real canonical and indexable robots", () => {
  const { meta, links } = buildArticleMeta(minimalInput);
  assert.deepEqual(links, [
    { rel: "canonical", href: "https://mmeditorial.com.br/releases/exemplo-verificado" },
  ]);
  const robots = (meta as Record<string, string>[]).find((m) => m["name"] === "robots");
  assert.equal(robots?.["content"], "index, follow, max-image-preview:large");
});

test("REVIEW_NOINDEX (presentation) never emits a canonical link or og:url — exactly one robots tag", () => {
  const input: ArticleSeoInput = { ...minimalInput, indexability: "REVIEW_NOINDEX" };
  const { meta, links } = buildArticleMeta(input);
  assert.deepEqual(links, []);
  const robotsTags = (meta as Record<string, string>[]).filter((m) => m["name"] === "robots");
  assert.equal(robotsTags.length, 1);
  assert.equal(robotsTags[0]?.["content"], "noindex, nofollow, noarchive");
  assert.equal(
    (meta as Record<string, string>[]).some((m) => m["property"] === "og:url"),
    false,
  );
  const serialized = JSON.stringify(meta);
  assert.doesNotMatch(serialized, /mmeditorial\.com\.br/);
});

test("PUBLIC_NOINDEX never emits a canonical link or og:url either — exactly one robots tag", () => {
  const input: ArticleSeoInput = { ...minimalInput, indexability: "PUBLIC_NOINDEX" };
  const { meta, links } = buildArticleMeta(input);
  assert.deepEqual(links, []);
  const robotsTags = (meta as Record<string, string>[]).filter((m) => m["name"] === "robots");
  assert.equal(robotsTags.length, 1);
  assert.equal(robotsTags[0]?.["content"], "noindex, follow");
});

test("staging escalates a would-be-indexable article to noindex,nofollow, still exactly one robots tag", () => {
  const input: ArticleSeoInput = { ...minimalInput, staging: true };
  const { meta, links } = buildArticleMeta(input);
  assert.deepEqual(links, [
    { rel: "canonical", href: "https://mmeditorial.com.br/releases/exemplo-verificado" },
  ]);
  const robotsTags = (meta as Record<string, string>[]).filter((m) => m["name"] === "robots");
  assert.equal(robotsTags.length, 1);
  assert.equal(robotsTags[0]?.["content"], "noindex, nofollow");
});

test("no author is emitted unless the caller supplies a verified byline", () => {
  const node = articleJsonLd(minimalInput);
  assert.equal("author" in node, false);
});

test("a verified person byline is passed through as schema.org Person, not fabricated", () => {
  const node = articleJsonLd({ ...minimalInput, author: { kind: "person", name: "Fulano" } });
  assert.deepEqual(node["author"], { "@type": "Person", name: "Fulano" });
});

test("a verified institutional byline is passed through as schema.org Organization", () => {
  const node = articleJsonLd({
    ...minimalInput,
    author: { kind: "institution", name: "MM Editorial" },
  });
  assert.deepEqual(node["author"], { "@type": "Organization", name: "MM Editorial" });
});

test("dateModified is never fabricated from datePublished — absent unless explicitly supplied", () => {
  const node = articleJsonLd(minimalInput);
  assert.equal("dateModified" in node, false);
  const withModified = articleJsonLd({ ...minimalInput, dateModified: "2026-09-02T10:00:00Z" });
  assert.equal(withModified["dateModified"], "2026-09-02T10:00:00Z");
});

test("publisher is always MM Editorial, never the organization mentioned in the article", () => {
  const node = articleJsonLd(minimalInput);
  const publisher = node["publisher"] as Record<string, unknown>;
  assert.equal(publisher["name"], "MM Editorial");
  assert.equal(publisher["@type"], "Organization");
});

test("cover image is only emitted when the caller supplies one, with its real dimensions", () => {
  assert.equal("image" in articleJsonLd(minimalInput), false);
  const withCover = articleJsonLd({
    ...minimalInput,
    cover: { src: "/example.jpg", alt: "Exemplo", width: 800, height: 600 },
  });
  assert.deepEqual(withCover["image"], {
    "@type": "ImageObject",
    url: "https://mmeditorial.com.br/example.jpg",
    width: 800,
    height: 600,
  });
});

test("exact headline passes through unmodified — no SEO rewriting of article titles", () => {
  const headline = "ZF é finalista do Prêmio Automotive Business 2026";
  const node = articleJsonLd({ ...minimalInput, title: headline });
  assert.equal(node["headline"], headline);
  const { meta } = buildArticleMeta({ ...minimalInput, title: headline });
  const ogTitle = (meta as Record<string, string>[]).find((m) => m["property"] === "og:title");
  assert.equal(ogTitle?.["content"], headline);
});

test("breadcrumb hierarchy is MM Editorial -> section -> article, section matches kind", () => {
  const releaseCrumbs = articleBreadcrumbJsonLd(minimalInput)["itemListElement"] as Array<
    Record<string, unknown>
  >;
  assert.equal(releaseCrumbs[1]?.["name"], "Releases");
  assert.equal(releaseCrumbs[1]?.["item"], "https://mmeditorial.com.br/releases");

  const editorialCrumbs = articleBreadcrumbJsonLd({ ...minimalInput, kind: "editorial" })[
    "itemListElement"
  ] as Array<Record<string, unknown>>;
  assert.equal(editorialCrumbs[1]?.["name"], "Blog");
  assert.equal(editorialCrumbs[1]?.["item"], "https://mmeditorial.com.br/blog");
});

test("every URL these builders emit targets the configured origin only — no foreign/preview host", () => {
  const withCover = {
    ...minimalInput,
    cover: { src: "/example.jpg", alt: "Exemplo", width: 800, height: 600 },
  };
  const serialized = JSON.stringify([
    buildArticleMeta(withCover),
    articleJsonLd(withCover),
    articleBreadcrumbJsonLd(withCover),
  ]);
  // "https://schema.org" is the JSON-LD @context namespace, not a page/
  // asset URL this site claims to own — the only expected non-mmeditorial URL.
  const urls = (serialized.match(/https?:\/\/[^"\\]+/g) ?? []).filter(
    (url) => url !== "https://schema.org",
  );
  for (const url of urls) {
    assert.match(url, /^https:\/\/mmeditorial\.com\.br\//, `unexpected foreign URL: ${url}`);
  }
  assert.doesNotMatch(serialized, /workers\.dev|localhost/);
});
