-- MM Editorial — Permanent Delete foundation.
--
-- Canonical reservations intentionally outlive deleted roots. The replacement
-- INSERT/UPDATE triggers retain the old FK's admission invariant for every new
-- or reassigned reservation, while allowing an already-stored reservation to
-- remain after its root is permanently removed.

CREATE TABLE editorial_lifecycle_events_v2 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  attempt_id TEXT,
  entity_type TEXT NOT NULL
    CHECK (entity_type IN ('article', 'case', 'organization')),
  content_id TEXT NOT NULL,
  operation TEXT NOT NULL
    CHECK (operation IN ('trash', 'restore', 'permanent-delete')),
  entity_label TEXT,
  actor TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  CHECK (
    (operation IN ('trash', 'restore') AND attempt_id IS NULL AND entity_label IS NULL)
    OR
    (operation = 'permanent-delete' AND attempt_id IS NOT NULL AND entity_label IS NOT NULL)
  )
);

INSERT INTO editorial_lifecycle_events_v2
  (id, attempt_id, entity_type, content_id, operation, entity_label, actor, occurred_at)
SELECT id, NULL, entity_type, content_id, operation, NULL, actor, occurred_at
FROM editorial_lifecycle_events;

DROP TABLE editorial_lifecycle_events;
ALTER TABLE editorial_lifecycle_events_v2 RENAME TO editorial_lifecycle_events;

CREATE UNIQUE INDEX editorial_lifecycle_attempt
  ON editorial_lifecycle_events (attempt_id) WHERE attempt_id IS NOT NULL;
CREATE UNIQUE INDEX editorial_permanent_delete_identity
  ON editorial_lifecycle_events (entity_type, content_id)
  WHERE operation = 'permanent-delete';

CREATE TABLE canonical_urls_v2 (
  canonical_path TEXT PRIMARY KEY,
  content_id TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 1,
  reserved_at TEXT NOT NULL
);
INSERT INTO canonical_urls_v2
  (canonical_path, content_id, is_primary, reserved_at)
SELECT canonical_path, content_id, is_primary, reserved_at FROM canonical_urls;
DROP TABLE canonical_urls;
ALTER TABLE canonical_urls_v2 RENAME TO canonical_urls;
CREATE INDEX canonical_urls_by_content ON canonical_urls (content_id);

CREATE TABLE case_canonical_urls_v2 (
  canonical_path TEXT PRIMARY KEY,
  content_id TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 1,
  reserved_at TEXT NOT NULL
);
INSERT INTO case_canonical_urls_v2
  (canonical_path, content_id, is_primary, reserved_at)
SELECT canonical_path, content_id, is_primary, reserved_at FROM case_canonical_urls;
DROP TABLE case_canonical_urls;
ALTER TABLE case_canonical_urls_v2 RENAME TO case_canonical_urls;
CREATE UNIQUE INDEX case_primary_url_by_content
  ON case_canonical_urls (content_id) WHERE is_primary = 1;

CREATE TABLE organization_canonical_urls_v2 (
  canonical_path TEXT PRIMARY KEY,
  content_id TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 1,
  reserved_at TEXT NOT NULL
);
INSERT INTO organization_canonical_urls_v2
  (canonical_path, content_id, is_primary, reserved_at)
SELECT canonical_path, content_id, is_primary, reserved_at
FROM organization_canonical_urls;
DROP TABLE organization_canonical_urls;
ALTER TABLE organization_canonical_urls_v2 RENAME TO organization_canonical_urls;
CREATE UNIQUE INDEX organization_primary_url_by_content
  ON organization_canonical_urls (content_id) WHERE is_primary = 1;

CREATE TRIGGER canonical_urls_require_article_on_insert
BEFORE INSERT ON canonical_urls
WHEN NOT EXISTS (
  SELECT 1 FROM articles WHERE content_id = NEW.content_id
)
BEGIN
  SELECT RAISE(ABORT, 'canonical Article owner does not exist');
END;

CREATE TRIGGER canonical_urls_require_article_on_owner_update
BEFORE UPDATE OF content_id ON canonical_urls
WHEN NOT EXISTS (
  SELECT 1 FROM articles WHERE content_id = NEW.content_id
)
BEGIN
  SELECT RAISE(ABORT, 'canonical Article owner does not exist');
END;

CREATE TRIGGER case_canonical_urls_require_case_on_insert
BEFORE INSERT ON case_canonical_urls
WHEN NOT EXISTS (
  SELECT 1 FROM cases WHERE content_id = NEW.content_id
)
BEGIN
  SELECT RAISE(ABORT, 'canonical Case owner does not exist');
END;

CREATE TRIGGER case_canonical_urls_require_case_on_owner_update
BEFORE UPDATE OF content_id ON case_canonical_urls
WHEN NOT EXISTS (
  SELECT 1 FROM cases WHERE content_id = NEW.content_id
)
BEGIN
  SELECT RAISE(ABORT, 'canonical Case owner does not exist');
