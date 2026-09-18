-- MM Editorial — Editorial Date Slice A: denormalized publication projection.
--
-- editorialDate is CANONICAL Article metadata (src/content/domain/archive.ts),
-- snapshotted into each immutable article_revisions.article_json exactly like
-- title/summary/byline/cover already are. This column is NOT a second source
-- of truth: it is a read-optimized, indexable PROJECTION of whichever
-- revision article_publication_head currently points at, so a future archive
-- of 1,000+ Releases can sort by editorial date without a per-row JSON scan.
--
-- It is written only by the publish write path, always copied verbatim from
-- the selected immutable revision's Article.editorialDate — never from
-- browser input, draft state, `now`, or provenance. Existing rows get NULL
-- and are never backfilled here (a future, explicitly reviewed slice does
-- that, by re-publishing/re-deriving from real revisions, never by a direct
-- UPDATE to this column alone).
--
-- CHECK is a shape guard only (exactly 10 chars, YYYY-MM-DD digit layout) —
-- SQLite cannot cheaply verify real calendar validity (e.g. rejecting
-- 2026-02-30) at the DB layer; that full validation already happens at the
-- application boundary (content/validation/archive.ts's calendarDaySchema,
-- reused unchanged) before a value ever reaches this column. SQLite treats a
-- CHECK constraint as satisfied when the expression evaluates to NULL, so
-- existing/NULL rows are unaffected by adding this constraint.
ALTER TABLE article_publication_head ADD COLUMN editorial_date TEXT
  CHECK (
    editorial_date IS NULL OR (
      length(editorial_date) = 10 AND
      editorial_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
    )
  );

-- Supports future archive ordering (ORDER BY editorial_date DESC) directly
-- from the publication head without a JSON scan. Deliberately a single
-- narrow index, not a composite with `kind`: article_publication_head does
-- not own `kind` (it lives on `articles`, joined in at read time — see
-- public-read.ts), and denormalizing it here would be speculative for this
-- slice, which does not yet change any public ordering query.
CREATE INDEX IF NOT EXISTS idx_article_publication_head_editorial_date
  ON article_publication_head (editorial_date DESC, content_id ASC);
