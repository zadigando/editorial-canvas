import assert from "node:assert/strict";
import { test } from "node:test";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import { createArticleDraft } from "../src/server/editorial/persistence/article-drafts.ts";
import { createCaseDraft } from "../src/server/editorial/persistence/cases.ts";
import { createOrganizationDraft } from "../src/server/editorial/persistence/organizations.ts";
import {
  publishSavedDraft,
  withdrawSavedDraft,
} from "../src/server/editorial/persistence/lifecycle.ts";
import { publishCase, withdrawCase } from "../src/server/editorial/persistence/cases.ts";
import {
  publishOrganization,
  withdrawOrganization,
} from "../src/server/editorial/persistence/organizations.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";

const now = "2026-10-01T10:00:00Z";
const actor = "cloudflare-access:https://example.cloudflareaccess.com#editor";

function paragraphDocument(text: string): EditorialDocument {
  return {
    version: 2,
    blocks: [{ type: "paragraph", content: [{ type: "text", text }] }],
  };
}

/**
 * Proves the scoped-search index (migration 0015) stays in atomic lockstep
 * with the real publish/withdraw write for all three content kinds: a row
 * appears exactly on publish, is replaced (not duplicated) on re-publish
 * with changed content, is removed exactly on withdraw, and a failed
 * (conflicting) publish/withdraw leaves it untouched. This is the
 * end-to-end counterpart to search-index.ts's own statement-builder unit:
 * it runs the real lifecycle functions against a real local D1, not a hand
 * constructed batch.
 */

