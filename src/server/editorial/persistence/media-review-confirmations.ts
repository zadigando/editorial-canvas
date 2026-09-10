import type { D1Database } from "../db/d1-types.ts";

export type MediaReviewConfirmationRow = {
  contentId: string;
  target: string;
  mediaId: string;
  rightsFingerprint: string | null;
  rightsConfirmedBy: string | null;
  rightsConfirmedAt: string | null;
  accessibilityFingerprint: string | null;
  accessibilityConfirmedBy: string | null;
  accessibilityConfirmedAt: string | null;
};

export type WriteMediaReviewConfirmation = Omit<MediaReviewConfirmationRow, "contentId">;

type DbRow = {
  content_id: string;
  target: string;
  media_id: string;
  rights_fingerprint: string | null;
  rights_confirmed_by: string | null;
  rights_confirmed_at: string | null;
  accessibility_fingerprint: string | null;
  accessibility_confirmed_by: string | null;
  accessibility_confirmed_at: string | null;
};

const parse = (row: DbRow): MediaReviewConfirmationRow => ({
  contentId: row.content_id,
  target: row.target,
  mediaId: row.media_id,
  rightsFingerprint: row.rights_fingerprint,
  rightsConfirmedBy: row.rights_confirmed_by,
  rightsConfirmedAt: row.rights_confirmed_at,
  accessibilityFingerprint: row.accessibility_fingerprint,
  accessibilityConfirmedBy: row.accessibility_confirmed_by,
  accessibilityConfirmedAt: row.accessibility_confirmed_at,
});

export async function listMediaReviewConfirmations(
  db: D1Database,
  contentId: string,
): Promise<MediaReviewConfirmationRow[]> {
  const rows = await db
    .prepare(
      `SELECT content_id, target, media_id, rights_fingerprint, rights_confirmed_by,
       rights_confirmed_at, accessibility_fingerprint, accessibility_confirmed_by,
       accessibility_confirmed_at FROM media_review_confirmations
       WHERE content_id = ? ORDER BY target ASC`,
    )
    .bind(contentId)
    .all<DbRow>();
  if (!rows.success) throw new Error("Unable to read media review confirmations");
  return rows.results.map(parse);
}

/** Statements are designed to join an optimistic draft UPDATE in one D1
 * batch. Every mutation is gated by the newly-written draft version, so a
 * stale save cannot alter confirmations even though the batch still runs. */
export function replaceMediaReviewConfirmationStatements(
  db: D1Database,
  contentId: string,
  generation: string,
  confirmations: readonly WriteMediaReviewConfirmation[],
) {
  const guard =
    "EXISTS (SELECT 1 FROM article_drafts WHERE content_id = ? AND media_review_generation = ?)";
  return [
    db
      .prepare(`DELETE FROM media_review_confirmations WHERE content_id = ? AND ${guard}`)
      .bind(contentId, contentId, generation),
    ...confirmations.map((item) =>
      db
        .prepare(
          `INSERT INTO media_review_confirmations
           (content_id, target, media_id, rights_fingerprint, rights_confirmed_by,
            rights_confirmed_at, accessibility_fingerprint, accessibility_confirmed_by,
            accessibility_confirmed_at)
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard}`,
        )
        .bind(
          contentId,
          item.target,
          item.mediaId,
          item.rightsFingerprint,
          item.rightsConfirmedBy,
          item.rightsConfirmedAt,
          item.accessibilityFingerprint,
          item.accessibilityConfirmedBy,
          item.accessibilityConfirmedAt,
          contentId,
          generation,
        ),
    ),
  ];
}
