-- MM Editorial — Events persistence foundation (Slice A).
--
-- Follows the current Case/Organization conventions exactly: an
-- entity-specific table set (events/event_drafts/event_revisions/
-- event_canonical_urls/event_publication_head/event_publication_events/
-- event_media_review_confirmations), a post-0008 canonical-reservation
-- table (no root FK — admission triggers instead, so a reservation can
-- survive its root's eventual permanent deletion, same as the other three
-- canonical tables already do), and Trash fields present in event_drafts
-- from day one (article_drafts/case_drafts/organization_drafts only grew
-- trashed_at/trashed_by later, in 0007 — event_drafts needs no such
-- retrofit since it is created new, here).
--
-- Event occurrence (year/month/day precision) lives inside event_drafts'
-- own metadata_json / event_revisions' own event_json, exactly like every
-- other partial-precision fact in this schema (e.g. Organization's
-- relationship period) — never a dedicated occurrence_start/occurrence_end/
-- occurrence_precision column. See content/validation/archive.ts's
-- eventOccurrenceSchema for the validated shape.

CREATE TABLE events (
  content_id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);

CREATE TABLE event_drafts (
  content_id TEXT PRIMARY KEY REFERENCES events (content_id),
  version INTEGER NOT NULL,
  metadata_json TEXT NOT NULL,
  document_json TEXT NOT NULL,
  media_review_generation TEXT,
  trashed_at TEXT,
  trashed_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE event_revisions (
  revision_id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL REFERENCES events (content_id),
  event_json TEXT NOT NULL,
  document_json TEXT NOT NULL,
  organization_snapshots_json TEXT NOT NULL,
  content_fingerprint TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX event_revisions_by_content
  ON event_revisions (content_id, created_at);
CREATE UNIQUE INDEX event_revision_identity
  ON event_revisions (content_id, revision_id);

CREATE TRIGGER event_revisions_immutable
BEFORE UPDATE ON event_revisions
BEGIN
  SELECT RAISE(ABORT, 'event_revisions rows are immutable; create a new revision instead');
END;

-- Post-0008 shape directly: no root FK (so the reservation survives a later
-- permanent delete of its Event), admission enforced by trigger instead —
-- the other three canonical tables only reached this shape via a rebuild in
-- 0008; event_canonical_urls is created this way from the start.
CREATE TABLE event_canonical_urls (
  canonical_path TEXT PRIMARY KEY,
  content_id TEXT NOT NULL,
  is_primary INTEGER NOT NULL DEFAULT 1,
  reserved_at TEXT NOT NULL
);
CREATE INDEX event_canonical_urls_by_content ON event_canonical_urls (content_id);
CREATE UNIQUE INDEX event_primary_url_by_content
  ON event_canonical_urls (content_id) WHERE is_primary = 1;

CREATE TRIGGER event_canonical_urls_require_event_on_insert
BEFORE INSERT ON event_canonical_urls
WHEN NOT EXISTS (
  SELECT 1 FROM events WHERE content_id = NEW.content_id
)
BEGIN
  SELECT RAISE(ABORT, 'canonical Event owner does not exist');
END;

CREATE TRIGGER event_canonical_urls_require_event_on_owner_update
BEFORE UPDATE OF content_id ON event_canonical_urls
WHEN NOT EXISTS (
  SELECT 1 FROM events WHERE content_id = NEW.content_id
)
BEGIN
  SELECT RAISE(ABORT, 'canonical Event owner does not exist');
END;

CREATE TABLE event_publication_head (
  content_id TEXT PRIMARY KEY REFERENCES events (content_id),
  revision_id TEXT NOT NULL,
  published_at TEXT NOT NULL,
  FOREIGN KEY (content_id, revision_id)
    REFERENCES event_revisions (content_id, revision_id)
);

CREATE TABLE event_publication_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  content_id TEXT NOT NULL REFERENCES events (content_id),
  revision_id TEXT NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('publish', 'withdraw')),
  actor TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  FOREIGN KEY (content_id, revision_id)
    REFERENCES event_revisions (content_id, revision_id)
);
CREATE INDEX event_events_by_content
  ON event_publication_events (content_id, id);

