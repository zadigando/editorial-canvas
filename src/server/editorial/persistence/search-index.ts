import type { D1Database, D1PreparedStatement } from "../db/d1-types.ts";
import type { EditorialDocument } from "../../../content/domain/document.ts";
import { normalizeSearchText, searchBodyText } from "../../../content/search-text.ts";

/**
 * Statement builders for the scoped public search index (migration 0015).
 * Every function here returns plain `D1PreparedStatement[]` meant to be
 * SPLICED into the caller's own `db.batch([...])` array — never run in a
 * separate `db.batch`/`db.exec` call of their own. That is what keeps the
 * search index atomically in sync with the real publish/withdraw write it
 * rides along with: if the surrounding batch's own optimistic-concurrency
 * guard fails, these statements' guards fail identically and the whole
 * batch is still one transaction, so there is no window where the two could
 * observably disagree.
 *
 * Each upsert is a DELETE-then-INSERT pair rather than an UPSERT: the FTS5
 * virtual tables don't support `ON CONFLICT`, so both tables use the same
 * uniform shape for consistency. Each statement's own guard re-checks that
 * the specific revision this publish call is creating has actually been
 * inserted (by an earlier statement in the SAME batch) before taking
 * effect — so a batch whose guard fails (stale version, URL conflict, a
 * related Case/Organization no longer active, etc.) leaves the search index
 * exactly as it was.
 */

export type ArticleSearchIndexInput = {
  contentId: string;
  kind: "release" | "editorial";
  title: string;
  summary: string | null | undefined;
  document: EditorialDocument;
  updatedAt: string;
};

/** Append AFTER the batch's own article_revisions/article_publication_head/
 * publication_events statements. `revisionId` is the exact revision_id that
 * publish call just inserted. */
export function articleSearchIndexUpsertStatements(
  db: D1Database,
  input: ArticleSearchIndexInput,
  revisionId: string,
): D1PreparedStatement[] {
  const guard = `EXISTS (SELECT 1 FROM article_revisions WHERE revision_id = ?)`;
  return [
    db
      .prepare(`DELETE FROM article_search_index WHERE content_id = ? AND ${guard}`)
      .bind(input.contentId, revisionId),
    db
      .prepare(`DELETE FROM article_search_fts WHERE content_id = ? AND ${guard}`)
      .bind(input.contentId, revisionId),
    db
      .prepare(
        `INSERT INTO article_search_index (content_id, kind, normalized_title, updated_at)
         SELECT ?, ?, ?, ? WHERE ${guard}`,
      )
      .bind(
        input.contentId,
        input.kind,
        normalizeSearchText(input.title),
        input.updatedAt,
        revisionId,
      ),
    db
      .prepare(
        `INSERT INTO article_search_fts (content_id, kind, title, summary, body_text)
         SELECT ?, ?, ?, ?, ? WHERE ${guard}`,
      )
      .bind(
        input.contentId,
        input.kind,
        input.title,
        input.summary ?? "",
        searchBodyText(input.document),
        revisionId,
      ),
  ];
}

/** Insert BEFORE the batch's own `DELETE FROM article_publication_head`
 * statement — `guardSql`/`guardBindings` must be the exact same guard
 * expression/values that statement uses, evaluated against
 * article_publication_head while that row still exists (i.e. before it is
 * deleted later in the same batch). */
export function articleSearchIndexDeleteStatements(
  db: D1Database,
  contentId: string,
  guardSql: string,
  guardBindings: unknown[],
): D1PreparedStatement[] {
  const headGuard = `EXISTS (SELECT 1 FROM article_publication_head WHERE ${guardSql})`;
  return [
    db
      .prepare(`DELETE FROM article_search_index WHERE content_id = ? AND ${headGuard}`)
      .bind(contentId, ...guardBindings),
    db
      .prepare(`DELETE FROM article_search_fts WHERE content_id = ? AND ${headGuard}`)
      .bind(contentId, ...guardBindings),
  ];
}

export type CaseSearchIndexInput = {
  contentId: string;
  title: string;
  summary: string | null | undefined;
  document: EditorialDocument;
  organizationName: string | null;
  updatedAt: string;
};

