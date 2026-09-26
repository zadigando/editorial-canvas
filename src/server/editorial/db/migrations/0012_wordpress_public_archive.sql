-- Staging-only public WordPress archive. No rows are created by this migration.
-- The normal Admin routes never write these tables. Production apply requires
-- a separately provisioned, exact plan gate and a trusted local importer.
--
-- Additive only: every statement below creates a NEW table, index or trigger.
-- No existing table, column, constraint, index, trigger or row is altered.
-- The single trigger placed on an existing table (canonical_urls) fires only
-- for importer-owned identities (content_id 'wp-post:%'), which no native
-- Admin path ever creates, and it only ever rejects — it never writes.
-- media_assets is not touched: archive binaries live in their own table and
-- under their own R2 prefix (wordpress-public-archive/sha256/…).

CREATE TABLE IF NOT EXISTS wordpress_archive_gate (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  target_identity TEXT NOT NULL,
  source_snapshot_sha256 TEXT NOT NULL CHECK (length(source_snapshot_sha256) = 64),
  approved_plan_sha256 TEXT NOT NULL CHECK (length(approved_plan_sha256) = 64),
  state TEXT NOT NULL CHECK (state IN ('enabled', 'disabled')),
  installed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wordpress_archive_documents (
  source_key TEXT PRIMARY KEY,
  source_type TEXT NOT NULL CHECK (source_type IN ('post', 'page', 'portfolio_page')),
  wordpress_id INTEGER,
  source_url TEXT NOT NULL UNIQUE,
  original_slug TEXT NOT NULL,
  original_published_at TEXT,
  original_modified_at TEXT,
  extracted_at TEXT NOT NULL,
  source_fingerprint_sha256 TEXT NOT NULL CHECK (length(source_fingerprint_sha256) = 64),
  snapshot_fingerprint_sha256 TEXT NOT NULL CHECK (length(snapshot_fingerprint_sha256) = 64),
  raw_rest_json TEXT NOT NULL,
  rendered_html TEXT NOT NULL,
  media_relationships_json TEXT NOT NULL DEFAULT '{}',
  target_kind TEXT NOT NULL CHECK (target_kind IN ('article', 'case', 'event', 'historical-page', 'pending')),
  target_id TEXT,
  imported_at TEXT NOT NULL,
  -- Posts only ever become (or link to) Articles; Pages only historical Pages.
  CHECK (
    (source_type = 'post' AND target_kind = 'article' AND target_id IS NOT NULL)
    OR (source_type = 'page' AND target_kind = 'historical-page')
    OR source_type = 'portfolio_page'
  )
);
CREATE INDEX IF NOT EXISTS wordpress_archive_documents_by_target
  ON wordpress_archive_documents (target_kind, target_id);
CREATE TRIGGER IF NOT EXISTS wordpress_archive_documents_immutable
BEFORE UPDATE ON wordpress_archive_documents BEGIN
  SELECT RAISE(ABORT, 'WordPress source document rows are immutable');
END;
CREATE TRIGGER IF NOT EXISTS wordpress_archive_documents_no_delete
BEFORE DELETE ON wordpress_archive_documents BEGIN
  SELECT RAISE(ABORT, 'WordPress source document rows cannot be deleted');
END;

CREATE TABLE IF NOT EXISTS wordpress_historical_pages (
  source_key TEXT PRIMARY KEY REFERENCES wordpress_archive_documents (source_key),
  legacy_url TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  proposed_archive_path TEXT NOT NULL UNIQUE,
  publication_state TEXT NOT NULL DEFAULT 'staged' CHECK (publication_state IN ('staged', 'approved', 'published')),
  created_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS wordpress_archive_release_url_collision
BEFORE INSERT ON canonical_urls
WHEN NEW.content_id LIKE 'wp-post:%' AND (
  EXISTS (SELECT 1 FROM organization_canonical_urls WHERE canonical_path = NEW.canonical_path)
  OR EXISTS (SELECT 1 FROM case_canonical_urls WHERE canonical_path = NEW.canonical_path)
  OR EXISTS (SELECT 1 FROM event_canonical_urls WHERE canonical_path = NEW.canonical_path)
  OR EXISTS (SELECT 1 FROM wordpress_historical_pages WHERE proposed_archive_path = NEW.canonical_path)
) BEGIN
  SELECT RAISE(ABORT, 'WordPress path conflicts with an existing canonical URL');
END;
CREATE TRIGGER IF NOT EXISTS wordpress_archive_historical_url_collision
BEFORE INSERT ON wordpress_historical_pages
WHEN EXISTS (SELECT 1 FROM canonical_urls WHERE canonical_path = NEW.proposed_archive_path)
  OR EXISTS (SELECT 1 FROM organization_canonical_urls WHERE canonical_path = NEW.proposed_archive_path)
  OR EXISTS (SELECT 1 FROM case_canonical_urls WHERE canonical_path = NEW.proposed_archive_path)
  OR EXISTS (SELECT 1 FROM event_canonical_urls WHERE canonical_path = NEW.proposed_archive_path)
BEGIN
  SELECT RAISE(ABORT, 'WordPress historical Page path conflicts with CMS URL');
END;

-- One logical row for every attachment and full-size variant. Object keys may
-- be shared when SHA-256 matches; logical WordPress identities stay distinct.
-- JavaScript (and anything else untrusted) is stored quarantined: served only
-- as application/octet-stream, never renderable.
CREATE TABLE IF NOT EXISTS wordpress_archive_assets (
  asset_key TEXT PRIMARY KEY,
  wordpress_media_id INTEGER,
  variant_role TEXT NOT NULL CHECK (variant_role IN ('source', 'full-size', 'direct')),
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

CREATE TABLE IF NOT EXISTS wordpress_archive_terms (
  taxonomy TEXT NOT NULL CHECK (taxonomy IN ('category', 'post_tag')),
  wordpress_term_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source_count INTEGER NOT NULL CHECK (source_count >= 0),
  source_fingerprint_sha256 TEXT NOT NULL CHECK (length(source_fingerprint_sha256) = 64),
  metadata_json TEXT NOT NULL,
  PRIMARY KEY (taxonomy, wordpress_term_id)
);
CREATE TRIGGER IF NOT EXISTS wordpress_archive_terms_immutable
BEFORE UPDATE ON wordpress_archive_terms BEGIN
  SELECT RAISE(ABORT, 'WordPress taxonomy rows are immutable');
END;
CREATE TRIGGER IF NOT EXISTS wordpress_archive_terms_no_delete
BEFORE DELETE ON wordpress_archive_terms BEGIN
  SELECT RAISE(ABORT, 'WordPress taxonomy rows cannot be deleted');
END;
CREATE TABLE IF NOT EXISTS wordpress_archive_document_terms (
  source_key TEXT NOT NULL REFERENCES wordpress_archive_documents (source_key),
  taxonomy TEXT NOT NULL,
  wordpress_term_id INTEGER NOT NULL,
  PRIMARY KEY (source_key, taxonomy, wordpress_term_id),
  FOREIGN KEY (taxonomy, wordpress_term_id)
    REFERENCES wordpress_archive_terms (taxonomy, wordpress_term_id)
);
CREATE TRIGGER IF NOT EXISTS wordpress_archive_document_terms_immutable
BEFORE UPDATE ON wordpress_archive_document_terms BEGIN
  SELECT RAISE(ABORT, 'WordPress document/term links are immutable');
END;
CREATE TRIGGER IF NOT EXISTS wordpress_archive_document_terms_no_delete
BEFORE DELETE ON wordpress_archive_document_terms BEGIN
  SELECT RAISE(ABORT, 'WordPress document/term links cannot be deleted');
END;

-- Multiple historical Portfolio URLs may refer to the same approved Case.
CREATE TABLE IF NOT EXISTS wordpress_archive_url_sources (
  legacy_url TEXT PRIMARY KEY,
  source_key TEXT NOT NULL REFERENCES wordpress_archive_documents (source_key),
  target_kind TEXT NOT NULL CHECK (target_kind IN ('article', 'case', 'event', 'historical-page', 'pending')),
  target_id TEXT,
  imported_at TEXT NOT NULL
);

-- Append-only: one row per completed plan operation, pinned to its plan,
-- phase position and verified target. (plan, phase, position) is unique, so
-- two rows can never claim the same slot of the same plan.
CREATE TABLE IF NOT EXISTS wordpress_archive_ledger (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  operation_id TEXT NOT NULL UNIQUE CHECK (length(operation_id) = 64),
  source_key TEXT NOT NULL,
  plan_sha256 TEXT NOT NULL CHECK (length(plan_sha256) = 64),
  source_fingerprint_sha256 TEXT NOT NULL CHECK (length(source_fingerprint_sha256) = 64),
  target_identity TEXT NOT NULL,
  phase TEXT NOT NULL,
  plan_position INTEGER NOT NULL CHECK (plan_position >= 0),
  result TEXT NOT NULL CHECK (result IN ('staged', 'reconciled')),
  target_id TEXT,
  revision_id TEXT,
  result_fingerprint_sha256 TEXT NOT NULL CHECK (length(result_fingerprint_sha256) = 64),
  occurred_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS wordpress_archive_ledger_position
  ON wordpress_archive_ledger (plan_sha256, phase, plan_position);
CREATE TRIGGER IF NOT EXISTS wordpress_archive_ledger_immutable
BEFORE UPDATE ON wordpress_archive_ledger BEGIN
  SELECT RAISE(ABORT, 'WordPress import ledger is append-only');
END;
CREATE TRIGGER IF NOT EXISTS wordpress_archive_ledger_no_delete
BEFORE DELETE ON wordpress_archive_ledger BEGIN
  SELECT RAISE(ABORT, 'WordPress import ledger is append-only');
END;

CREATE TABLE IF NOT EXISTS wordpress_archive_checkpoint (
  plan_sha256 TEXT NOT NULL CHECK (length(plan_sha256) = 64),
  phase TEXT NOT NULL,
  next_index INTEGER NOT NULL CHECK (next_index >= 0),
  version INTEGER NOT NULL CHECK (version > 0),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (plan_sha256, phase)
);
