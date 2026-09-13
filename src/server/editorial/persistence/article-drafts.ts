import type { EditorialDocument } from "../../../content/domain/document.ts";
import { editorialDocumentSchema } from "../../../content/validation/document.ts";
import type { D1Database } from "../db/d1-types.ts";
import {
  articleDraftMetadataSchema,
  articleDraftRowSchema,
  type ArticleDraftMetadata,
  type ArticleDraftRow,
} from "../validation/draft.ts";
import { CorruptPersistedDataError } from "./errors.ts";
import {
  replaceMediaReviewConfirmationStatements,
  type WriteMediaReviewConfirmation,
} from "./media-review-confirmations.ts";

export { CorruptPersistedDataError };

type DraftDbRow = {
  content_id: string;
  version: number;
  kind: string;
  metadata_json: string;
  document_json: string;
  created_at: string;
  updated_at: string;
  trashed_at: string | null;
  trashed_by: string | null;
};

function parseRow(row: DraftDbRow): ArticleDraftRow {
  let raw: unknown;
  try {
    raw = {
      contentId: row.content_id,
      version: row.version,
      kind: row.kind,
      metadata: JSON.parse(row.metadata_json),
      document: JSON.parse(row.document_json),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      trashedAt: row.trashed_at,
      trashedBy: row.trashed_by,
    };
  } catch (cause) {
    throw new CorruptPersistedDataError(`article_drafts.${row.content_id}`, cause);
  }
  const parsed = articleDraftRowSchema.safeParse(raw);
  if (!parsed.success)
    throw new CorruptPersistedDataError(`article_drafts.${row.content_id}`, parsed.error);
  return parsed.data;
}

export type CreateArticleDraftInput = {
  contentId: string;
  kind: "release" | "editorial";
  metadata: ArticleDraftMetadata;
  document: EditorialDocument;
  now: string;
};

/**
 * Mints no identity of its own — the caller supplies `contentId` (stable,
 * independent from title/slug/revisionId; see src/server/editorial/README.md)
 * so tests and future callers control identity generation explicitly rather
 * than this function hiding a hidden ID scheme. A draft is 1:1 per contentId:
 * calling this twice for the same contentId is a conflict, not an overwrite.
 */
export async function createArticleDraft(
  db: D1Database,
  input: CreateArticleDraftInput,
): Promise<ArticleDraftRow> {
  const metadata = articleDraftMetadataSchema.parse(input.metadata);
  const document = editorialDocumentSchema.parse(input.document);
  const existing = await db
    .prepare("SELECT content_id FROM articles WHERE content_id = ?")
    .bind(input.contentId)
    .first();
  if (existing) throw new Error(`Article ${input.contentId} already exists`);
  await db.batch([
    db
      .prepare("INSERT INTO articles (content_id, kind, created_at) VALUES (?, ?, ?)")
      .bind(input.contentId, input.kind, input.now),
    db
      .prepare(
        `INSERT INTO article_drafts
           (content_id, version, kind, metadata_json, document_json, created_at, updated_at)
         VALUES (?, 1, ?, ?, ?, ?, ?)`,
      )
      .bind(
        input.contentId,
        input.kind,
        JSON.stringify(metadata),
        JSON.stringify(document),
        input.now,
        input.now,
      ),
  ]);
  return {
    contentId: input.contentId,
    version: 1,
    kind: input.kind,
    metadata,
    document,
    createdAt: input.now,
    updatedAt: input.now,
    trashedAt: null,
    trashedBy: null,
  };
}

export async function getArticleDraft(
  db: D1Database,
  contentId: string,
): Promise<ArticleDraftRow | null> {
  const row = await db
    .prepare(
      `SELECT content_id, version, kind, metadata_json, document_json, created_at, updated_at,
       trashed_at, trashed_by
       FROM article_drafts WHERE content_id = ?`,
    )
    .bind(contentId)
    .first<DraftDbRow>();
  return row ? parseRow(row) : null;
}

/** Validated persisted drafts, never an empty fallback for a failed D1 query. */
export async function listArticleDrafts(db: D1Database): Promise<ArticleDraftRow[]> {
  const rows = await db
    .prepare(
      `SELECT content_id, version, kind, metadata_json, document_json, created_at, updated_at,
       trashed_at, trashed_by
     FROM article_drafts ORDER BY updated_at DESC, content_id ASC`,
    )
    .all<DraftDbRow>();
  if (!rows.success) throw new Error("Unable to list editorial drafts");
  return rows.results.map(parseRow);
}

export type SaveArticleDraftInput = {
  contentId: string;
  expectedVersion: number;
  metadata: ArticleDraftMetadata;
  document: EditorialDocument;
  now: string;
  requiredPublishedCases?: readonly { contentId: string; revisionId: string }[];
};
export type SaveArticleDraftResult =
  | { ok: true; draft: ArticleDraftRow }
  | { ok: false; reason: "not-found" }
  | { ok: false; reason: "stale-version"; currentVersion: number };