END;

CREATE TRIGGER organization_canonical_urls_require_organization_on_insert
BEFORE INSERT ON organization_canonical_urls
WHEN NOT EXISTS (
  SELECT 1 FROM organizations WHERE content_id = NEW.content_id
)
BEGIN
  SELECT RAISE(ABORT, 'canonical Organization owner does not exist');
END;

CREATE TRIGGER organization_canonical_urls_require_organization_on_owner_update
BEFORE UPDATE OF content_id ON organization_canonical_urls
WHEN NOT EXISTS (
  SELECT 1 FROM organizations WHERE content_id = NEW.content_id
)
BEGIN
  SELECT RAISE(ABORT, 'canonical Organization owner does not exist');
END;

-- A deleted identity is never recreated. The entity type is part of every
-- lookup so an opaque value used by another vertical remains independent.
CREATE TRIGGER articles_reject_permanently_deleted_identity
BEFORE INSERT ON articles
WHEN EXISTS (
  SELECT 1 FROM editorial_lifecycle_events
  WHERE entity_type = 'article' AND content_id = NEW.content_id
    AND operation = 'permanent-delete'
)
BEGIN
  SELECT RAISE(ABORT, 'Article identity was permanently deleted');
END;

CREATE TRIGGER cases_reject_permanently_deleted_identity
BEFORE INSERT ON cases
WHEN EXISTS (
  SELECT 1 FROM editorial_lifecycle_events
  WHERE entity_type = 'case' AND content_id = NEW.content_id
    AND operation = 'permanent-delete'
)
BEGIN
  SELECT RAISE(ABORT, 'Case identity was permanently deleted');
END;

CREATE TRIGGER organizations_reject_permanently_deleted_identity
BEFORE INSERT ON organizations
WHEN EXISTS (
  SELECT 1 FROM editorial_lifecycle_events
  WHERE entity_type = 'organization' AND content_id = NEW.content_id
    AND operation = 'permanent-delete'
)
BEGIN
  SELECT RAISE(ABORT, 'Organization identity was permanently deleted');
END;

-- Relationship integrity is deliberately root-existence-only. Withdrawn and
-- trashed roots still exist and therefore remain valid preserved references.
CREATE TRIGGER article_drafts_require_relationship_roots_on_insert
BEFORE INSERT ON article_drafts
WHEN EXISTS (
  SELECT 1 FROM json_each(NEW.metadata_json, '$.caseIds') ref
  WHERE NOT EXISTS (
    SELECT 1 FROM cases WHERE content_id = ref.value
  )
) OR EXISTS (
  SELECT 1 FROM json_each(NEW.metadata_json, '$.organizationRefs') ref
  WHERE NOT EXISTS (
    SELECT 1 FROM organizations
    WHERE content_id = json_extract(ref.value, '$.organizationId')
  )
)
BEGIN
  SELECT RAISE(ABORT, 'Article relationship root does not exist');
END;

CREATE TRIGGER article_drafts_require_relationship_roots_on_metadata_update
BEFORE UPDATE OF metadata_json ON article_drafts
WHEN EXISTS (
  SELECT 1 FROM json_each(NEW.metadata_json, '$.caseIds') ref
  WHERE NOT EXISTS (
    SELECT 1 FROM cases WHERE content_id = ref.value
  )
) OR EXISTS (
  SELECT 1 FROM json_each(NEW.metadata_json, '$.organizationRefs') ref
  WHERE NOT EXISTS (
    SELECT 1 FROM organizations
    WHERE content_id = json_extract(ref.value, '$.organizationId')
  )
)
BEGIN
  SELECT RAISE(ABORT, 'Article relationship root does not exist');
END;

CREATE TRIGGER case_drafts_require_organization_roots_on_insert
BEFORE INSERT ON case_drafts
WHEN EXISTS (
  SELECT 1 FROM json_each(NEW.metadata_json, '$.organizationRefs') ref
  WHERE NOT EXISTS (
    SELECT 1 FROM organizations
    WHERE content_id = json_extract(ref.value, '$.organizationId')
  )
)
BEGIN
  SELECT RAISE(ABORT, 'Case Organization root does not exist');
END;

CREATE TRIGGER case_drafts_require_organization_roots_on_metadata_update
BEFORE UPDATE OF metadata_json ON case_drafts
WHEN EXISTS (
  SELECT 1 FROM json_each(NEW.metadata_json, '$.organizationRefs') ref
  WHERE NOT EXISTS (
    SELECT 1 FROM organizations
    WHERE content_id = json_extract(ref.value, '$.organizationId')
  )
)
BEGIN
  SELECT RAISE(ABORT, 'Case Organization root does not exist');
END;
