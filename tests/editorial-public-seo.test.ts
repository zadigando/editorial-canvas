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
  editorialDate: null,
};
test("empty summary: SEO description/OG/Twitter use the source-derived excerpt; the article's own summary stays empty", () => {
  const emptySummaryArticle: PublicArticle = {
    ...article,
    summary: "",
    document: {
      version: 2,
      blocks: [{ type: "paragraph", content: [{ type: "text", text: "Corpo real do artigo." }] }],
    },
  };
  const head = publicArticleHead(emptySummaryArticle, { staging: false, presentation: false });
  const description = head.meta.find((m) => "name" in m && m["name"] === "description");
  const ogDescription = head.meta.find(
    (m) => "property" in m && m["property"] === "og:description",
  );
  assert.ok(description && "content" in description);
  assert.equal(description["content"], "Corpo real do artigo.");
  assert.ok(ogDescription && "content" in ogDescription);
  assert.equal(ogDescription["content"], "Corpo real do artigo.");
  assert.notEqual(description["content"], "");
  assert.equal(emptySummaryArticle.summary, "");
});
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
