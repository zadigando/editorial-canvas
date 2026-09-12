ALTER TABLE article_drafts ADD COLUMN trashed_at TEXT;
ALTER TABLE article_drafts ADD COLUMN trashed_by TEXT;

ALTER TABLE case_drafts ADD COLUMN trashed_at TEXT;
ALTER TABLE case_drafts ADD COLUMN trashed_by TEXT;

ALTER TABLE organization_drafts ADD COLUMN trashed_at TEXT;
ALTER TABLE organization_drafts ADD COLUMN trashed_by TEXT;

CREATE TABLE IF NOT EXISTS editorial_lifecycle_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL
    CHECK (entity_type IN ('article', 'case', 'organization')),
  content_id TEXT NOT NULL,
  operation TEXT NOT NULL
    CHECK (operation IN ('trash', 'restore')),
  actor TEXT NOT NULL,
  occurred_at TEXT NOT NULL
);