-- Same shape as case_media_review_confirmations (a plain `target TEXT NOT
-- NULL`, not a single-value CHECK like organization_media_review_confirmations'
-- 'organization.logo') — an Event can have MULTIPLE native-media targets
-- (an optional cover plus any number of body images), same as Case.
CREATE TABLE event_media_review_confirmations (
  content_id TEXT NOT NULL REFERENCES events (content_id),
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
CREATE INDEX event_media_reviews_by_content
  ON event_media_review_confirmations (content_id, target);

-- Widen editorial_lifecycle_events.entity_type to admit 'event', using the
-- exact same SQLite table-rebuild posture 0008 already used for this same
-- table (SQLite's ALTER TABLE cannot modify a CHECK constraint — only
-- ADD COLUMN/RENAME TABLE/RENAME COLUMN/DROP COLUMN are supported). Every
-- existing row is copied across unchanged; no column, index or constraint
-- beyond the widened CHECK itself changes shape.
CREATE TABLE editorial_lifecycle_events_v3 (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  attempt_id TEXT,
  entity_type TEXT NOT NULL
    CHECK (entity_type IN ('article', 'case', 'organization', 'event')),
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

INSERT INTO editorial_lifecycle_events_v3
  (id, attempt_id, entity_type, content_id, operation, entity_label, actor, occurred_at)
SELECT id, attempt_id, entity_type, content_id, operation, entity_label, actor, occurred_at
FROM editorial_lifecycle_events;

DROP TABLE editorial_lifecycle_events;
-- Empirically required (verified directly against this project's real local
-- D1/SQLite engine before writing this migration, not assumed): by this
-- point in the schema's history, articles_reject_permanently_deleted_identity
-- (0008) already exists and references editorial_lifecycle_events by name in
-- its own trigger body, attached to a DIFFERENT table (articles). Without
-- this pragma, the very next statement — renaming editorial_lifecycle_events_v3
-- into that name — fails with "error in trigger
-- articles_reject_permanently_deleted_identity: no such table:
-- main.editorial_lifecycle_events": SQLite's default ALTER TABLE RENAME
-- eagerly re-verifies every OTHER trigger in the schema that mentions the
-- target name, and that re-verification transiently fails mid-rename. 0008's
-- own (first-ever) rebuild of this same table never hit this, because at
-- that point nothing yet referenced editorial_lifecycle_events from another
-- table's trigger — articles_reject_permanently_deleted_identity itself was
-- only created later in that same migration. legacy_alter_table disables
-- that unneeded re-verification pass; it is safe here specifically because
-- no other schema object anywhere references the throwaway "_v3" name being
-- renamed FROM, so there is nothing for the normal "smart" fixup to usefully
-- do in this specific rename. Scoped tightly to this one statement and
-- restored immediately after.
PRAGMA legacy_alter_table = ON;
ALTER TABLE editorial_lifecycle_events_v3 RENAME TO editorial_lifecycle_events;
PRAGMA legacy_alter_table = OFF;

-- DROP TABLE above already cascaded away the old indexes (SQLite drops an
-- index/trigger the moment its table is dropped) — recreated identically,
-- same names, on the renamed table, exactly as 0008 already did for itself.
CREATE UNIQUE INDEX editorial_lifecycle_attempt
  ON editorial_lifecycle_events (attempt_id) WHERE attempt_id IS NOT NULL;
CREATE UNIQUE INDEX editorial_permanent_delete_identity
  ON editorial_lifecycle_events (entity_type, content_id)
  WHERE operation = 'permanent-delete';

-- A deleted Event identity is never recreated — same rule as the other
-- three entities (0008).
CREATE TRIGGER events_reject_permanently_deleted_identity
BEFORE INSERT ON events
WHEN EXISTS (
  SELECT 1 FROM editorial_lifecycle_events
  WHERE entity_type = 'event' AND content_id = NEW.content_id
    AND operation = 'permanent-delete'
)
BEGIN
  SELECT RAISE(ABORT, 'Event identity was permanently deleted');
END;

-- Event draft Organization references must resolve to a real Organization
-- root — same root-existence-only discipline as every other relationship
-- trigger in this schema (withdrawn/trashed roots still exist and remain
-- valid references; only a genuinely nonexistent/permanently-deleted root
-- is rejected).
CREATE TRIGGER event_drafts_require_organization_roots_on_insert
BEFORE INSERT ON event_drafts
WHEN EXISTS (
  SELECT 1 FROM json_each(NEW.metadata_json, '$.organizationRefs') ref
  WHERE NOT EXISTS (
    SELECT 1 FROM organizations
    WHERE content_id = json_extract(ref.value, '$.organizationId')
  )
)
BEGIN
  SELECT RAISE(ABORT, 'Event Organization root does not exist');
END;

CREATE TRIGGER event_drafts_require_organization_roots_on_metadata_update
BEFORE UPDATE OF metadata_json ON event_drafts
WHEN EXISTS (
  SELECT 1 FROM json_each(NEW.metadata_json, '$.organizationRefs') ref
  WHERE NOT EXISTS (
    SELECT 1 FROM organizations
    WHERE content_id = json_extract(ref.value, '$.organizationId')
  )
)
BEGIN
  SELECT RAISE(ABORT, 'Event Organization root does not exist');
END;

-- Extend Article's existing relationship-root triggers (0008) to ALSO
-- require $.eventIds entries to resolve to a real Event root, without
-- weakening the existing caseIds/organizationRefs checks. SQLite cannot
-- ALTER a trigger's body — only DROP + CREATE, which is safe here because
-- triggers are independent objects, not baked into the table's on-disk
-- schema the way a CHECK constraint is (no rebuild needed, unlike the
-- editorial_lifecycle_events widening above). Renamed from
-- "..._relationship_roots_..." (unchanged — Article's trigger already used
-- the generic "relationship_roots" name because it already checked two
-- relationship kinds before this migration).
DROP TRIGGER article_drafts_require_relationship_roots_on_insert;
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
) OR EXISTS (
  SELECT 1 FROM json_each(NEW.metadata_json, '$.eventIds') ref
  WHERE NOT EXISTS (
    SELECT 1 FROM events WHERE content_id = ref.value
  )
)
BEGIN
  SELECT RAISE(ABORT, 'Article relationship root does not exist');
END;

DROP TRIGGER article_drafts_require_relationship_roots_on_metadata_update;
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
) OR EXISTS (
  SELECT 1 FROM json_each(NEW.metadata_json, '$.eventIds') ref
  WHERE NOT EXISTS (
    SELECT 1 FROM events WHERE content_id = ref.value
  )
)
BEGIN
  SELECT RAISE(ABORT, 'Article relationship root does not exist');
