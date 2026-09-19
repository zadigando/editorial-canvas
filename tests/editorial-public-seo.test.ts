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
test("public Article metadata preserves canonical identity and staging/presentation indexability, with exactly one robots tag", () => {
  for (const [staging, presentation, expected, canonicalExpected] of [
    [false, false, "index, follow, max-image-preview:large", true],
    [true, false, "noindex, nofollow", true],
    [false, true, "noindex, nofollow, noarchive", false],
  ] as const) {
    const head = publicArticleHead(article, { staging, presentation });
    const robotsTags = head.meta.filter((m) => "name" in m && m["name"] === "robots");
    assert.equal(
      robotsTags.length,
      1,
      `expected exactly one robots tag for staging=${staging} presentation=${presentation}`,
    );
    const robots = robotsTags[0];
    assert.ok(robots && "content" in robots);
    assert.equal(robots["content"], expected);
    assert.equal(
      head.links.some((l) => l.rel === "canonical" && l.href.endsWith(article.path)),
      canonicalExpected,
    );
    assert.ok(head.meta.some((m) => "title" in m && m.title.includes(article.title)));
    assert.ok(!head.meta.some((m) => "property" in m && m["property"] === "article:modified_time"));
  }
});

test("presentation-mode Article head never leaks the real canonical origin or public JSON-LD", () => {
  const head = publicArticleHead(article, { staging: false, presentation: true });
  assert.equal(head.links.length, 0);
  assert.equal(
    head.meta.some((m) => "property" in m && m["property"] === "og:url"),
    false,
  );
  assert.equal(
    head.meta.some((m) => "script:ld+json" in m),
    false,
  );
  const serialized = JSON.stringify(head);
  assert.doesNotMatch(serialized, /mmeditorial\.com\.br/);
});

test("public indexable Article head includes exactly one Article/NewsArticle JSON-LD block", () => {
  const head = publicArticleHead(article, { staging: false, presentation: false });
  const jsonLdEntries = head.meta.filter((m) => "script:ld+json" in m);
  assert.equal(jsonLdEntries.length, 1);
  const node = (jsonLdEntries[0] as unknown as { "script:ld+json": Record<string, unknown> })[
    "script:ld+json"
  ];
  assert.equal(node["@type"], "NewsArticle");
  assert.equal(node["mainEntityOfPage"], "https://mmeditorial.com.br/releases/artigo");
});