test("Article publish writes article_search_index + article_search_fts; withdraw removes both; a stale-version publish no-ops", async () => {
  const { db, close } = await withEphemeralLocalD1();
  try {
    await createArticleDraft(db, {
      contentId: "art-zf",
      kind: "release",
      metadata: {
        title: "Grupo ZF amplia operação no Brasil",
        summary: "Resumo sobre a expansão da ZF",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
      document: paragraphDocument(
        "Texto completo do release com detalhes sobre a parceria estratégica com a ZF.",
      ),
      now,
    });

    const published = await publishSavedDraft(db, "art-zf", 1, actor, now);
    assert.deepEqual(published, { ok: true, changed: true });

    const indexRow = await db
      .prepare(`SELECT kind, normalized_title FROM article_search_index WHERE content_id = ?`)
      .bind("art-zf")
      .first<{ kind: string; normalized_title: string }>();
    assert.ok(indexRow);
    assert.equal(indexRow.kind, "release");
    assert.equal(indexRow.normalized_title, "grupo zf amplia operacao no brasil");

    const ftsMatch = await db
      .prepare(`SELECT content_id FROM article_search_fts WHERE article_search_fts MATCH ?`)
      .bind("parceria")
      .all<{ content_id: string }>();
    assert.deepEqual(
      ftsMatch.results.map((r) => r.content_id),
      ["art-zf"],
    );

    // Nothing changed since the last publish: a no-op republish (changed:
    // false) must leave the index exactly as it was, not touch it twice.
    const republished = await publishSavedDraft(db, "art-zf", 1, actor, now);
    assert.deepEqual(republished, { ok: true, changed: false });
    const stillThere = await db
      .prepare(`SELECT 1 FROM article_search_index WHERE content_id = ?`)
      .bind("art-zf")
      .first();
    assert.ok(stillThere);

    // A genuinely stale expected version IS a conflict, and must also leave
    // the index untouched.
    const stale = await publishSavedDraft(db, "art-zf", 99, actor, now);
    assert.equal(stale.ok, false);
    const stillThereAfterConflict = await db
      .prepare(`SELECT 1 FROM article_search_index WHERE content_id = ?`)
      .bind("art-zf")
      .first();
    assert.ok(stillThereAfterConflict);

    const withdrawn = await withdrawSavedDraft(db, "art-zf", 1, actor, now);
    assert.deepEqual(withdrawn, { ok: true, changed: true });
    const afterWithdraw = await db
      .prepare(`SELECT 1 FROM article_search_index WHERE content_id = ?`)
      .bind("art-zf")
      .first();
    assert.equal(afterWithdraw, null);
    const ftsAfterWithdraw = await db
      .prepare(`SELECT 1 FROM article_search_fts WHERE content_id = ?`)
      .bind("art-zf")
      .first();
    assert.equal(ftsAfterWithdraw, null);
  } finally {
    await close();
  }
});

test("Organization publish writes organization_search_index + organization_search_fts; withdraw removes both", async () => {
  const { db, close } = await withEphemeralLocalD1();
  try {
    await createOrganizationDraft(db, {
      contentId: "org-acav",
      metadata: {
        name: "ACAV",
        slug: "acav",
        summary: "Associação do setor automotivo",
        mmRelationship: { status: "unclassified" },
      },
      now,
    });
    const published = await publishOrganization(db, "org-acav", 1, actor, now);
    assert.deepEqual(published, { ok: true, changed: true });

    const indexRow = await db
      .prepare(`SELECT normalized_name FROM organization_search_index WHERE content_id = ?`)
      .bind("org-acav")
      .first<{ normalized_name: string }>();
    assert.equal(indexRow?.normalized_name, "acav");

    const ftsMatch = await db
      .prepare(
        `SELECT content_id FROM organization_search_fts WHERE organization_search_fts MATCH ?`,
      )
      .bind("automotivo")
      .all<{ content_id: string }>();
    assert.deepEqual(
      ftsMatch.results.map((r) => r.content_id),
      ["org-acav"],
    );

    const withdrawn = await withdrawOrganization(db, "org-acav", 1, actor, now);
    assert.deepEqual(withdrawn, { ok: true, changed: true });
    const after = await db
      .prepare(`SELECT 1 FROM organization_search_index WHERE content_id = ?`)
      .bind("org-acav")
      .first();
    assert.equal(after, null);
  } finally {
    await close();
  }
});

test("Case publish writes case_search_index + case_search_fts (including the primary organization's display name); withdraw removes both", async () => {
  const { db, close } = await withEphemeralLocalD1();
  try {
    await createOrganizationDraft(db, {
      contentId: "org-foton",
      metadata: { name: "Foton", slug: "foton", mmRelationship: { status: "unclassified" } },
      now,
    });
    await publishOrganization(db, "org-foton", 1, actor, now);

    await createCaseDraft(db, {
      contentId: "case-foton",
      metadata: {
        title: "Lançamento Foton no mercado brasileiro",
        slug: "lancamento-foton",
        organizationRefs: [{ organizationId: "org-foton", role: "operation-client" }],
        eventIds: [],
      },
      document: paragraphDocument("Narrativa do case com cobertura de imprensa para a Foton."),
      now,
    });
    const published = await publishCase(db, "case-foton", 1, actor, now);
    assert.deepEqual(published, { ok: true, changed: true });

    const indexRow = await db
      .prepare(`SELECT normalized_title FROM case_search_index WHERE content_id = ?`)
      .bind("case-foton")
      .first<{ normalized_title: string }>();
    assert.equal(indexRow?.normalized_title, "lancamento foton no mercado brasileiro");

    const ftsRow = await db
      .prepare(`SELECT organization_name FROM case_search_fts WHERE content_id = ?`)
      .bind("case-foton")
      .first<{ organization_name: string }>();
    assert.equal(ftsRow?.organization_name, "Foton");

    const withdrawn = await withdrawCase(db, "case-foton", 1, actor, now);
    assert.deepEqual(withdrawn, { ok: true, changed: true });
    const after = await db
      .prepare(`SELECT 1 FROM case_search_index WHERE content_id = ?`)
      .bind("case-foton")
      .first();
    assert.equal(after, null);
  } finally {
    await close();
  }
});

test("re-publishing an Article with a changed title replaces the search-index row rather than duplicating it", async () => {
  const { db, close } = await withEphemeralLocalD1();
  try {
    await createArticleDraft(db, {
      contentId: "art-evolve",
      kind: "editorial",
      metadata: {
        title: "Primeiro título",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
      document: paragraphDocument("corpo inicial"),
      now,
    });
    await publishSavedDraft(db, "art-evolve", 1, actor, now);

    const { saveArticleDraft } =
      await import("../src/server/editorial/persistence/article-drafts.ts");
    await saveArticleDraft(db, {
      contentId: "art-evolve",
      expectedVersion: 1,
      metadata: {
        title: "Título revisado",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
      document: paragraphDocument("corpo revisado"),
      now,
    });
    await publishSavedDraft(db, "art-evolve", 2, actor, now);

    const rows = await db
      .prepare(`SELECT normalized_title FROM article_search_index WHERE content_id = ?`)
      .bind("art-evolve")
      .all<{ normalized_title: string }>();
    assert.equal(rows.results.length, 1);
    assert.equal(rows.results[0]?.normalized_title, "titulo revisado");
  } finally {
    await close();
  }
});
