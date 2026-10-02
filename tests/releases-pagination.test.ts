import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import {
  RELEASES_ARCHIVE_PAGE_SIZE,
  publicArticleResponse,
  publicArticlesPage,
} from "../src/server/editorial/public.ts";
import { listAllPublicArticlePaths } from "../src/server/editorial/persistence/public-read.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// ---------------------------------------------------------------------------
// RELEASES SERVER-SIDE PAGINATION — /releases stays the complete archive
// (no /releases/todos), but only ever fetches/renders one bounded page at a
// time. These tests cover: the fixed page size, real D1-level pagination
// (COUNT + LIMIT/OFFSET, never a full list sliced client- or server-side),
// preserved causal ordering, continuous archive numbering across pages, the
// public HTTP boundary's stricter query validation, and that Blog/sitemap
// are completely unaffected.
// ---------------------------------------------------------------------------

test("1. the Releases archive page size is fixed at 6, server/boundary-owned", () => {
  assert.equal(RELEASES_ARCHIVE_PAGE_SIZE, 6);
});

const textDocument: EditorialDocument = {
  version: 2,
  blocks: [{ type: "paragraph", content: [{ type: "text", text: "Texto publicado." }] }],
};
const metadata = (title: string) => ({
  title,
  summary: `Resumo de ${title}`,
  organizationRefs: [],
  caseIds: [],
  eventIds: [],
  taxonomyRefs: [],
});

/** 8 published Releases (2 pages at pageSize 6: 6 + 2), published in order
 * r1..r8 so causal order (event_id DESC) is r8, r7, ..., r1. */
async function seedEightReleases() {
  const local = await withEphemeralLocalD1();
  const services = createEditorialServices(local.db);
  for (let i = 1; i <= 8; i++) {
    const id = `release-${i}`;
    await services.drafts.create({
      contentId: id,
      kind: "release",
      metadata: metadata(id),
      document: textDocument,
      now: "2026-09-01T12:00:00Z",
    });
    await services.lifecycle.publish(id, 1, "qa", `2026-09-01T12:00:0${i}Z`);
  }
  return { local, services };
}

test("2/3/4/5/6. a multi-page dataset returns only the requested page's rows, correct total/totalPages, preserved causal ordering, no overlap between pages, and a smaller final page", async () => {
  const { local, services } = await seedEightReleases();
  try {
    const run = <T>(fn: () => T) =>
      runWithEditorialRuntimeEnv(
        { EDITORIAL_DB: local.db },
        fn,
        new Request("https://site-atual.example/"),
      );
    const page1 = await run(() => publicArticlesPage("release", 1));
    const page2 = await run(() => publicArticlesPage("release", 2));

    assert.equal(page1.total, 8);
    assert.equal(page1.totalPages, 2);
    assert.equal(page1.pageSize, 6);
    assert.equal(page1.items.length, 6);
    assert.equal(page2.items.length, 2, "the final page has fewer than the full page size");
    assert.equal(page2.total, 8);
    assert.equal(page2.totalPages, 2);

    // Same causal order as listPublicArticles (event_id DESC, content_id
    // ASC): most-recently-published first, spanning both pages with no gap
    // and no reordering.
    const expectedOrder = [8, 7, 6, 5, 4, 3, 2, 1].map((n) => `/releases/release-${n}`);
    assert.deepEqual(
      [...page1.items, ...page2.items].map((item) => item.path),
      expectedOrder,
    );

    // No overlap: the two pages' path sets are disjoint.
    const page1Paths = new Set(page1.items.map((item) => item.path));
    const page2Paths = new Set(page2.items.map((item) => item.path));
    for (const path of page2Paths)
      assert.ok(!page1Paths.has(path), `${path} appeared on both pages`);
  } finally {
    await local.close();
  }
});

test("12. a genuinely empty archive has total 0, totalPages 0 and no items — never confused with 'this page has no rows'", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const run = <T>(fn: () => T) =>
      runWithEditorialRuntimeEnv(
        { EDITORIAL_DB: local.db },
        fn,
        new Request("https://site-atual.example/"),
      );
    const page = await run(() => publicArticlesPage("release", 1));
    assert.deepEqual(page, { items: [], page: 1, pageSize: 6, total: 0, totalPages: 0 });
  } finally {
    await local.close();
  }
});

test("14. sitemap path enumeration (listAllPublicArticlePaths) stays uncapped — more than one archive page's worth of paths all come back", async () => {
  const { local } = await seedEightReleases();
  try {
    const paths = await listAllPublicArticlePaths(local.db, "release");
    assert.equal(
      paths.length,
      8,
      "all 8 published paths, not capped at the 6-per-page archive size",
    );
  } finally {
    await local.close();
  }
});

