import type {
  ArticleProductionResult,
  ProductionBlocker,
} from "../../../application/article-production.ts";
import type { D1Database } from "../db/d1-types.ts";
import { reserveCanonicalPath } from "./canonical-urls.ts";

export type PublishOutcome =
  | { ok: true; contentId: string; revisionId: string; canonicalPath: string; publishedAt: string }
  | { ok: false; reason: "blocked"; blockers: ProductionBlocker[] }
  | { ok: false; reason: "identity-mismatch" }
  | { ok: false; reason: "url-conflict"; ownedBy: string };

/**
 * ASSESS → READY ProductionArticlePackage → PERSIST PUBLIC SELECTION.
 *
 * This function does not decide whether content is safe to publish — it
 * consumes that decision. The caller must have already run the real
 * assessArticleProduction() (src/application/article-production.ts), which
 * already checks assembly validity, readiness, publication authorization,
 * archive state, public URL resolution and SEO completeness. A BLOCKED
 * result is rejected immediately, before any write is attempted: it is
 * structurally impossible for this function to persist a BLOCKED assessment
 * as public state. There is no separate isPublishable()/canGoLive() here —
 * only that one check against the existing boundary's own verdict.
 *
 * `contentId` is required as an explicit argument (not read off the
 * package) specifically so a caller-supplied identity that contradicts the
 * package's own `identity.contentId` is caught as a mismatch, not silently
 * trusted — the package's own fields are what get persisted, never the
 * caller's separately-passed value.
 *
 * Atomicity: publishing has two phases, deliberately not one single batch.
 * Phase 1 (URL reservation, via the same reserveCanonicalPath used
 * elsewhere) is committed first and is itself race-safe/idempotent — a
 * canonical path may legitimately be reserved for content that is not
 * (yet, or no longer) published, so it is not itself "publication state".
 * Only once that succeeds does phase 2 run: the publication-head upsert and
 * the audit event insert, together in one db.batch() call so those two are
 * atomic with each other (both apply or neither does) — preventing exactly
 * the "pointer updated but no audit record" half-write this slice must
 * avoid. A URL conflict aborts before phase 2 runs at all, so the pointer
 * is never updated to reference an unreserved/contested path.
 */
export async function publishProductionPackage(
  db: D1Database,
  contentId: string,
  result: ArticleProductionResult,
  actor: string,
  now: string,
): Promise<PublishOutcome> {
  if (result.state !== "READY") return { ok: false, reason: "blocked", blockers: result.blockers };
  const pkg = result.value;
  if (pkg.identity.contentId !== contentId) return { ok: false, reason: "identity-mismatch" };

  const reservation = await reserveCanonicalPath(db, contentId, pkg.publicUrl.canonicalPath, now);
  if (!reservation.ok) return { ok: false, reason: "url-conflict", ownedBy: reservation.ownedBy };

  await db.batch([
    db
      .prepare(
        `INSERT INTO article_publication_head
           (content_id, revision_id, assembly_id, published_at, editorial_date)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(content_id) DO UPDATE SET
           revision_id = excluded.revision_id,
           assembly_id = excluded.assembly_id,
           published_at = excluded.published_at,
           editorial_date = excluded.editorial_date`,
      )
      .bind(contentId, pkg.identity.revisionId, pkg.assemblyId, now, pkg.editorialDate ?? null),
    db
      .prepare(
        `INSERT INTO publication_events (content_id, revision_id, operation, actor, occurred_at)
         VALUES (?, ?, 'publish', ?, ?)`,
      )
      .bind(contentId, pkg.identity.revisionId, actor, now),
  ]);

  return {
    ok: true,
    contentId,
    revisionId: pkg.identity.revisionId,
    canonicalPath: reservation.canonicalPath,
    publishedAt: now,
  };
}

export type PublishedArticlePointer = {
  contentId: string;
  revisionId: string;
  assemblyId: string;
  publishedAt: string;
  /** Denormalized projection of the selected revision's Article.editorialDate
   * — see the 0011 migration. Internal-only in this slice: never the
   * user-facing Article date until a later slice wires public ordering. */
  editorialDate: string | null;
};

export async function getPublishedArticle(
  db: D1Database,
  contentId: string,
): Promise<PublishedArticlePointer | null> {
  const row = await db
    .prepare(
      "SELECT content_id, revision_id, assembly_id, published_at, editorial_date FROM article_publication_head WHERE content_id = ?",
    )
    .bind(contentId)
    .first<{
      content_id: string;
      revision_id: string;
      assembly_id: string;
      published_at: string;
      editorial_date: string | null;
    }>();
  return row
    ? {
        contentId: row.content_id,
        revisionId: row.revision_id,
        assemblyId: row.assembly_id,
        publishedAt: row.published_at,
        editorialDate: row.editorial_date,
      }
    : null;
}

export type WithdrawOutcome =
  { ok: true; previousRevisionId: string } | { ok: false; reason: "not-published" };

/**
 * Deletes the publication-head row rather than nulling a column — "nothing
 * published" and "no row" are the same state. Never touches article_revisions
 * (the revision stays stored, unchanged, forever), article_drafts (untouched)
 * or canonical_urls (the reservation is preserved so the same content can
 * republish to the same path later; withdrawal is not archive, and archive
 * status itself lives on the Article/RevisionCandidate contract, never
 * mutated here).
 */
export async function withdrawPublishedArticle(
  db: D1Database,
  contentId: string,
  actor: string,
  now: string,
): Promise<WithdrawOutcome> {
  const current = await getPublishedArticle(db, contentId);
  if (!current) return { ok: false, reason: "not-published" };
  await db.batch([
    db.prepare("DELETE FROM article_publication_head WHERE content_id = ?").bind(contentId),
    db
      .prepare(
        `INSERT INTO publication_events (content_id, revision_id, operation, actor, occurred_at)
         VALUES (?, ?, 'withdraw', ?, ?)`,
      )
      .bind(contentId, current.revisionId, actor, now),
  ]);
  return { ok: true, previousRevisionId: current.revisionId };
}

export type PublicationEvent = {
  sequence: number;
  operation: "publish" | "withdraw";
  revisionId: string | null;
  actor: string;
  occurredAt: string;
};

export async function listPublicationEvents(
  db: D1Database,
  contentId: string,
): Promise<PublicationEvent[]> {
  const rows = await db
    .prepare(
      `SELECT id, operation, revision_id, actor, occurred_at FROM publication_events
       WHERE content_id = ? ORDER BY id ASC`,
    )
    .bind(contentId)
    .all<{
      id: number;
      operation: string;
      revision_id: string | null;
      actor: string;
      occurred_at: string;
    }>();
  return rows.results.map((row) => ({
    sequence: row.id,
    operation: row.operation as "publish" | "withdraw",
    revisionId: row.revision_id,
    actor: row.actor,
    occurredAt: row.occurred_at,
  }));
}
