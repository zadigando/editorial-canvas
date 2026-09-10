-- MM Editorial — Slice 4A: native media storage foundation.
--
-- Infrastructure facts only — object key, mime type, byte size, measured
-- dimensions, who uploaded it and when. Deliberately NOT part of
-- EditorialDocument's fingerprinted content tree (see src/content/fingerprint.ts):
-- a NativeEditorialMediaReference's `mediaId` stays the opaque string the
-- schema already treats it as, so this table's existence changes nothing
-- about how any existing document, revision or fingerprint is computed.
--
-- media_id is the same "native-image:<sha256-hex>" identity
-- src/server/editorial/media/identity.ts computes from the uploaded bytes
-- themselves — same bytes always produce the same media_id, different bytes
-- always produce a different one. Rows are never UPDATEd: a "replacement"
-- image is simply a new row under a new, different media_id (different
-- bytes hash differently), never an edit to an existing row. No DELETE
-- statement against this table exists anywhere in the application — see
-- src/server/editorial/README.md's Slice 4A section for why (immutable
-- published revisions may reference an asset indefinitely; garbage
-- collection is explicit future work, not a default).
CREATE TABLE IF NOT EXISTS media_assets (
  media_id TEXT PRIMARY KEY,
  object_key TEXT NOT NULL,
  -- Redundant with the hex suffix of media_id today (same hash), kept as
  -- its own column in case the id scheme or hash algorithm ever changes
  -- independently of this value later.
  content_hash TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  byte_size INTEGER NOT NULL CHECK (byte_size > 0),
  width INTEGER NOT NULL CHECK (width > 0),
  height INTEGER NOT NULL CHECK (height > 0),
  -- Always actor.id from a verified Cloudflare Access identity
  -- (see src/server/editorial/auth/index.ts) — never browser-supplied.
  uploaded_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
