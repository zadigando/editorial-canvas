-- MM Editorial — Slice 6A: persistent Organizations.
-- Entity-specific tables deliberately preserve the Article schema and its FKs.

CREATE TABLE IF NOT EXISTS organizations (
  content_id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS organization_drafts (
  content_id TEXT PRIMARY KEY REFERENCES organizations (content_id),
  version INTEGER NOT NULL,
  metadata_json TEXT NOT NULL,
  media_review_generation TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS organization_revisions (
  revision_id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL REFERENCES organizations (content_id),
  organization_json TEXT NOT NULL,
  content_fingerprint TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS organization_revisions_by_content
  ON organization_revisions (content_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS organization_revision_identity
  ON organization_revisions (content_id, revision_id);

CREATE TRIGGER IF NOT EXISTS organization_revisions_immutable
BEFORE UPDATE ON organization_revisions
BEGIN
  SELECT RAISE(ABORT, 'organization_revisions rows are immutable; create a new revision instead');
END;

CREATE TABLE IF NOT EXISTS organization_canonical_urls (
  canonical_path TEXT PRIMARY KEY,
  content_id TEXT NOT NULL REFERENCES organizations (content_id),
  is_primary INTEGER NOT NULL DEFAULT 1,
  reserved_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS organization_primary_url_by_content
  ON organization_canonical_urls (content_id) WHERE is_primary = 1;

CREATE TABLE IF NOT EXISTS organization_publication_head (
  content_id TEXT PRIMARY KEY REFERENCES organizations (content_id),
  revision_id TEXT NOT NULL,
  published_at TEXT NOT NULL,
  FOREIGN KEY (content_id, revision_id)
    REFERENCES organization_revisions (content_id, revision_id)
);

CREATE TABLE IF NOT EXISTS organization_publication_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  content_id TEXT NOT NULL REFERENCES organizations (content_id),
  revision_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('publish', 'withdraw')),
  actor TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  FOREIGN KEY (content_id, revision_id)
    REFERENCES organization_revisions (content_id, revision_id)
);
CREATE INDEX IF NOT EXISTS organization_events_by_content
  ON organization_publication_events (content_id, id);

CREATE TABLE IF NOT EXISTS organization_media_review_confirmations (
  content_id TEXT NOT NULL REFERENCES organizations (content_id),
  target TEXT NOT NULL CHECK (target = 'organization.logo'),
  media_id TEXT NOT NULL REFERENCES media_assets (media_id),
  rights_fingerprint TEXT,
  rights_confirmed_by TEXT,
  rights_confirmed_at TEXT,
  accessibility_fingerprint TEXT,
  accessibility_confirmed_by TEXT,
  accessibility_confirmed_at TEXT,
  PRIMARY KEY (content_id, target),
  CHECK (
    (rights_fingerprint IS NULL AND rights_confirmed_by IS NULL AND rights_confirmed_at IS NULL)
    OR (rights_fingerprint IS NOT NULL AND rights_confirmed_by IS NOT NULL AND rights_confirmed_at IS NOT NULL)
  ),
  CHECK (
    (accessibility_fingerprint IS NULL AND accessibility_confirmed_by IS NULL AND accessibility_confirmed_at IS NULL)
    OR (accessibility_fingerprint IS NOT NULL AND accessibility_confirmed_by IS NOT NULL AND accessibility_confirmed_at IS NOT NULL)
  )
);