END;

-- Extend Case's existing Organization-root trigger (0008) to ALSO require
-- $.eventIds entries to resolve to a real Event root. Case draft metadata
-- does not have an eventIds key yet today (Slice B wires that field onto
-- CaseDraftMetadataSchema) — json_each() on a JSON path that does not exist
-- yields zero rows, not an error (verified empirically against this
-- project's real local D1 harness before writing this migration), so an
-- absent key is correctly treated as "zero references", never a false
-- rejection of every existing/new Case save. Name and error message are
-- intentionally kept unchanged (still "organization_roots"/"Case
-- Organization root does not exist") even though the WHEN clause now also
-- covers eventIds — existing tests assert this exact message string, and
-- renaming it would be a purely cosmetic change with no behavioral
-- benefit, not worth the added diff/regression surface.
DROP TRIGGER case_drafts_require_organization_roots_on_insert;
CREATE TRIGGER case_drafts_require_organization_roots_on_insert
BEFORE INSERT ON case_drafts
WHEN EXISTS (
  SELECT 1 FROM json_each(NEW.metadata_json, '$.organizationRefs') ref
  WHERE NOT EXISTS (
    SELECT 1 FROM organizations
    WHERE content_id = json_extract(ref.value, '$.organizationId')
  )
) OR EXISTS (
  SELECT 1 FROM json_each(NEW.metadata_json, '$.eventIds') ref
  WHERE NOT EXISTS (
    SELECT 1 FROM events WHERE content_id = ref.value
  )
)
BEGIN
  SELECT RAISE(ABORT, 'Case Organization root does not exist');
END;

DROP TRIGGER case_drafts_require_organization_roots_on_metadata_update;
CREATE TRIGGER case_drafts_require_organization_roots_on_metadata_update
BEFORE UPDATE OF metadata_json ON case_drafts
WHEN EXISTS (
  SELECT 1 FROM json_each(NEW.metadata_json, '$.organizationRefs') ref
  WHERE NOT EXISTS (
    SELECT 1 FROM organizations
    WHERE content_id = json_extract(ref.value, '$.organizationId')
  )
) OR EXISTS (
  SELECT 1 FROM json_each(NEW.metadata_json, '$.eventIds') ref
  WHERE NOT EXISTS (
    SELECT 1 FROM events WHERE content_id = ref.value
  )
)
BEGIN
  SELECT RAISE(ABORT, 'Case Organization root does not exist');
END;
