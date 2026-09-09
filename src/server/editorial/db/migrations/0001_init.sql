-- MM Editorial — D1 persistence foundation (Phase 1: Articles only).
--
-- Scope deliberately limited to Article content (kind: release | editorial).
-- Cases/Events/Organizations/People/Metrics/Backstage/Historical brands/Media
-- mentions are NOT modeled here — see the architecture note in
-- src/server/editorial/README.md for why, and how a future entity would
-- extend this shape rather than duplicate it.
--
-- Design principles this schema enforces:
--   - contentId is the stable identity; revisionId, slug and title are all
--     independent of it and may change freely without changing identity.
--   - article_revisions is append-only. The `article_revisions_immutable`
--     trigger below makes UPDATE fail at the database level, not just by
--     convention — see src/server/editorial/persistence/article-revisions.ts,
--     which never issues an UPDATE against this table.
--   - canonical_urls is its own registry, independent of article identity,
--     so a path can never silently move from one contentId to another (the
--     PRIMARY KEY on canonical_path plus content_id equality checks in the
--     application layer enforce this — see canonical-urls.ts).
--   - article_publication_head is a separate table from article_drafts and
--     article_revisions on purpose: editing/saving a draft, and creating a
--     new revision, must never touch this table. Only an explicit publish/
--     withdraw operation does.

CREATE TABLE IF NOT EXISTS articles (
  content_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('release', 'editorial')),
  created_at TEXT NOT NULL
);

-- One row per contentId: the current editable working state. Not versioned
-- history — once promoted, a snapshot becomes an immutable article_revisions
-- row instead. `version` is the optimistic-concurrency counter: saveArticleDraft
-- only succeeds when the caller's expectedVersion matches the stored value.
CREATE TABLE IF NOT EXISTS article_drafts (
  content_id TEXT PRIMARY KEY REFERENCES articles (content_id),
  version INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('release', 'editorial')),
  metadata_json TEXT NOT NULL,
  document_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Append-only. Every row is a full, self-contained ArticleRevisionContent
-- snapshot (article/body/binding, each already fingerprinted through the
-- existing src/content/fingerprint.ts contracts at write time) — never
-- reconstructed by joining against the current (mutable) draft or articles
-- row. A revision's meaning can never drift out from under it later.
CREATE TABLE IF NOT EXISTS article_revisions (
  revision_id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL REFERENCES articles (content_id),
  article_json TEXT NOT NULL,
  document_json TEXT NOT NULL,
  trace_json TEXT NOT NULL,
  binding_json TEXT NOT NULL,
  normalization_status TEXT NOT NULL CHECK (
    normalization_status IN ('complete', 'review-required', 'blocked')
  ),
  metadata_fingerprint TEXT NOT NULL,
  body_fingerprint TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS article_revisions_by_content
  ON article_revisions (content_id, created_at);

-- DB-level immutability: no application code path is ever supposed to issue
-- an UPDATE against this table (see article-revisions.ts), and this trigger
-- makes that a hard guarantee rather than only a code-review convention.
CREATE TRIGGER IF NOT EXISTS article_revisions_immutable
BEFORE UPDATE ON article_revisions
BEGIN
  SELECT RAISE(ABORT, 'article_revisions rows are immutable; create a new revision instead');
END;

-- The URL registry. canonical_path is the primary key, so it is globally
-- unique by construction; content_id ties a reservation back to stable
-- identity, never to a slug or title. `is_primary` exists so a future slice
-- can add aliases/legacy-redirect rows (is_primary = 0) against the same
-- contentId without a schema change — this slice does not create any.
CREATE TABLE IF NOT EXISTS canonical_urls (
  canonical_path TEXT PRIMARY KEY,
  content_id TEXT NOT NULL REFERENCES articles (content_id),
  is_primary INTEGER NOT NULL DEFAULT 1,
  reserved_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS canonical_urls_by_content ON canonical_urls (content_id);

-- The publication pointer. A row exists ONLY while something is selected for
-- public delivery — withdrawal DELETEs the row rather than nulling a column,
-- so "nothing published" and "no row" are the same state, and the revision/
-- draft/URL rows are untouched by either publishing or withdrawing.
CREATE TABLE IF NOT EXISTS article_publication_head (
  content_id TEXT PRIMARY KEY REFERENCES articles (content_id),
  revision_id TEXT NOT NULL REFERENCES article_revisions (revision_id),
  assembly_id TEXT NOT NULL,
  published_at TEXT NOT NULL
);

-- Smallest useful operation history. `actor` is an opaque trusted string
-- supplied by the caller — no authentication exists yet, so this table never
-- infers or stores an identity of its own (see src/server/editorial/README.md).
CREATE TABLE IF NOT EXISTS publication_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  content_id TEXT NOT NULL,
  revision_id TEXT,
  operation TEXT NOT NULL CHECK (operation IN ('publish', 'withdraw')),
  actor TEXT NOT NULL,
  occurred_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS publication_events_by_content
  ON publication_events (content_id, occurred_at);
