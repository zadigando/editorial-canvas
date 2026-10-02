import assert from "node:assert/strict";
import { test } from "node:test";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import { createArticleDraft } from "../src/server/editorial/persistence/article-drafts.ts";
import { createCaseDraft, publishCase } from "../src/server/editorial/persistence/cases.ts";
import {
  createOrganizationDraft,
  publishOrganization,
} from "../src/server/editorial/persistence/organizations.ts";
import { publishSavedDraft } from "../src/server/editorial/persistence/lifecycle.ts";
import { backfillSearchIndex } from "../tools/editorial-db/backfill-search-index.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";

const now = "2026-10-01T10:00:00Z";
const actor = "cloudflare-access:https://example.cloudflareaccess.com#editor";

function paragraphDocument(text: string): EditorialDocument {
  return { version: 2, blocks: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

test("backfillSearchIndex populates search-index/FTS rows for content published 'before this slice shipped' (simulated by deleting its rows after a normal publish), for all three content kinds", async () => {
  const { db, close } = await withEphemeralLocalD1();
  try {
    await createArticleDraft(db, {
      contentId: "legacy-article",
      kind: "release",
      metadata: {
        title: "Grupo ZF expande fábrica",
        summary: "Resumo histórico",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
      document: paragraphDocument("texto histórico sobre a ZF"),
      now,
    });
    await publishSavedDraft(db, "legacy-article", 1, actor, now);

    await createOrganizationDraft(db, {
      contentId: "legacy-org",
      metadata: { name: "ACAV", slug: "acav", mmRelationship: { status: "unclassified" } },
      now,
    });
    await publishOrganization(db, "legacy-org", 1, actor, now);

    await createCaseDraft(db, {
      contentId: "legacy-case",
      metadata: {
        title: "Case histórico",
        slug: "case-historico",
        organizationRefs: [{ organizationId: "legacy-org", role: "operation-client" }],
        eventIds: [],
      },
      document: paragraphDocument("narrativa histórica"),
      now,
    });
    await publishCase(db, "legacy-case", 1, actor, now);

    // Simulate "published before migration 0015 shipped" — these rows
    // exist today because the live publish hooks just wrote them; wipe
    // them to put the database back in the pre-slice state the backfill
    // script is meant to repair.
    await db.exec(`DELETE FROM article_search_index; DELETE FROM article_search_fts;`);
    await db.exec(`DELETE FROM case_search_index; DELETE FROM case_search_fts;`);
    await db.exec(`DELETE FROM organization_search_index; DELETE FROM organization_search_fts;`);

    const before = await db
      .prepare(`SELECT COUNT(*) AS n FROM article_search_index`)
      .first<{ n: number }>();
    assert.equal(before?.n, 0);

    const summary = await backfillSearchIndex(db, "2026-10-02T00:00:00Z");
    assert.deepEqual(summary, { articles: 1, cases: 1, organizations: 1 });

    const articleRow = await db
      .prepare(`SELECT normalized_title FROM article_search_index WHERE content_id = ?`)
      .bind("legacy-article")
      .first<{ normalized_title: string }>();
    assert.equal(articleRow?.normalized_title, "grupo zf expande fabrica");

    const orgRow = await db
      .prepare(`SELECT normalized_name FROM organization_search_index WHERE content_id = ?`)
      .bind("legacy-org")
      .first<{ normalized_name: string }>();
    assert.equal(orgRow?.normalized_name, "acav");

    const caseRow = await db
      .prepare(`SELECT normalized_title FROM case_search_index WHERE content_id = ?`)
      .bind("legacy-case")
      .first<{ normalized_title: string }>();
    assert.equal(caseRow?.normalized_title, "case historico");

    const caseFts = await db
      .prepare(`SELECT organization_name FROM case_search_fts WHERE content_id = ?`)
      .bind("legacy-case")
      .first<{ organization_name: string }>();
    assert.equal(caseFts?.organization_name, "ACAV");

    // Idempotent: re-running must not duplicate rows or error.
    const second = await backfillSearchIndex(db, "2026-10-03T00:00:00Z");
    assert.deepEqual(second, summary);
    const after = await db
      .prepare(`SELECT COUNT(*) AS n FROM article_search_index`)
      .first<{ n: number }>();
    assert.equal(after?.n, 1);
  } finally {
    await close();
  }
});

test("backfillSearchIndex never touches withdrawn/never-published content (no head row, nothing to backfill)", async () => {
  const { db, close } = await withEphemeralLocalD1();
  try {
    await createArticleDraft(db, {
      contentId: "draft-only",
      kind: "release",
      metadata: {
        title: "Nunca publicado",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
      document: paragraphDocument("rascunho"),
      now,
    });
    const summary = await backfillSearchIndex(db, now);
    assert.deepEqual(summary, { articles: 0, cases: 0, organizations: 0 });
    const row = await db
      .prepare(`SELECT 1 FROM article_search_index WHERE content_id = ?`)
      .bind("draft-only")
      .first();
    assert.equal(row, null);
  } finally {
    await close();
  }
});
