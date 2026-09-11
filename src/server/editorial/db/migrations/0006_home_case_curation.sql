-- MM Editorial — Home Case curation: explicit, persistent selection of up to
-- three published Cases for the Home "Cases selecionados" section.
--
-- "Published" and "selected for Home" are different concepts (see
-- persistence/home-case-curation.ts's own comment) — this table is never a
-- "featured" boolean on Case revision content, and the public /cases list
-- keeps reading straight from case_publication_head/case_publication_events,
-- unaffected by this table.
--
-- home_case_curation_state is a single row (id = 1) carrying an optimistic-
-- concurrency version plus server-owned audit metadata for the whole
-- selection, since the selection is edited/saved as one ordered set, not as
-- independently-versioned rows. home_case_curation holds one row per
-- selected Case, keyed by its stable content_id (never slug), with an
-- explicit 1..3 position — both tables are replaced atomically together on
-- every save (see saveHomeCaseCuration).
CREATE TABLE IF NOT EXISTS home_case_curation_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
INSERT OR IGNORE INTO home_case_curation_state (id, version, updated_at, updated_by)
VALUES (1, 0, '1970-01-01T00:00:00.000Z', 'system:migration');

CREATE TABLE IF NOT EXISTS home_case_curation (
  content_id TEXT PRIMARY KEY REFERENCES cases (content_id),
  position INTEGER NOT NULL CHECK (position BETWEEN 1 AND 3)
);
CREATE UNIQUE INDEX IF NOT EXISTS home_case_curation_position
  ON home_case_curation (position);