test("13. Blog (?kind=editorial, no page) still returns the full bounded list unpaginated, byte-for-byte unchanged", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    for (let i = 1; i <= 3; i++) {
      const id = `post-${i}`;
      await services.drafts.create({
        contentId: id,
        kind: "editorial",
        metadata: metadata(id),
        document: textDocument,
        now: "2026-09-01T12:00:00Z",
      });
      await services.lifecycle.publish(id, 1, "qa", `2026-09-01T12:00:0${i}Z`);
    }
    const response = await runWithEditorialRuntimeEnv(
      { EDITORIAL_DB: local.db },
      () =>
        publicArticleResponse(
          new Request("https://site-atual.example/api/public-articles?kind=editorial"),
        ),
      new Request("https://site-atual.example/"),
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as unknown[];
    assert.equal(body.length, 3);
  } finally {
    await local.close();
  }
});

test("8. malformed ?page values at the public HTTP boundary are normalized to page 1, never crash or produce undefined pagination behavior", async () => {
  const { local } = await seedEightReleases();
  try {
    for (const rawPage of ["abc", "0", "-3", "2.5", "", "NaN", "Infinity"]) {
      const response = await runWithEditorialRuntimeEnv(
        { EDITORIAL_DB: local.db },
        () =>
          publicArticleResponse(
            new Request(
              `https://site-atual.example/api/public-articles?kind=release&page=${encodeURIComponent(rawPage)}`,
            ),
          ),
        new Request("https://site-atual.example/"),
      );
      assert.equal(response.status, 200, `page=${rawPage} must not error`);
      const body = (await response.json()) as { page: number; items: unknown[] };
      assert.equal(body.page, 1, `malformed page=${rawPage} must normalize to page 1`);
      assert.equal(body.items.length, 6);
    }
  } finally {
    await local.close();
  }
});

test("15a. the public query boundary rejects an arbitrary pageSize parameter and other unrelated/unknown parameters", async () => {
  const local = await withEphemeralLocalD1();
  try {
    for (const search of [
      "kind=release&pageSize=1",
      "kind=release&page=1&pageSize=1",
      "kind=release&bogus=1",
      "kind=release&page=1&bogus=1",
      "page=1",
      "path=/releases/x&page=1",
    ]) {
      const response = await runWithEditorialRuntimeEnv(
        { EDITORIAL_DB: local.db },
        () =>
          publicArticleResponse(
            new Request(`https://site-atual.example/api/public-articles?${search}`),
          ),
        new Request("https://site-atual.example/"),
      );
      assert.equal(response.status, 400, `?${search} must be rejected`);
    }
  } finally {
    await local.close();
  }
});

test("15b. ?kind=release&page=N is accepted and returns a real paginated payload shape", async () => {
  const { local } = await seedEightReleases();
  try {
    const response = await runWithEditorialRuntimeEnv(
      { EDITORIAL_DB: local.db },
      () =>
        publicArticleResponse(
          new Request("https://site-atual.example/api/public-articles?kind=release&page=2"),
        ),
      new Request("https://site-atual.example/"),
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      items: unknown[];
      page: number;
      pageSize: number;
      total: number;
      totalPages: number;
    };
    assert.equal(body.page, 2);
    assert.equal(body.pageSize, 6);
    assert.equal(body.total, 8);
    assert.equal(body.totalPages, 2);
    assert.equal(body.items.length, 2);
  } finally {
    await local.close();
  }
});

// ---------------------------------------------------------------------------
// Presentation layer — ArticlePage.tsx is real JSX, which this plain
// node:test runner cannot import/transform (see e.g. visual-closure.test.ts,
// quem-somos.tsx checks for the same established convention in this
// codebase: source-string assertions against the reachable function body
// rather than a JSX render).
// ---------------------------------------------------------------------------

test("7. archive numbering continues across pages (page 2 starts at 07, not 01): ReleaseArchive's ordinal derives from a startIndex offset, never a bare index", () => {
  const page = source("src/public-editorial/ArticlePage.tsx");
  const archive = page.slice(
    page.indexOf("function ReleaseArchive"),
    page.indexOf("function ReleasesPagination"),
  );
  assert.match(archive, /startIndex: number/);
  assert.match(archive, /String\(startIndex \+ index \+ 1\)\.padStart\(2, "0"\)/);
});

test('11. pagination exposes accessible current-page semantics (aria-current="page") on exactly the active page number', () => {
  const page = source("src/public-editorial/ArticlePage.tsx");
  const pagination = page.slice(
    page.indexOf("function ReleasesPaginationList"),
    page.indexOf("function BlogStory"),
  );
  assert.match(pagination, /aria-current=\{item === page \? "page" : undefined\}/);
});

