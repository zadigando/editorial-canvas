#!/usr/bin/env -S node --experimental-strip-types
/**
 * Backfills migration 0015's search-index/FTS rows (article_search_index/
 * fts, case_search_index/fts, organization_search_index/fts) for content
 * that was already published BEFORE the scoped public search slice
 * shipped. Every publish/withdraw GOING FORWARD already keeps these
 * tables in sync on its own — see search-index.ts's statement builders and
 * their call sites in persistence/lifecycle.ts, cases.ts, organizations.ts
 * — this script exists only to cover the gap for content published before
 * those hooks existed. A pure SQL migration cannot do this: extracting
 * plain body text from an EditorialDocument requires the same JS walker
 * (content/search-text.ts's searchBodyText, built on article-excerpt.ts's
 * documentPlainText) the live publish path already uses.
 *
 * Idempotent and safe to re-run: reuses the exact same DELETE-then-INSERT
 * statement builders the live lifecycle hooks use, guarded the same way
 * (only takes effect if the named revision genuinely exists) — running
 * this twice never duplicates a row, and running it after new content has
 * already been published via the normal flow is a harmless no-op for that
 * content (its row is simply replaced with identical data).
 *
 * Usage (local dev database — the same persisted DB `npm run db:migrate:local`
 * and `npm run dev` use):
 *   node --experimental-strip-types tools/editorial-db/backfill-search-index.ts
 *   npm run db:backfill-search:local
 *
 * Production: this script is NOT wired to run against remote D1 directly —
 * same human-in-the-loop discipline this repo already applies to schema
 * changes (`wrangler d1 migrations apply --remote` is a human-run command,
 * never automated here). Running this against production is a separate,
 * explicit step for a human with real D1 write access to perform after
 * reviewing this script — e.g. by adapting the CLI entry point below to
 * open a `wrangler d1 execute --remote`-backed D1Database instead of the
 * local miniflare one, the same way tools/release-import's own apply
 * tooling is invoked deliberately rather than automatically. This file's
 * exported `backfillSearchIndex(db)` is what that step would call; nothing
 * in this repo calls it against a remote binding on its own.
 */
import path from "node:path";
import { Miniflare } from "miniflare";
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";
import { getArticleRevision } from "../../src/server/editorial/persistence/article-revisions.ts";
import { getCaseRevision } from "../../src/server/editorial/persistence/cases.ts";
import { getOrganizationRevision } from "../../src/server/editorial/persistence/organizations.ts";
import {
  articleSearchIndexUpsertStatements,
  caseSearchIndexUpsertStatements,
  organizationSearchIndexUpsertStatements,
} from "../../src/server/editorial/persistence/search-index.ts";
import type { D1PreparedStatement } from "../../src/server/editorial/db/d1-types.ts";

export type BackfillSummary = { articles: number; cases: number; organizations: number };

async function activeArticleHeads(db: D1Database) {
  const rows = await db
    .prepare(
      `SELECT h.content_id, h.revision_id, a.kind FROM article_publication_head h
       JOIN articles a ON a.content_id = h.content_id`,
    )
    .all<{ content_id: string; revision_id: string; kind: "release" | "editorial" }>();
  if (!rows.success) throw new Error("Unable to list active Article publication heads");
  return rows.results;
}
async function activeCaseHeads(db: D1Database) {
  const rows = await db
    .prepare(`SELECT content_id, revision_id FROM case_publication_head`)
    .all<{ content_id: string; revision_id: string }>();
  if (!rows.success) throw new Error("Unable to list active Case publication heads");
  return rows.results;
}
async function activeOrganizationHeads(db: D1Database) {
  const rows = await db
    .prepare(`SELECT content_id, revision_id FROM organization_publication_head`)
    .all<{ content_id: string; revision_id: string }>();
  if (!rows.success) throw new Error("Unable to list active Organization publication heads");
  return rows.results;
}

/** Applies statements in bounded chunks — a production-scale backfill
 * (~1281 Releases) producing ~4 statements per item would otherwise build
 * one enormous batch; this keeps each `db.batch()` call a reasonable size,
 * matching how the FTS5/query-plan probes in this slice's own tests
 * already chunk large synthetic seeds. */
async function runBatched(db: D1Database, statements: D1PreparedStatement[], chunkSize = 200) {
  for (let i = 0; i < statements.length; i += chunkSize) {
    await db.batch(statements.slice(i, i + chunkSize));
  }
}

export async function backfillSearchIndex(db: D1Database, now: string): Promise<BackfillSummary> {
  const articleHeads = await activeArticleHeads(db);
  const articleStatements: D1PreparedStatement[] = [];
  for (const head of articleHeads) {
    const revision = await getArticleRevision(db, head.revision_id);
    if (!revision) continue; // Corrupt/missing revision — skip, never fabricate.
    articleStatements.push(
      ...articleSearchIndexUpsertStatements(
        db,
        {
          contentId: head.content_id,
          kind: head.kind,
          title: revision.article.title,
          summary: revision.article.summary,
          document: revision.body.document,
          updatedAt: now,
        },
        head.revision_id,
      ),
    );
  }
  await runBatched(db, articleStatements);

  const caseHeads = await activeCaseHeads(db);
  const caseStatements: D1PreparedStatement[] = [];
  for (const head of caseHeads) {
    const revision = await getCaseRevision(db, head.revision_id);
    if (!revision) continue;
    caseStatements.push(
      ...caseSearchIndexUpsertStatements(
        db,
        {
          contentId: head.content_id,
          title: revision.case.title,
          summary: revision.case.summary,
          document: revision.document,
          organizationName:
            revision.organizations.find((item) => item.role === "operation-client")?.displayName ??
            null,
          updatedAt: now,
        },
        head.revision_id,
      ),
    );
  }
  await runBatched(db, caseStatements);

  const organizationHeads = await activeOrganizationHeads(db);
  const organizationStatements: D1PreparedStatement[] = [];
  for (const head of organizationHeads) {
    const revision = await getOrganizationRevision(db, head.revision_id);
    if (!revision) continue;
    organizationStatements.push(
      ...organizationSearchIndexUpsertStatements(
        db,
        {
          contentId: head.content_id,
          name: revision.organization.name,
          summary: revision.organization.summary,
          document: revision.body,
          updatedAt: now,
        },
        head.revision_id,
      ),
    );
  }
  await runBatched(db, organizationStatements);

  return {
    articles: articleHeads.length,
    cases: caseHeads.length,
    organizations: organizationHeads.length,
  };
}

// CLI entry point — only runs when this file is executed directly (not
// when backfillSearchIndex is imported by a test or another script).
if (import.meta.url === `file://${process.argv[1]}`) {
  const repoRoot = new URL("../../", import.meta.url).pathname;
  const persistDir = path.join(repoRoot, ".wrangler", "mm-editorial-d1-local");
  const mf = new Miniflare({
    modules: true,
    script: "export default { async fetch() { return new Response('backfill-search-index'); } }",
    d1Databases: { DB: "mm-editorial-local" },
    d1Persist: persistDir,
  });
  try {
    const db = (await mf.getD1Database("DB")) as unknown as D1Database;
    const summary = await backfillSearchIndex(db, new Date().toISOString());
    console.log(
      `Backfilled search index: ${summary.articles} Article head(s), ${summary.cases} Case head(s), ${summary.organizations} Organization head(s).`,
    );
    console.log(`Database: ${persistDir}`);
  } finally {
    await mf.dispose();
  }
}
