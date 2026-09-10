import type { D1Database } from "../db/d1-types.ts";
import type { SupportedImageMimeType } from "../media/sniff.ts";

export type MediaAssetRow = {
  mediaId: string;
  objectKey: string;
  contentHash: string;
  mimeType: SupportedImageMimeType;
  byteSize: number;
  width: number;
  height: number;
  uploadedBy: string;
  createdAt: string;
};

export type CreateMediaAssetInput = {
  mediaId: string;
  objectKey: string;
  contentHash: string;
  mimeType: SupportedImageMimeType;
  byteSize: number;
  width: number;
  height: number;
  uploadedBy: string;
  now: string;
};

type MediaAssetDbRow = {
  media_id: string;
  object_key: string;
  content_hash: string;
  mime_type: string;
  byte_size: number;
  width: number;
  height: number;
  uploaded_by: string;
  created_at: string;
};

function parseRow(row: MediaAssetDbRow): MediaAssetRow {
  return {
    mediaId: row.media_id,
    objectKey: row.object_key,
    contentHash: row.content_hash,
    mimeType: row.mime_type as SupportedImageMimeType,
    byteSize: row.byte_size,
    width: row.width,
    height: row.height,
    uploadedBy: row.uploaded_by,
    createdAt: row.created_at,
  };
}

/**
 * Content-addressed insert: `mediaId` already is a deterministic function
 * of these same bytes (see media/identity.ts), so a second insert attempt
 * for an identical mediaId is a safe, idempotent no-op — `ON CONFLICT DO
 * NOTHING` rather than a column-by-column reconciliation, because every
 * other column is itself a deterministic function of the same bytes the
 * first insert already recorded. This also makes concurrent identical
 * uploads race-safe without a separate application-level lock.
 *
 * Callers MUST only call this after a successful R2 write of the same
 * bytes under the same object key (see admin/media-upload.ts) — this
 * function has no way to verify that itself, so the ordering invariant
 * ("a D1 row must never claim a valid asset exists when the R2 write
 * failed") is the caller's responsibility, not this module's.
 */
export async function createMediaAsset(
  db: D1Database,
  input: CreateMediaAssetInput,
): Promise<MediaAssetRow> {
  await db
    .prepare(
      `INSERT INTO media_assets
         (media_id, object_key, content_hash, mime_type, byte_size, width, height, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (media_id) DO NOTHING`,
    )
    .bind(
      input.mediaId,
      input.objectKey,
      input.contentHash,
      input.mimeType,
      input.byteSize,
      input.width,
      input.height,
      input.uploadedBy,
      input.now,
    )
    .run();
  const row = await getMediaAsset(db, input.mediaId);
  if (!row) throw new Error(`media_assets.${input.mediaId} missing immediately after insert`);
  return row;
}

export async function getMediaAsset(
  db: D1Database,
  mediaId: string,
): Promise<MediaAssetRow | null> {
  const row = await db
    .prepare(
      `SELECT media_id, object_key, content_hash, mime_type, byte_size, width, height, uploaded_by, created_at
       FROM media_assets WHERE media_id = ?`,
    )
    .bind(mediaId)
    .first<MediaAssetDbRow>();
  return row ? parseRow(row) : null;
}

export async function getMediaAssets(
  db: D1Database,
  mediaIds: readonly string[],
): Promise<MediaAssetRow[]> {
  const ids = [...new Set(mediaIds)];
  if (!ids.length) return [];
  const rows = await db
    .prepare(
      `SELECT media_id, object_key, content_hash, mime_type, byte_size, width, height, uploaded_by, created_at
       FROM media_assets WHERE media_id IN (${ids.map(() => "?").join(", ")})`,
    )
    .bind(...ids)
    .all<MediaAssetDbRow>();
  if (!rows.success) throw new Error("Unable to read media assets");
  return rows.results.map(parseRow);
}
