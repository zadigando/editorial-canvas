// MM Editorial — Editorial Date Slice C: public chronology, display fallback,
// and SEO precision. Builds on Slices A (domain/persistence) and B (admin
// authoring) — both locked. No admin UI, no backfill, no migration work here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { publicArticleHead } from "../src/public-editorial/seo.ts";
import { publicArticleDate } from "../src/lib/format.ts";
import { composePublicHome } from "../src/public-home/compose.ts";
import { CorruptPersistedDataError } from "../src/server/editorial/persistence/errors.ts";
import type { PublicArticleItem, PublicArticle } from "../src/public-editorial/contracts.ts";

function source(path: string) {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

const document: EditorialDocument = {
  version: 2,
  blocks: [{ type: "paragraph", content: [{ type: "text", text: "Corpo publicado." }] }],
};
function metadata(title: string, overrides: { editorialDate?: string } = {}) {
  return {
    title,
    summary: `Resumo de ${title}`,
    organizationRefs: [],
    caseIds: [],
    eventIds: [],
    taxonomyRefs: [],
    ...overrides,
  };
}

async function fixture() {
  const local = await withEphemeralLocalD1();
  const services = createEditorialServices(local.db);
  const run = <T>(fn: () => T) =>
    runWithEditorialRuntimeEnv({ EDITORIAL_DB: local.db }, fn, new Request("https://s.example/"));
  async function publish(
    id: string,
    kind: "release" | "editorial",
    editorialDate: string | undefined,
    now: string,
  ) {
    await services.drafts.create({
      contentId: id,
      kind,
      metadata: metadata(id, editorialDate !== undefined ? { editorialDate } : {}),
      document,
      now,
    });
    const outcome = await services.lifecycle.publish(id, 1, "qa", now);
    assert.ok(outcome.ok, JSON.stringify(outcome));
  }
  return { local, services, run, publish };
}

// ========================= 1-2. CONTRACT EXPOSURE =========================

test("1. PublicArticle exposes editorialDate for the detail read", async () => {
  const f = await fixture();
  try {
    await f.publish("release-1", "release", "2019-03-15", "2026-09-01T12:00:00Z");
    const article = await f.run(() => f.services.publicArticles.get("/releases/release-1"));
    assert.equal(article?.editorialDate, "2019-03-15");
  } finally {
    await f.local.close();
  }
});

test("2. an Article with no editorialDate reads back as null — full backward compatibility", async () => {
  const f = await fixture();
  try {
    await f.publish("release-2", "release", undefined, "2026-09-01T12:00:00Z");
    const article = await f.run(() => f.services.publicArticles.get("/releases/release-2"));
    assert.equal(article?.editorialDate, null);
    const list = await f.run(() => f.services.publicArticles.list("release"));
    assert.equal(list.find((i) => i.path === "/releases/release-2")?.editorialDate, null);
  } finally {
    await f.local.close();
  }
});

// =================== 3-5. VISIBLE DATE FALLBACK LOGIC ===================

test("3/4. publicArticleDate prefers editorialDate for both Release and Blog", () => {
  const releaseItem = { editorialDate: "2019-03-15", publishedAt: "2026-09-01T12:00:00Z" };
  const blogItem = { editorialDate: "2021-07-04", publishedAt: "2026-09-01T12:00:00Z" };
  assert.equal(publicArticleDate(releaseItem), "2019-03-15");
  assert.equal(publicArticleDate(blogItem), "2021-07-04");
});

test("5. publicArticleDate falls back to publishedAt when editorialDate is absent (null or undefined)", () => {
  assert.equal(
    publicArticleDate({ editorialDate: null, publishedAt: "2026-09-01T12:00:00Z" }),
    "2026-09-01T12:00:00Z",
  );
  assert.equal(publicArticleDate({ publishedAt: "2026-09-01T12:00:00Z" }), "2026-09-01T12:00:00Z");
});

test("visible date wiring: ArticlePage and ArticleContent route through publicArticleDate, never a second ad-hoc branch", () => {
  const page = source("src/public-editorial/ArticlePage.tsx");
  assert.equal((page.match(/publicArticleDate\(/g) ?? []).length, 2);
  assert.doesNotMatch(page, /item\.publishedAt(?!\s*[,)])/);
  const content = source("src/rendering/article/ArticleContent.ts");
  assert.match(content, /publicArticleDate\(/);
});

// ==================== 6-9. ARCHIVE ORDERING (CHRONOLOGY) ====================

test("6. the Release archive orders by editorialDate descending, not publish/event order", async () => {
  const f = await fixture();
  try {
    // Published in the OPPOSITE order of their editorial dates.
    await f.publish("r-old", "release", "2019-01-01", "2026-09-01T12:00:00Z");
    await f.publish("r-new", "release", "2024-06-01", "2026-09-01T12:00:01Z");
    const list = await f.run(() => f.services.publicArticles.list("release"));
    assert.deepEqual(
      list.map((i) => i.path),
      ["/releases/r-new", "/releases/r-old"],
    );
  } finally {
    await f.local.close();
  }
});

test("7. the Blog archive orders by editorialDate descending", async () => {
  const f = await fixture();
  try {
    await f.publish("b-old", "editorial", "2020-05-01", "2026-09-01T12:00:00Z");
    await f.publish("b-new", "editorial", "2023-08-01", "2026-09-01T12:00:01Z");
    const list = await f.run(() => f.services.publicArticles.list("editorial"));
    assert.deepEqual(
      list.map((i) => i.path),
      ["/blog/b-new", "/blog/b-old"],
    );
  } finally {
    await f.local.close();
  }
});

test("8. two Articles sharing the same editorialDate break the tie by event_id descending", async () => {
  const f = await fixture();
  try {
    await f.publish("r-first", "release", "2022-01-01", "2026-09-01T12:00:00Z");
    await f.publish("r-second", "release", "2022-01-01", "2026-09-01T12:00:01Z");
    const list = await f.run(() => f.services.publicArticles.list("release"));
    // r-second published later (higher event_id) wins the tie.
    assert.deepEqual(
      list.map((i) => i.path),
      ["/releases/r-second", "/releases/r-first"],
    );
  } finally {
    await f.local.close();
  }
});

test("9. republishing an old Article does not promote it ahead of newer editorial content", async () => {
  const f = await fixture();
  try {
    await f.publish("r-old2", "release", "2020-01-01", "2026-09-01T12:00:00Z");
    await f.publish("r-new2", "release", "2024-01-01", "2026-09-01T12:00:01Z");
    let list = await f.run(() => f.services.publicArticles.list("release"));
    assert.deepEqual(
      list.map((i) => i.path),
      ["/releases/r-new2", "/releases/r-old2"],
    );
    // Republish the OLD article with a trivial change — its own publish
    // event becomes the most recent of the two, but editorialDate is
    // unchanged.
    const draft = await f.services.drafts.get("r-old2");
    await f.services.drafts.save({
      contentId: "r-old2",
      expectedVersion: draft!.version,
      metadata: draft!.metadata,
      document,
      now: "2026-09-01T12:00:02Z",
    });
    const republished = await f.services.drafts.get("r-old2");
    const outcome = await f.services.lifecycle.publish(
      "r-old2",
      republished!.version,
      "qa",
      "2026-09-01T12:00:03Z",
    );
    assert.ok(outcome.ok);
    list = await f.run(() => f.services.publicArticles.list("release"));
    assert.deepEqual(
      list.map((i) => i.path),
      ["/releases/r-new2", "/releases/r-old2"],
    );
  } finally {
    await f.local.close();
  }
});

// ================= 10. SERVER-SIDE PAGINATION AFTER REORDERING =================

test("10. real server-side pagination (COUNT + LIMIT/OFFSET) stays correct and deterministic under editorial ordering", async () => {
  const f = await fixture();
  try {
    // Publish 8 Releases in an order SCRAMBLED relative to their editorial
    // dates, so a passing test proves SQL-level reordering, not an
    // accidental match with creation order.
    const dates = [
      "2019-06-01",
      "2024-01-01",
      "2020-03-01",
      "2023-11-01",
      "2021-07-01",
      "2022-09-01",
      "2018-02-01",
      "2025-05-01",
    ];
    for (let i = 0; i < 8; i++)
      await f.publish(`p-${i}`, "release", dates[i], `2026-09-01T12:00:0${i}Z`);
    const expectedOrder = dates
      .map((date, index) => ({ date, path: `/releases/p-${index}` }))
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
      .map((item) => item.path);
    const page1 = await f.run(() => f.services.publicArticles.listPage("release", 1, 6));
    const page2 = await f.run(() => f.services.publicArticles.listPage("release", 2, 6));
    assert.equal(page1.total, 8);
    assert.equal(page1.totalPages, 2);
    assert.equal(page1.items.length, 6);
    assert.equal(page2.items.length, 2);
    assert.deepEqual(
      [...page1.items, ...page2.items].map((i) => i.path),
      expectedOrder,
    );
    // No overlap between pages.
    const page1Paths = new Set(page1.items.map((i) => i.path));
    assert.ok(page2.items.every((i) => !page1Paths.has(i.path)));
  } finally {
    await f.local.close();
  }
});

// ========================= 11-12. HOME =========================

test("11. Home's listRecent uses editorial chronology, same as the archive", async () => {
  const f = await fixture();
  try {
    await f.publish("h-old", "release", "2019-01-01", "2026-09-01T12:00:00Z");
    await f.publish("h-new", "editorial", "2024-01-01", "2026-09-01T12:00:01Z");
    const recent = await f.run(() => f.services.publicArticles.listRecent(10));
    assert.deepEqual(
      recent.map((i) => i.path),
      ["/blog/h-new", "/releases/h-old"],
    );
  } finally {
    await f.local.close();
  }
});

test("12. Home stream item date uses editorialDate ?? publishedAt, never updatedAt", () => {
  const item: PublicArticleItem = {
    path: "/releases/x",
    kind: "release",
    title: "X",
    summary: "",
    publishedAt: "2020-01-01T00:00:00Z",
    updatedAt: "2026-09-01T00:00:00Z",
    editorialDate: "2019-03-15",
  };
  const home = composePublicHome({ organizations: [], cases: [], articles: [item] });
  assert.equal(home.articles[0]?.date, "2019-03-15");

  const noEditorialDate: PublicArticleItem = { ...item, editorialDate: null };
  const homeFallback = composePublicHome({
    organizations: [],
    cases: [],
    articles: [noEditorialDate],
  });
  assert.equal(homeFallback.articles[0]?.date, "2020-01-01T00:00:00Z");

  const compose = source("src/public-home/compose.ts");
  assert.doesNotMatch(compose, /date:\s*item\.updatedAt/);
});

// ========================= 13-15. SEO PRECISION =========================

function baseArticle(overrides: Partial<PublicArticle> = {}): PublicArticle {
  return {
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
    ...overrides,
  };
}

function metaEntries(head: ReturnType<typeof publicArticleHead>) {
  return head.meta as unknown as Record<string, unknown>[];
}

test("13. JSON-LD datePublished uses the YYYY-MM-DD editorialDate when present", () => {
  const head = publicArticleHead(baseArticle({ editorialDate: "2019-03-15" }), {
    staging: false,
    presentation: false,
  });
  const jsonLd = metaEntries(head).find((entry) => "script:ld+json" in entry);
  const node = jsonLd?.["script:ld+json"] as Record<string, unknown> | undefined;
  assert.equal(node?.["datePublished"], "2019-03-15");
});

test("14. no synthetic T00:00:00Z (or any fabricated time/timezone) is ever generated for a calendar-only editorialDate", () => {
  const head = publicArticleHead(baseArticle({ editorialDate: "2019-03-15" }), {
    staging: false,
    presentation: false,
  });
  const serialized = JSON.stringify(head.meta);
  assert.doesNotMatch(serialized, /2019-03-15T/);
  // article:published_time (a datetime-only Open Graph tag) must be
  // omitted entirely for a calendar-only date, not fabricated.
  const publishedTimeTag = metaEntries(head).find(
    (entry) => entry["property"] === "article:published_time",
  );
  assert.equal(publishedTimeTag, undefined);
});

test("15. SEO falls back to the technical publishedAt datetime, with article:published_time present, when editorialDate is absent", () => {
  const head = publicArticleHead(baseArticle(), { staging: false, presentation: false });
  const jsonLd = metaEntries(head).find((entry) => "script:ld+json" in entry);
  const node = jsonLd?.["script:ld+json"] as Record<string, unknown> | undefined;
  assert.equal(node?.["datePublished"], "2026-09-09T12:00:00Z");
  const publishedTimeTag = metaEntries(head).find(
    (entry) => entry["property"] === "article:published_time",
  );
  assert.equal(publishedTimeTag?.["content"], "2026-09-09T12:00:00Z");
});

// ===================== 16. PROJECTION CORRUPTION FAILS CLOSED =====================

test("16. a tampered article_publication_head.editorial_date that disagrees with the immutable revision is rejected as corrupt", async () => {
  const f = await fixture();
  try {
    await f.publish("tampered", "release", "2019-03-15", "2026-09-01T12:00:00Z");
    // Sanity: reads fine before tampering.
    assert.equal(
      (await f.run(() => f.services.publicArticles.get("/releases/tampered")))?.editorialDate,
      "2019-03-15",
    );
    // Tamper ONLY the denormalized projection column, in this ephemeral
    // test DB — the immutable revision's own article_json is untouched.
    await f.local.db
      .prepare("UPDATE article_publication_head SET editorial_date = ? WHERE content_id = ?")
      .bind("2099-01-01", "tampered")
      .run();
    await assert.rejects(
      () => f.run(() => f.services.publicArticles.get("/releases/tampered")),
      CorruptPersistedDataError,
    );
    await assert.rejects(
      () => f.run(() => f.services.publicArticles.list("release")),
      CorruptPersistedDataError,
    );
  } finally {
    await f.local.close();
  }
});
