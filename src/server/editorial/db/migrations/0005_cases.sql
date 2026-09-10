-- MM Editorial — Slice 6B: persistent Cases.
-- Additive, entity-specific persistence. Existing Article/Organization tables remain unchanged.

CREATE TABLE IF NOT EXISTS cases (
  content_id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS case_drafts (
  content_id TEXT PRIMARY KEY REFERENCES cases (content_id),
  version INTEGER NOT NULL,
  metadata_json TEXT NOT NULL,
  document_json TEXT NOT NULL,
  media_review_generation TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS case_revisions (
  revision_id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL REFERENCES cases (content_id),
  case_json TEXT NOT NULL,
  document_json TEXT NOT NULL,
  organization_snapshots_json TEXT NOT NULL,
  content_fingerprint TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS case_revisions_by_content
  ON case_revisions (content_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS case_revision_identity
  ON case_revisions (content_id, revision_id);

CREATE TRIGGER IF NOT EXISTS case_revisions_immutable
BEFORE UPDATE ON case_revisions
BEGIN
  SELECT RAISE(ABORT, 'case_revisions rows are immutable; create a new revision instead');
END;

CREATE TABLE IF NOT EXISTS case_canonical_urls (
  canonical_path TEXT PRIMARY KEY,
  content_id TEXT NOT NULL REFERENCES cases (content_id),
  is_primary INTEGER NOT NULL DEFAULT 1,
  reserved_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS case_primary_url_by_content
  ON case_canonical_urls (content_id) WHERE is_primary = 1;

CREATE TABLE IF NOT EXISTS case_publication_head (
  content_id TEXT PRIMARY KEY REFERENCES cases (content_id),
  revision_id TEXT NOT NULL,
  published_at TEXT NOT NULL,
  FOREIGN KEY (content_id, revision_id)
    REFERENCES case_revisions (content_id, revision_id)
);

CREATE TABLE IF NOT EXISTS case_publication_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  content_id TEXT NOT NULL REFERENCES cases (content_id),
  revision_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('publish', 'withdraw')),
  actor TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  FOREIGN KEY (content_id, revision_id)
    REFERENCES case_revisions (content_id, revision_id)
);
CREATE INDEX IF NOT EXISTS case_events_by_content
  ON case_publication_events (content_id, id);

CREATE TABLE IF NOT EXISTS case_media_review_confirmations (
  content_id TEXT NOT NULL REFERENCES cases (content_id),
  target TEXT NOT NULL,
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
CREATE INDEX IF NOT EXISTS case_media_reviews_by_content
  ON case_media_review_confirmations (content_id, target);