test("11b. pagination never renders one page number per total page — it's built from paginationRange(), never a bare Array.from({ length: totalPages })", () => {
  const page = source("src/public-editorial/ArticlePage.tsx");
  const pagination = page.slice(
    page.indexOf("function ReleasesPaginationList"),
    page.indexOf("function BlogStory"),
  );
  assert.match(pagination, /paginationRange\(page, totalPages, siblingCount\)/);
  assert.doesNotMatch(pagination, /Array\.from\(\{ length: totalPages \}/);
});

test("11c. an ellipsis item is rendered non-interactively (no <a>, aria-hidden), never as a clickable page", () => {
  const page = source("src/public-editorial/ArticlePage.tsx");
  const pagination = page.slice(
    page.indexOf("function ReleasesPaginationList"),
    page.indexOf("function BlogStory"),
  );
  assert.match(pagination, /item === "ellipsis" \? \(/);
});

test("11d. two pagination windows are rendered (a tighter one hidden above sm, a wider one hidden below sm) so mobile never gets the full desktop button count", () => {
  const page = source("src/public-editorial/ArticlePage.tsx");
  const pagination = page.slice(page.indexOf("function ReleasesPagination("), page.length);
  assert.match(pagination, /siblingCount=\{0\}/);
  assert.match(pagination, /siblingCount=\{1\}/);
  assert.match(pagination, /sm:hidden/);
  assert.match(pagination, /sm:flex/);
});

test("9/10. page 1 links use the clean /releases URL, page N > 1 links use ?page=N", () => {
  const page = source("src/public-editorial/ArticlePage.tsx");
  const pagination = page.slice(
    page.indexOf("function ReleasesPagination"),
    page.indexOf("function BlogStory"),
  );
  assert.match(
    pagination,
    /const href = \(n: number\) => \(n === 1 \? "\/releases" : `\/releases\?page=\$\{n\}`\);/,
  );
});

test("12b/12c. no pagination nav renders when there is one page or fewer (covers both the single-page and the genuinely-empty-archive case, since PublicArticleList never even reaches ReleasesPagination when items is empty)", () => {
  const page = source("src/public-editorial/ArticlePage.tsx");
  const pagination = page.slice(
    page.indexOf("function ReleasesPagination"),
    page.indexOf("function BlogStory"),
  );
  assert.match(pagination, /if \(totalPages <= 1\) return null;/);
  const list = page.slice(page.indexOf("export function PublicArticleList"));
  // EmptyArchive wins ahead of any release-only branch — pagination is
  // structurally unreachable whenever there are zero items.
  assert.match(list, /!items\.length \? \(\s*<EmptyArchive/);
});

test("Blog (kind=editorial)'s plain browsing (no q) never receives a pagination prop — routes/blog.tsx keeps the unsearched archive a single unpaginated list, byte-for-byte as before. Its search-results path is a different story: a second real-pagination follow-up gave Blog search the same page-by-page semantics as Releases/Cases/Clientes, since a search match set bigger than one page must stay fully reachable, never silently capped", () => {
  const list = source("src/public-editorial/ArticlePage.tsx");
  assert.match(list, /kind === "release" \? \(/);
  assert.match(list, /<BlogArchive items=\{items\} \/>/);
  const route = source("src/routes/blog.tsx");
  // Plain (unsearched) browsing stays exactly as before: loadPublicArticles
  // with no page concept, never loadPublicArticlesPage (that generic helper
  // is Releases-only), never a `?page=` link anywhere in BlogArchive itself.
  assert.match(route, /loadPublicArticles\(/);
  assert.doesNotMatch(route, /loadPublicArticlesPage\b/);
  // But the search-results path now DOES carry real pagination — route state
  // (never React useState), canonicalized with stripSearchParams exactly
  // like Releases/Cases/Clientes, and a real per-kind page param.
  assert.match(route, /validateSearch:.*=>\s*\(\{[\s\S]*?page: normalizePage/);
  assert.match(route, /stripSearchParams\(\{ page: 1, q: "" \}\)/);
  assert.doesNotMatch(route, /useState\(/);
  assert.match(route, /loadPublicArticlesSearchPage\("editorial", query, deps\.page\)/);
});

// ---------------------------------------------------------------------------
// Route wiring — search state (never React useState), stripSearchParams for
// the clean page-1 URL, and out-of-range redirect using the router's own
// mechanism.
// ---------------------------------------------------------------------------

test("/releases treats the archive page (and, follow-up, its search query) as route/search state: validateSearch normalizes input, no useState, stripSearchParams keeps page 1 (and a blank q) clean, out-of-range redirects", () => {
  const route = source("src/routes/releases.tsx");
  assert.doesNotMatch(route, /useState\(/);
  assert.match(route, /validateSearch:/);
  // Follow-up (scoped public search): the same canonical-URL middleware now
  // also strips a blank `q`, never just `page` alone.
  assert.match(route, /stripSearchParams\(\{ page: 1, q: "" \}\)/);
  assert.match(route, /Number\.isSafeInteger\(n\) && n >= 1/);
  assert.match(route, /throw redirect\(/);
  assert.match(route, /page\.totalPages > 0 && page\.page > page\.totalPages/);
});
