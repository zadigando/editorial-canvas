-- Additive only. Accelerates the "ambiguous canonical path" integrity
-- subquery shared by every public read: public-read.ts's `selection` CTE
-- (used by listPublicArticles/listPublicArticlesPage/readPublicArticle/
-- listRecentPublicArticles/listAllPublicArticlePaths), plus the identical
-- pattern in persistence/cases.ts and persistence/events.ts:
--
--   EXISTS (
--     SELECT 1 FROM canonical_urls other
--     WHERE other.content_id <> selected.content_id
--       AND rtrim(other.canonical_path, '/') = rtrim(selected.canonical_path, '/')
--   )
--
-- canonical_urls.canonical_path IS already the table's PRIMARY KEY, but
-- wrapping it in rtrim(...) on both sides of the comparison makes SQLite
-- unable to use that primary-key index at all — this correlated subquery
-- was doing a full table scan of canonical_urls for EVERY row of the outer
-- publication-head CTE, on every single public request (list, paginated
-- list, detail, Home's recent-articles read), and public-read.ts's CTE is
-- itself re-executed up to 3 times per single `/api/public-articles?page=N`
-- request (the integrity guard, the COUNT, and the LIMIT/OFFSET page read).
--
-- With ~1269 Release candidates now migrated (and canonical_urls holding a
-- comparable row count), this is O(published heads × canonical_urls rows)
-- table scans per request — the primary suspect for the account's D1
-- row-read quota exhaustion, not a fixed per-request cost that was ever
-- proportional to page size or result count.
--
-- These expression indexes let SQLite/D1 satisfy that predicate with an
-- index seek instead of a full scan, in every one of the three call sites.
-- Never applied here — additive migration file only, per this task's scope.

CREATE INDEX IF NOT EXISTS canonical_urls_by_rtrim_path
  ON canonical_urls (rtrim(canonical_path, '/'));

CREATE INDEX IF NOT EXISTS case_canonical_urls_by_rtrim_path
  ON case_canonical_urls (rtrim(canonical_path, '/'));

CREATE INDEX IF NOT EXISTS event_canonical_urls_by_rtrim_path
  ON event_canonical_urls (rtrim(canonical_path, '/'));
