-- MM Editorial — Organization highlights image-replace: widen
-- organization_media_review_confirmations to admit multiple targets.
--
-- Built when Organization had exactly one native-media usage (the logo),
-- this table's `target` column was CHECK-constrained to the single literal
-- 'organization.logo' — unlike case_media_review_confirmations and
-- event_media_review_confirmations, which always used a plain `target TEXT
-- NOT NULL` because Case/Event always had multiple native-media targets
-- (cover + body images). Organization now also needs multiple targets (the
-- logo, plus one per highlight thumbnail — 'organization.highlights.<index>'),
-- so this migration rebuilds the table with that same unconstrained shape,
-- preserving every existing row via the create-copy-drop-rename rebuild
-- 0008 already established for widening a CHECK constraint in SQLite.
CREATE TABLE organization_media_review_confirmations_v2 (
  content_id TEXT NOT NULL REFERENCES organizations (content_id),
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

INSERT INTO organization_media_review_confirmations_v2
  (content_id, target, media_id, rights_fingerprint, rights_confirmed_by, rights_confirmed_at,
   accessibility_fingerprint, accessibility_confirmed_by, accessibility_confirmed_at)
SELECT content_id, target, media_id, rights_fingerprint, rights_confirmed_by, rights_confirmed_at,
       accessibility_fingerprint, accessibility_confirmed_by, accessibility_confirmed_at
FROM organization_media_review_confirmations;

DROP TABLE organization_media_review_confirmations;
ALTER TABLE organization_media_review_confirmations_v2 RENAME TO organization_media_review_confirmations;

CREATE INDEX organization_media_reviews_by_content
  ON organization_media_review_confirmations (content_id, target);