export function caseSearchIndexUpsertStatements(
  db: D1Database,
  input: CaseSearchIndexInput,
  revisionId: string,
): D1PreparedStatement[] {
  const guard = `EXISTS (SELECT 1 FROM case_revisions WHERE revision_id = ? AND content_id = ?)`;
  return [
    db
      .prepare(`DELETE FROM case_search_index WHERE content_id = ? AND ${guard}`)
      .bind(input.contentId, revisionId, input.contentId),
    db
      .prepare(`DELETE FROM case_search_fts WHERE content_id = ? AND ${guard}`)
      .bind(input.contentId, revisionId, input.contentId),
    db
      .prepare(
        `INSERT INTO case_search_index (content_id, normalized_title, updated_at)
         SELECT ?, ?, ? WHERE ${guard}`,
      )
      .bind(
        input.contentId,
        normalizeSearchText(input.title),
        input.updatedAt,
        revisionId,
        input.contentId,
      ),
    db
      .prepare(
        `INSERT INTO case_search_fts (content_id, title, summary, organization_name, body_text)
         SELECT ?, ?, ?, ?, ? WHERE ${guard}`,
      )
      .bind(
        input.contentId,
        input.title,
        input.summary ?? "",
        input.organizationName ?? "",
        searchBodyText(input.document),
        revisionId,
        input.contentId,
      ),
  ];
}

export function caseSearchIndexDeleteStatements(
  db: D1Database,
  contentId: string,
  guardSql: string,
  guardBindings: unknown[],
): D1PreparedStatement[] {
  const headGuard = `EXISTS (SELECT 1 FROM case_publication_head WHERE ${guardSql})`;
  return [
    db
      .prepare(`DELETE FROM case_search_index WHERE content_id = ? AND ${headGuard}`)
      .bind(contentId, ...guardBindings),
    db
      .prepare(`DELETE FROM case_search_fts WHERE content_id = ? AND ${headGuard}`)
      .bind(contentId, ...guardBindings),
  ];
}

export type OrganizationSearchIndexInput = {
  contentId: string;
  name: string;
  summary: string | null | undefined;
  document: EditorialDocument;
  updatedAt: string;
};

export function organizationSearchIndexUpsertStatements(
  db: D1Database,
  input: OrganizationSearchIndexInput,
  revisionId: string,
): D1PreparedStatement[] {
  const guard = `EXISTS (SELECT 1 FROM organization_revisions WHERE revision_id = ?)`;
  return [
    db
      .prepare(`DELETE FROM organization_search_index WHERE content_id = ? AND ${guard}`)
      .bind(input.contentId, revisionId),
    db
      .prepare(`DELETE FROM organization_search_fts WHERE content_id = ? AND ${guard}`)
      .bind(input.contentId, revisionId),
    db
      .prepare(
        `INSERT INTO organization_search_index (content_id, normalized_name, updated_at)
         SELECT ?, ?, ? WHERE ${guard}`,
      )
      .bind(input.contentId, normalizeSearchText(input.name), input.updatedAt, revisionId),
    db
      .prepare(
        `INSERT INTO organization_search_fts (content_id, name, summary, body_text)
         SELECT ?, ?, ?, ? WHERE ${guard}`,
      )
      .bind(
        input.contentId,
        input.name,
        input.summary ?? "",
        searchBodyText(input.document),
        revisionId,
      ),
  ];
}

export function organizationSearchIndexDeleteStatements(
  db: D1Database,
  contentId: string,
  guardSql: string,
  guardBindings: unknown[],
): D1PreparedStatement[] {
  const headGuard = `EXISTS (SELECT 1 FROM organization_publication_head WHERE ${guardSql})`;
  return [
    db
      .prepare(`DELETE FROM organization_search_index WHERE content_id = ? AND ${headGuard}`)
      .bind(contentId, ...guardBindings),
    db
      .prepare(`DELETE FROM organization_search_fts WHERE content_id = ? AND ${headGuard}`)
      .bind(contentId, ...guardBindings),
  ];
}