/**
 * Optimistic concurrency: succeeds and increments `version` only when
 * `expectedVersion` still matches the stored value at the moment of the
 * write. The UPDATE's own WHERE clause carries that check (not a separate
 * read-then-write) so there is no race window between checking and
 * writing — D1/SQLite's single-writer-per-statement semantics make this
 * genuinely atomic. A stale `expectedVersion` changes nothing: the UPDATE
 * matches zero rows, `meta.changes` is 0, and the current (unmodified)
 * version is reported back so the caller can decide how to reconcile.
 */
export async function saveArticleDraft(
  db: D1Database,
  input: SaveArticleDraftInput,
): Promise<SaveArticleDraftResult> {
  const metadata = articleDraftMetadataSchema.parse(input.metadata);
  const document = editorialDocumentSchema.parse(input.document);
  const caseGuard = input.requiredPublishedCases?.length
    ? input.requiredPublishedCases
        .map(
          () =>
            "EXISTS (SELECT 1 FROM case_publication_head WHERE content_id = ? AND revision_id = ?)",
        )
        .join(" AND ")
    : "1 = 1";
  const caseBindings =
    input.requiredPublishedCases?.flatMap((item) => [item.contentId, item.revisionId]) ?? [];
  const result = await db
    .prepare(
      `UPDATE article_drafts
       SET version = version + 1, metadata_json = ?, document_json = ?, updated_at = ?,
           media_review_generation = NULL
       WHERE content_id = ? AND version = ? AND trashed_at IS NULL AND ${caseGuard}`,
    )
    .bind(
      JSON.stringify(metadata),
      JSON.stringify(document),
      input.now,
      input.contentId,
      input.expectedVersion,
      ...caseBindings,
    )
    .run();
  const changes = Number(result.meta["changes"] ?? 0);
  if (changes > 0) {
    const draft = await getArticleDraft(db, input.contentId);
    if (!draft) throw new CorruptPersistedDataError(`article_drafts.${input.contentId}`, null);
    return { ok: true, draft };
  }
  const current = await getArticleDraft(db, input.contentId);
  return current
    ? { ok: false, reason: "stale-version", currentVersion: current.version }
    : { ok: false, reason: "not-found" };
}

/** Full draft + its current per-usage review decisions in one D1 transaction.
 * The confirmation statements are gated by the optimistic next version, so a
 * stale UPDATE neither changes the draft nor its review evidence. */
export async function saveArticleDraftWithMediaReview(
  db: D1Database,
  input: SaveArticleDraftInput & { confirmations: readonly WriteMediaReviewConfirmation[] },
): Promise<SaveArticleDraftResult> {
  const metadata = articleDraftMetadataSchema.parse(input.metadata);
  const document = editorialDocumentSchema.parse(input.document);
  const caseGuard = input.requiredPublishedCases?.length
    ? input.requiredPublishedCases
        .map(
          () =>
            "EXISTS (SELECT 1 FROM case_publication_head WHERE content_id = ? AND revision_id = ?)",
        )
        .join(" AND ")
    : "1 = 1";
  const caseBindings =
    input.requiredPublishedCases?.flatMap((item) => [item.contentId, item.revisionId]) ?? [];
  const generation = crypto.randomUUID();
  const update = db
    .prepare(
      `UPDATE article_drafts
       SET version = version + 1, metadata_json = ?, document_json = ?, updated_at = ?,
           media_review_generation = ?
       WHERE content_id = ? AND version = ? AND trashed_at IS NULL AND ${caseGuard}`,
    )
    .bind(
      JSON.stringify(metadata),
      JSON.stringify(document),
      input.now,
      generation,
      input.contentId,
      input.expectedVersion,
      ...caseBindings,
    );
  const result = await db.batch([
    update,
    ...replaceMediaReviewConfirmationStatements(
      db,
      input.contentId,
      generation,
      input.confirmations,
    ),
    db
      .prepare(
        "UPDATE article_drafts SET media_review_generation = NULL WHERE content_id = ? AND media_review_generation = ?",
      )
      .bind(input.contentId, generation),
  ]);
  if (Number(result[0]?.meta["changes"] ?? 0) > 0) {
    const draft = await getArticleDraft(db, input.contentId);
    if (!draft) throw new CorruptPersistedDataError(`article_drafts.${input.contentId}`, null);
    return { ok: true, draft };
  }
  const current = await getArticleDraft(db, input.contentId);
  return current
    ? { ok: false, reason: "stale-version", currentVersion: current.version }
    : { ok: false, reason: "not-found" };
}
