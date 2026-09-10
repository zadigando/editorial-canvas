-- Per-Article, per-usage review decisions for native managed media.
-- Fingerprints bind each decision to the exact current target/media/alt facts;
-- actor and timestamp are supplied only by the trusted server context.
ALTER TABLE article_drafts ADD COLUMN media_review_generation TEXT;

CREATE TABLE IF NOT EXISTS media_review_confirmations (
  content_id TEXT NOT NULL REFERENCES articles (content_id),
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
    OR
    (rights_fingerprint IS NOT NULL AND rights_confirmed_by IS NOT NULL AND rights_confirmed_at IS NOT NULL)
  ),
  CHECK (
    (accessibility_fingerprint IS NULL AND accessibility_confirmed_by IS NULL AND accessibility_confirmed_at IS NULL)
    OR
    (accessibility_fingerprint IS NOT NULL AND accessibility_confirmed_by IS NOT NULL AND accessibility_confirmed_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS media_review_confirmations_by_content
  ON media_review_confirmations (content_id, target);
