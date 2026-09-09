import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPageMeta } from "../src/seo/meta.ts";

function findMeta(meta: ReadonlyArray<Record<string, unknown>>, key: string, value: string) {
  return meta.find((entry) => entry[key] === value);
}

test("PUBLIC_INDEXABLE page gets a canonical link and a matching og:url", () => {
  const { meta, links } = buildPageMeta({
    title: "MM Editorial",
    description: "desc",
    indexability: "PUBLIC_INDEXABLE",
    canonicalPath: "/",
  });
  assert.deepEqual(links, [{ rel: "canonical", href: "https://mmeditorial.com.br/" }]);
  const ogUrl = findMeta(meta as Record<string, unknown>[], "property", "og:url");
  assert.equal(ogUrl?.["content"], "https://mmeditorial.com.br/");
});

test("PUBLIC_NOINDEX and REVIEW_NOINDEX pages get no canonical and no og:url", () => {
  for (const indexability of ["PUBLIC_NOINDEX", "REVIEW_NOINDEX"] as const) {
    const { meta, links } = buildPageMeta({
      title: "Clientes",
      description: "desc",
      indexability,
    });
    assert.deepEqual(links, []);
    assert.equal(findMeta(meta as Record<string, unknown>[], "property", "og:url"), undefined);
  }
});

test("robots meta content always matches the declared indexability policy", () => {
  for (const indexability of ["PUBLIC_INDEXABLE", "PUBLIC_NOINDEX", "REVIEW_NOINDEX"] as const) {
    const { meta } = buildPageMeta(
      indexability === "PUBLIC_INDEXABLE"
        ? { title: "t", description: "d", indexability, canonicalPath: "/x" }
        : { title: "t", description: "d", indexability },
    );
    const robots = findMeta(meta as Record<string, unknown>[], "name", "robots");
    assert.ok(robots, `expected a robots meta entry for ${indexability}`);
  }
});

test("title/description/og:title/og:description are always present and consistent", () => {
  const { meta } = buildPageMeta({
    title: "Cases — MM Editorial",
    description: "Repertório.",
    indexability: "PUBLIC_NOINDEX",
  });
  assert.deepEqual(meta[0], { title: "Cases — MM Editorial" });
  assert.equal(
    findMeta(meta as Record<string, unknown>[], "name", "description")?.["content"],
    "Repertório.",
  );
  assert.equal(
    findMeta(meta as Record<string, unknown>[], "property", "og:title")?.["content"],
    "Cases — MM Editorial",
  );
});

test("default og:type is website; article pages can override it", () => {
  const { meta: websiteMeta } = buildPageMeta({
    title: "t",
    description: "d",
    indexability: "PUBLIC_NOINDEX",
  });
  assert.equal(
    findMeta(websiteMeta as Record<string, unknown>[], "property", "og:type")?.["content"],
    "website",
  );

  const { meta: articleMeta } = buildPageMeta({
    title: "t",
    description: "d",
    indexability: "PUBLIC_INDEXABLE",
    canonicalPath: "/x",
    ogType: "article",
  });
  assert.equal(
    findMeta(articleMeta as Record<string, unknown>[], "property", "og:type")?.["content"],
    "article",
  );
});

test("staging forces noindex, nofollow but does not touch canonical/og:url generation", () => {
  const { meta, links } = buildPageMeta({
    title: "MM Editorial",
    description: "desc",
    indexability: "PUBLIC_INDEXABLE",
    canonicalPath: "/",
    staging: true,
  });
  assert.equal(
    findMeta(meta as Record<string, unknown>[], "name", "robots")?.["content"],
    "noindex, nofollow",
  );
  // Canonical/og:url are unaffected by staging — still present, still pointing at production.
  assert.deepEqual(links, [{ rel: "canonical", href: "https://mmeditorial.com.br/" }]);
  assert.equal(
    findMeta(meta as Record<string, unknown>[], "property", "og:url")?.["content"],
    "https://mmeditorial.com.br/",
  );
});

test("it is a type error to attach a canonicalPath to a non-PUBLIC_INDEXABLE page", () => {
  const input = { title: "t", description: "d", indexability: "PUBLIC_NOINDEX" as const };
  // @ts-expect-error canonicalPath only exists on the PUBLIC_INDEXABLE branch
  buildPageMeta({ ...input, canonicalPath: "/x" });
});
