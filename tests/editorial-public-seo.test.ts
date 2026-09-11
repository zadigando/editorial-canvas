import assert from "node:assert/strict";
import { test } from "node:test";
import { publicArticleHead } from "../src/public-editorial/seo.ts";
import type { PublicArticle } from "../src/public-editorial/contracts.ts";
const article: PublicArticle = {
  path: "/releases/artigo",
  kind: "release",
  title: "Título verificado",
  summary: "Resumo verificado",
  document: { version: 2, blocks: [] },
  byline: null,
  relatedCases: [],
  publishedAt: "2026-09-09T12:00:00Z",
  updatedAt: "2026-09-09T12:00:00Z",
};
test("public Article metadata preserves canonical identity and staging/presentation indexability", () => {
  for (const [staging, presentation, expected] of [
    [false, false, "index, follow, max-image-preview:large"],
    [true, false, "noindex, nofollow"],
    [false, true, "noindex, nofollow, noarchive"],
  ] as const) {
    const head = publicArticleHead(article, { staging, presentation });
    const robots = head.meta.filter((m) => "name" in m && m["name"] === "robots").at(-1);
    assert.ok(robots && "content" in robots);
    assert.equal(robots["content"], expected);
    assert.ok(head.links.some((l) => l.rel === "canonical" && l.href.endsWith(article.path)));
    assert.ok(head.meta.some((m) => "title" in m && m.title.includes(article.title)));
    assert.ok(!head.meta.some((m) => "property" in m && m["property"] === "article:modified_time"));
  }
});
