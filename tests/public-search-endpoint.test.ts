import assert from "node:assert/strict";
import { test } from "node:test";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import { createArticleDraft } from "../src/server/editorial/persistence/article-drafts.ts";
import { publishSavedDraft } from "../src/server/editorial/persistence/lifecycle.ts";
import { publicSearchResponse } from "../src/server/editorial/public-search.ts";
import { runWithEditorialRuntimeEnv } from "../src/server/editorial/runtime/index.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";

const now = "2026-10-01T10:00:00Z";
const actor = "cloudflare-access:https://example.cloudflareaccess.com#editor";

function paragraphDocument(text: string): EditorialDocument {
  return { version: 2, blocks: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

async function fixture() {
  const local = await withEphemeralLocalD1();
  return {
    local,
    run: <T>(fn: () => T) =>
      runWithEditorialRuntimeEnv(
        { EDITORIAL_DB: local.db },
        fn,
        new Request("https://example.test/"),
      ),
  };
}

async function publishArticle(
  f: Awaited<ReturnType<typeof fixture>>,
  id: string,
  title: string,
  kind: "release" | "editorial" = "release",
) {
  await createArticleDraft(f.local.db, {
    contentId: id,
    kind,
    metadata: { title, organizationRefs: [], caseIds: [], eventIds: [], taxonomyRefs: [] },
    document: paragraphDocument("corpo de teste"),
    now,
  });
  await f.run(() => publishSavedDraft(f.local.db, id, 1, actor, now));
}

test("public-search endpoint: GET-only, rejects unknown/missing params with 400", async () => {
  const f = await fixture();
  try {
    const post = await f.run(() =>
      publicSearchResponse(
        new Request("https://example.test/api/public-search?scope=release&q=zf", {
          method: "POST",
        }),
      ),
    );
    assert.equal(post.status, 405);
    assert.equal(post.headers.get("Allow"), "GET");

    const missingQ = await f.run(() =>
      publicSearchResponse(new Request("https://example.test/api/public-search?scope=release")),
    );
    assert.equal(missingQ.status, 400);

    const badScope = await f.run(() =>
      publicSearchResponse(new Request("https://example.test/api/public-search?scope=bogus&q=zf")),
    );
    assert.equal(badScope.status, 400);

    const extraParam = await f.run(() =>
      publicSearchResponse(
        new Request("https://example.test/api/public-search?scope=release&q=zf&extra=1"),
      ),
    );
    assert.equal(extraParam.status, 400);
  } finally {
    await f.local.close();
  }
});

test("public-search endpoint: preview shape, noindex/no-store headers, servingOrigin attached", async () => {
  const f = await fixture();
  try {
    await publishArticle(f, "zf-release", "Grupo ZF comunicação corporativa");
    const response = await f.run(() =>
      publicSearchResponse(
        new Request("https://example.test/api/public-search?scope=release&q=zf"),
      ),
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(response.headers.get("X-Robots-Tag"), "noindex, nofollow");
    const body = (await response.json()) as { items: { title: string; servingOrigin?: string }[] };
    assert.equal(body.items.length, 1);
    assert.equal(body.items[0]?.title, "Grupo ZF comunicação corporativa");
    assert.ok(body.items[0]?.servingOrigin);
  } finally {
    await f.local.close();
  }
});

test("public-search endpoint: full-results page shape mirrors Releases pagination (items/page/pageSize/total/totalPages)", async () => {
  const f = await fixture();
  try {
    for (let i = 0; i < 3; i++) await publishArticle(f, `zf-${i}`, `Release ZF ${i}`);
    const response = await f.run(() =>
      publicSearchResponse(
        new Request("https://example.test/api/public-search?scope=release&q=zf&page=1"),
      ),
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      items: unknown[];
      page: number;
      pageSize: number;
      total: number;
      totalPages: number;
    };
    assert.equal(body.page, 1);
    assert.equal(body.total, 3);
    assert.equal(body.items.length, 3);
  } finally {
    await f.local.close();
  }
});

test("public-search endpoint: Blog (editorial scope) search results are genuinely paginated server-side — a 14-match term is never silently truncated to one page, and page 2 reaches the remaining items", async () => {
  const f = await fixture();
  try {
    for (let i = 0; i < 14; i++) {
      await publishArticle(f, `post-${i}`, `Artigo ZF número ${i}`, "editorial");
    }
    const pageOne = await f.run(() =>
      publicSearchResponse(
        new Request("https://example.test/api/public-search?scope=editorial&q=zf&page=1"),
      ),
    );
    const bodyOne = (await pageOne.json()) as {
      items: unknown[];
      page: number;
      pageSize: number;
      total: number;
      totalPages: number;
    };
    assert.equal(bodyOne.total, 14);
    assert.equal(bodyOne.pageSize, 12);
    assert.equal(bodyOne.totalPages, 2);
    assert.equal(bodyOne.items.length, 12);

    const pageTwo = await f.run(() =>
      publicSearchResponse(
        new Request("https://example.test/api/public-search?scope=editorial&q=zf&page=2"),
      ),
    );
    const bodyTwo = (await pageTwo.json()) as { items: unknown[]; page: number };
    assert.equal(bodyTwo.page, 2);
    assert.equal(bodyTwo.items.length, 2);
  } finally {
    await f.local.close();
  }
});

test("public-search endpoint: blank query returns an empty result, not an error or the full archive", async () => {
  const f = await fixture();
  try {
    await publishArticle(f, "any", "Qualquer título");
    const response = await f.run(() =>
      publicSearchResponse(
        new Request(
          `https://example.test/api/public-search?scope=release&q=${encodeURIComponent("   ")}`,
        ),
      ),
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as { items: unknown[] };
    assert.deepEqual(body.items, []);
  } finally {
    await f.local.close();
  }
});

test("public-search endpoint: every scope is independently reachable (release, editorial, case, organization)", async () => {
  const f = await fixture();
  try {
    for (const scope of ["release", "editorial", "case", "organization"]) {
      const response = await f.run(() =>
        publicSearchResponse(
          new Request(`https://example.test/api/public-search?scope=${scope}&q=zf`),
        ),
      );
      assert.equal(response.status, 200, `scope=${scope} should return 200`);
    }
  } finally {
    await f.local.close();
  }
});
