-- Adds a 4th wordpress_archive_assets.variant_role value: 'derived' — a
-- locally-generated renderable derivative of an already-archived 'source'
-- master (see tools/wordpress-hydration/oversized-cover-derivative-*.ts),
-- distinct from 'full-size' (a WordPress-server-generated rendition of the
-- original attachment, not something this codebase produces) and from
-- 'direct' (a directly-linked external URL, never a re-encoding of an
-- existing archived asset). Neither existing value honestly describes this
-- case, so this is a real model extension, not a cosmetic rename.
--
-- SQLite cannot ALTER a CHECK constraint in place, so this rebuilds the
-- table: rename it aside, recreate it with the widened constraint, copy
-- every existing row across UNCHANGED (no column added, no data touched),
-- drop the old table, and recreate its indexes/triggers on the new one.
-- Every existing row's exact bytes/columns survive this rebuild — this is
-- schema-only, never a data migration.

ALTER TABLE wordpress_archive_assets RENAME TO wordpress_archive_assets_pre_0013;

CREATE TABLE wordpress_archive_assets (
  asset_key TEXT PRIMARY KEY,
  wordpress_media_id INTEGER,
  variant_role TEXT NOT NULL CHECK (variant_role IN ('source', 'full-size', 'direct', 'derived')),
  source_url TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  object_key TEXT NOT NULL CHECK (object_key = 'wordpress-public-archive/sha256/' || sha256),
  byte_size INTEGER NOT NULL CHECK (byte_size > 0),
  mime_type TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  disposition TEXT NOT NULL CHECK (disposition IN ('renderable', 'download-only', 'quarantined')),
  metadata_json TEXT NOT NULL,
  imported_at TEXT NOT NULL,
  CHECK (disposition <> 'quarantined' OR mime_type = 'application/octet-stream'),
  CHECK (disposition <> 'renderable' OR mime_type LIKE 'image/%')
);

INSERT INTO wordpress_archive_assets
  (asset_key, wordpress_media_id, variant_role, source_url, original_filename,
   sha256, object_key, byte_size, mime_type, width, height, disposition,
   metadata_json, imported_at)
SELECT
  asset_key, wordpress_media_id, variant_role, source_url, original_filename,
  sha256, object_key, byte_size, mime_type, width, height, disposition,
  metadata_json, imported_at
FROM wordpress_archive_assets_pre_0013;

DROP TABLE wordpress_archive_assets_pre_0013;

CREATE INDEX IF NOT EXISTS wordpress_archive_assets_by_hash
  ON wordpress_archive_assets (sha256);
CREATE INDEX IF NOT EXISTS wordpress_archive_assets_by_wordpress_id
  ON wordpress_archive_assets (wordpress_media_id);
CREATE TRIGGER IF NOT EXISTS wordpress_archive_assets_immutable
BEFORE UPDATE ON wordpress_archive_assets BEGIN
  SELECT RAISE(ABORT, 'WordPress archive asset rows are immutable');
END;
CREATE TRIGGER IF NOT EXISTS wordpress_archive_assets_no_delete
BEFORE DELETE ON wordpress_archive_assets BEGIN
  SELECT RAISE(ABORT, 'WordPress archive asset rows cannot be deleted');
END;
