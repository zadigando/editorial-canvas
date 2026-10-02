import assert from "node:assert/strict";
import { test } from "node:test";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import { createArticleDraft } from "../src/server/editorial/persistence/article-drafts.ts";
import { createCaseDraft, publishCase } from "../src/server/editorial/persistence/cases.ts";
import {
  createOrganizationDraft,
  publishOrganization,
} from "../src/server/editorial/persistence/organizations.ts";
import {
  publishSavedDraft,
  withdrawSavedDraft,
} from "../src/server/editorial/persistence/lifecycle.ts";
import {
  searchPublicArticlesPage,
  searchPublicArticlesPreview,
  searchPublicCasesPreview,
  searchPublicOrganizationsPreview,
  SEARCH_PREVIEW_LIMIT,
} from "../src/server/editorial/persistence/search.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";

const now = "2026-10-01T10:00:00Z";
const actor = "cloudflare-access:https://example.cloudflareaccess.com#editor";

function paragraphDocument(text: string): EditorialDocument {
  return { version: 2, blocks: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

async function publishArticle(
  db: Awaited<ReturnType<typeof withEphemeralLocalD1>>["db"],
  id: string,
  title: string,
  body: string,
  kind: "release" | "editorial" = "release",
) {
  await createArticleDraft(db, {
    contentId: id,
    kind,
    metadata: {
      title,
      organizationRefs: [],
      caseIds: [],
      eventIds: [],
      taxonomyRefs: [],
    },
    document: paragraphDocument(body),
    now,
  });
  const outcome = await publishSavedDraft(db, id, 1, actor, now);
  assert.equal(outcome.ok, true, JSON.stringify(outcome));
}

test("ranking: exact title match ranks before prefix match, which ranks before a body-only match", async () => {
  const { db, close } = await withEphemeralLocalD1();
  try {
    await publishArticle(db, "exact", "Grupo ZF", "texto irrelevante");
    await publishArticle(db, "prefix", "Grupo ZF amplia operação no Brasil", "texto irrelevante");
    await publishArticle(
      db,
      "body-only",
      "Parceria estratégica no setor automotivo",
      "A ZF é citada apenas no corpo deste texto, nunca no título.",
    );
    await publishArticle(db, "unrelated", "Outro assunto qualquer", "nada relacionado aqui");

    const results = await searchPublicArticlesPreview(db, "release", "Grupo ZF");
    assert.deepEqual(
      results.map((r) => r.title),
      ["Grupo ZF", "Grupo ZF amplia operação no Brasil"],
    );

    // Both "Grupo ZF" titles tie at tier 2 (ZF appears as a title word, not
    // a prefix, for "Grupo ZF amplia..."; "Grupo ZF" itself no longer
    // qualifies for tier 1 against the bare query "ZF") — their relative
    // order isn't asserted, only that both precede the tier-3 body-only
    // match, and the unrelated item is excluded entirely.
    const broader = await searchPublicArticlesPreview(db, "release", "ZF");
    const titles = broader.map((r) => r.title);
    assert.deepEqual(
      new Set(titles),
      new Set([
        "Grupo ZF",
        "Grupo ZF amplia operação no Brasil",
        "Parceria estratégica no setor automotivo",
      ]),
    );
    assert.equal(titles.at(-1), "Parceria estratégica no setor automotivo");
    assert.ok(!titles.includes("Outro assunto qualquer"));
  } finally {
    await close();
  }
});

test("search is accent- and case-insensitive, trims and collapses whitespace", async () => {
  const { db, close } = await withEphemeralLocalD1();
  try {
    await publishArticle(db, "accented", "Comunicação Corporativa", "texto");
    const unaccented = await searchPublicArticlesPreview(
      db,
      "release",
      "  comunicacao   CORPORATIVA  ",
    );
    assert.deepEqual(
      unaccented.map((r) => r.title),
      ["Comunicação Corporativa"],
    );
  } finally {
    await close();
  }
});

test("search never returns withdrawn or never-published content, and is scoped by kind (release vs editorial)", async () => {
  const { db, close } = await withEphemeralLocalD1();
  try {
    await publishArticle(db, "live-release", "Teste ZF release", "corpo", "release");
    await publishArticle(db, "live-blog", "Teste ZF blog", "corpo", "editorial");
    await publishArticle(db, "to-withdraw", "Teste ZF retirado", "corpo", "release");
    await withdrawSavedDraft(db, "to-withdraw", 1, actor, now);

    const releaseResults = await searchPublicArticlesPreview(db, "release", "Teste ZF");
    assert.deepEqual(
      releaseResults.map((r) => r.title),
      ["Teste ZF release"],
    );
    const blogResults = await searchPublicArticlesPreview(db, "editorial", "Teste ZF");
    assert.deepEqual(
      blogResults.map((r) => r.title),
      ["Teste ZF blog"],
    );
  } finally {
    await close();
  }
});

test("preview is bounded to SEARCH_PREVIEW_LIMIT (5) even when more items match", async () => {
  const { db, close } = await withEphemeralLocalD1();
  try {
    for (let i = 0; i < 8; i++) {
      await publishArticle(db, `many-${i}`, `Cobertura ZF número ${i}`, "corpo");
    }
    const preview = await searchPublicArticlesPreview(db, "release", "ZF");
    assert.equal(preview.length, SEARCH_PREVIEW_LIMIT);
  } finally {
    await close();
  }
});

test("full-results pagination: proper total/totalPages, page slicing, and reset-safe page 1", async () => {
  const { db, close } = await withEphemeralLocalD1();
  try {
    for (let i = 0; i < 7; i++) {
      await publishArticle(db, `page-${i}`, `Release ZF ${i}`, "corpo");
    }
    const pageOne = await searchPublicArticlesPage(db, "release", "ZF", 1, 3);
    assert.equal(pageOne.total, 7);
    assert.equal(pageOne.totalPages, 3);
    assert.equal(pageOne.items.length, 3);
    const pageThree = await searchPublicArticlesPage(db, "release", "ZF", 3, 3);
    assert.equal(pageThree.items.length, 1);
  } finally {
    await close();
  }
});

test("blank/whitespace-only query behaves like no search (empty result, not every item)", async () => {
  const { db, close } = await withEphemeralLocalD1();
  try {
    await publishArticle(db, "any", "Qualquer título", "qualquer corpo");
    assert.deepEqual(await searchPublicArticlesPreview(db, "release", ""), []);
    assert.deepEqual(await searchPublicArticlesPreview(db, "release", "   "), []);
  } finally {
    await close();
  }
});

test("LIKE metacharacters in the query are escaped, not interpreted as wildcards", async () => {
  const { db, close } = await withEphemeralLocalD1();
  try {
    await publishArticle(db, "percent-literal", "100% ZF garantido", "corpo");
    await publishArticle(db, "other", "Totalmente outro assunto", "corpo diferente");
    // A literal '%' in the query must not act as a SQL LIKE wildcard that
    // would otherwise match unrelated titles.
    const results = await searchPublicArticlesPreview(db, "release", "100%");
    assert.deepEqual(
      results.map((r) => r.title),
      ["100% ZF garantido"],
    );
  } finally {
    await close();
  }
});

test("Case search includes the primary organization's name as a matchable field", async () => {
  const { db, close } = await withEphemeralLocalD1();
  try {
    await createOrganizationDraft(db, {
      contentId: "org-librelato",
      metadata: {
        name: "Librelato",
        slug: "librelato",
        mmRelationship: { status: "unclassified" },
      },
      now,
    });
    await publishOrganization(db, "org-librelato", 1, actor, now);
    await createCaseDraft(db, {
      contentId: "case-librelato",
      metadata: {
        title: "Case sem o nome do cliente no título",
        slug: "case-sem-nome",
        organizationRefs: [{ organizationId: "org-librelato", role: "operation-client" }],
        eventIds: [],
      },
      document: paragraphDocument("narrativa do case"),
      now,
    });
    const published = await publishCase(db, "case-librelato", 1, actor, now);
    assert.equal(published.ok, true);

    const results = await searchPublicCasesPreview(db, "Librelato");
    assert.deepEqual(
      results.map((r) => r.title),
      ["Case sem o nome do cliente no título"],
    );
  } finally {
    await close();
  }
});

test("Organization search ranks exact name match first, alphabetical tie-break within a tier (relevance overrides current-clients-first)", async () => {
  const { db, close } = await withEphemeralLocalD1();
  try {
    await createOrganizationDraft(db, {
      contentId: "org-zf-exact",
      metadata: { name: "ZF", slug: "zf", mmRelationship: { status: "unclassified" } },
      now,
    });
    await publishOrganization(db, "org-zf-exact", 1, actor, now);
    await createOrganizationDraft(db, {
      contentId: "org-zf-group",
      metadata: {
        name: "Grupo ZF Brasil",
        slug: "grupo-zf-brasil",
        mmRelationship: { status: "unclassified" },
      },
      now,
    });
    await publishOrganization(db, "org-zf-group", 1, actor, now);

    const results = await searchPublicOrganizationsPreview(db, "ZF");
    assert.deepEqual(
      results.map((r) => r.name),
      ["ZF", "Grupo ZF Brasil"],
    );
  } finally {
    await close();
  }
});

test("query plan structural invariant: tier-1 exact and tier-2 prefix title lookups use the COLLATE NOCASE index, never a full table SCAN, at realistic (~1500 row) scale", async () => {
  const { db, close } = await withEphemeralLocalD1();
  try {
    const ids: string[] = [];
    for (let i = 0; i < 1500; i++) ids.push(`scale-${i}`);
    const insertStmts = ids.map((id) =>
      db
        .prepare(`INSERT INTO articles (content_id, kind, created_at) VALUES (?, 'release', ?)`)
        .bind(id, now),
    );
    for (let i = 0; i < insertStmts.length; i += 400) await db.batch(insertStmts.slice(i, i + 400));
    const indexStmts = ids.map((id, i) =>
      db
        .prepare(
          `INSERT INTO article_search_index (content_id, kind, normalized_title, updated_at) VALUES (?, 'release', ?, ?)`,
        )
        .bind(id, `release numero ${i} sobre industria`, now),
    );
    for (let i = 0; i < indexStmts.length; i += 400) await db.batch(indexStmts.slice(i, i + 400));
    await db.exec("ANALYZE;");

    const exactPlan = await db
      .prepare(
        `EXPLAIN QUERY PLAN SELECT content_id FROM article_search_index WHERE kind = ? AND normalized_title = ? COLLATE NOCASE`,
      )
      .bind("release", "release numero 42 sobre industria")
      .all<{ detail: string }>();
    assert.ok(
      exactPlan.results.some((row) =>
        row.detail.includes("USING INDEX article_search_index_by_title"),
      ),
      `expected an indexed SEARCH, got: ${JSON.stringify(exactPlan.results)}`,
    );
    assert.ok(!exactPlan.results.some((row) => row.detail === "SCAN article_search_index"));

    const prefixPlan = await db
      .prepare(
        `EXPLAIN QUERY PLAN SELECT content_id FROM article_search_index WHERE kind = ? AND normalized_title LIKE ? ESCAPE '\\'`,
      )
      .bind("release", "release numero 4%")
      .all<{ detail: string }>();
    assert.ok(
      prefixPlan.results.some((row) =>
        row.detail.includes("USING INDEX article_search_index_by_title"),
      ),
      `expected an indexed SEARCH, got: ${JSON.stringify(prefixPlan.results)}`,
    );
    assert.ok(!prefixPlan.results.some((row) => row.detail === "SCAN article_search_index"));
  } finally {
    await close();
  }
});
