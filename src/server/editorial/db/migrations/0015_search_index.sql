-- MM Editorial — Scoped public search foundation.
--
-- Derived, REBUILDABLE search data — never part of any entity's canonical
-- content or fingerprint (see content/fingerprint.ts: article_json/case_json/
-- organization_json and their body/document counterparts are untouched by
-- this migration). Populated and deleted by the exact same persistence
-- functions that already write/delete the corresponding *_publication_head
-- row (publishSavedDraft/withdrawSavedDraft, publishCase/withdrawCase,
-- publishOrganization/withdrawOrganization), inside the SAME db.batch(...)
-- transaction — so this index can never drift out of sync with what is
-- actually public. A draft, withdrawn or trashed item never has a row here.
--
-- Two tables per content kind, each answering a different search tier:
--
-- 1. `*_search_index` — a PLAIN table holding only the normalized
--    (NFD-diacritic-stripped, lowercased) title/name, with a COLLATE NOCASE
--    index. SQLite's LIKE-to-index-range-scan optimization requires the
--    query's case-folding behavior to match the index's collation (verified
--    empirically against this project's local D1/miniflare harness: a plain
--    BINARY-collated index left `title LIKE 'x%'` doing a full table SCAN
--    even at ~1500 rows; a COLLATE NOCASE index on the same column made the
--    planner pick an indexed range SEARCH instead) — this is what makes an
--    exact/prefix title-or-name match (ranking tiers 1-2) a real indexed
--    lookup instead of a scan, which matters given Releases alone already
--    holds on the order of ~1281 rows (see migration 0014's own comment).
--
-- 2. `*_search_fts` — a standalone FTS5 virtual table (no `content=` external-
--    content linkage/triggers — kept intentionally simple: every row is
--    written/deleted explicitly by application code, same discipline as
--    every other write in this codebase) holding summary/body/organization-
--    name text, for ranking tier 3 ("summary/body matches"). FTS5 is
--    confirmed available in this project's D1 runtime (local miniflare
--    harness, which emulates the same engine `wrangler dev`/production D1
--    use) and its default `unicode61` tokenizer already folds diacritics
--    (confirmed empirically: an unaccented query matches accented stored
--    text with no extra tokenizer configuration) — so these columns are
--    populated with the ORIGINAL text, no app-side normalization needed,
--    unlike the plain-table title/name columns above.
--
-- Chosen over LIKE '%term%' across the real content tables directly: that
-- shape is an unindexable full scan by construction (leading wildcard), and
-- running it against every search keystroke is exactly the class of
-- scan-heavy query path this migration exists to avoid introducing — see
-- migration 0014's own incident writeup for why that caution is not
-- theoretical here. FTS5 MATCH instead reads only the matching subset.
--
-- No production backfill runs as part of this migration (SQL alone cannot
-- extract plaintext from EditorialDocument body JSON) — see
-- tools/editorial-db/backfill-search-index.ts for the one-time script that
-- populates these tables for content already published before this slice
-- shipped; it must be run explicitly against production, the same way
-- `wrangler d1 migrations apply --remote` already is.

-- ARTICLES (Releases + Blog share one table family, like every other public
-- Article read — discriminated by `kind`) -----------------------------------
CREATE TABLE IF NOT EXISTS article_search_index (
  content_id TEXT PRIMARY KEY REFERENCES articles (content_id),
  kind TEXT NOT NULL CHECK (kind IN ('release', 'editorial')),
  normalized_title TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS article_search_index_by_title
  ON article_search_index (kind, normalized_title COLLATE NOCASE);

CREATE VIRTUAL TABLE IF NOT EXISTS article_search_fts USING fts5(
  content_id UNINDEXED,
  kind UNINDEXED,
  title,
  summary,
  body_text
);

-- CASES ----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS case_search_index (
  content_id TEXT PRIMARY KEY REFERENCES cases (content_id),
  normalized_title TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS case_search_index_by_title
  ON case_search_index (normalized_title COLLATE NOCASE);

CREATE VIRTUAL TABLE IF NOT EXISTS case_search_fts USING fts5(
  content_id UNINDEXED,
  title,
  summary,
  organization_name,
  body_text
);

-- ORGANIZATIONS ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS organization_search_index (
  content_id TEXT PRIMARY KEY REFERENCES organizations (content_id),
  normalized_name TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS organization_search_index_by_name
  ON organization_search_index (normalized_name COLLATE NOCASE);

CREATE VIRTUAL TABLE IF NOT EXISTS organization_search_fts USING fts5(
  content_id UNINDEXED,
  name,
  summary,
  body_text
);
