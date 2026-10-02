import type { D1Database } from "../db/d1-types.ts";
import { escapeLikeWildcards, normalizeSearchText } from "../../../content/search-text.ts";
import type { PublicArticleItem } from "../../../public-editorial/contracts.ts";
import type { PublicCaseItem } from "../../../public-cases/contracts.ts";
import type { PublicOrganizationItem } from "../../../public-organizations/contracts.ts";
import { getPublicArticlesByIds } from "./public-read.ts";
import { getPublicCasesByIds } from "./cases.ts";
import { getPublicOrganizationsByIds } from "./organizations.ts";

/**
 * Scoped public search — ranking and bounded hydration.
 *
 * Ranking tiers (lower is better), per the product requirement ("exact/
 * strong title-or-name matches first; title/name partial matches next;
 * summary/body matches after that"):
 *   1 — normalized title/name EQUALS the normalized query (via the
 *       COLLATE NOCASE index — migration 0015's own comment explains why
 *       that index, not a plain BINARY one, is what makes this an indexed
 *       lookup rather than a scan).
 *   2 — normalized title/name STARTS WITH the normalized query (same
 *       index, an indexed range scan — verified with EXPLAIN QUERY PLAN
 *       against ~1500 synthetic rows), OR the query's tokens appear
 *       somewhere in the title/name as a whole word that isn't a prefix
 *       (e.g. title "Grupo ZF" matched by query "ZF") — this second case
 *       is an FTS5 MATCH restricted to just the title/name column, still a
 *       "title/name match", not a body match.
 *   3 — the query's tokens all appear somewhere in summary/body (Cases
 *       also search the primary organization's name) — an FTS5 MATCH
 *       explicitly restricted to those columns (FTS5's `{col1 col2}:`
 *       column-filter syntax) so a title-only hit is never double-counted
 *       here. An indexed lookup over the matching subset either way, never
 *       a LIKE '%term%' full-table scan.
 * A content_id matching more than one tier keeps only its best (lowest)
 * tier — enforced by GROUP BY + MIN(tier) in SQL, not de-duplicated in JS.
 *
 * Within a tier, final ordering (newest-first for Articles/Cases,
 * alphabetical for Organizations — "preserve a sensible existing
 * ordering") is applied in JS after hydration, since the search-index
 * tables deliberately don't duplicate date/name data that's already
 * authoritative in the real content tables.
 *
 * `SEARCH_CANDIDATE_CAP` bounds how many distinct ranked ids a single
 * search ever hydrates/sorts — deliberately generous for this corpus
 * (realistic Release/Case/Organization search terms match a handful to a
 * few dozen items, not hundreds) while keeping worst-case cost bounded
 * regardless of how common a term is, matching every other bounded-read
 * convention already in this persistence layer (PUBLIC_LIST_LIMIT,
 * ARTICLE_CASE_OPTION_LIMIT, etc.). It also must never exceed Case's own
 * ARTICLE_CASE_OPTION_LIMIT (100), which getPublicCasesByIds's shared
 * activeCaseRows() helper is independently bounded by. A term matching
 * more than this many items reports `total` capped at this number rather
 * than the true (larger) count — an explicit, documented v1
 * simplification, not silent data loss: no item within the cap is ever
 * dropped or misrepresented, only a would-be 101st+ match.
 */
const SEARCH_CANDIDATE_CAP = 100;
export const SEARCH_PREVIEW_LIMIT = 5;

type SearchCandidate = { contentId: string; tier: number };
type SearchPage<T> = {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

/** `undefined` when the normalized query tokenizes to nothing (e.g. only
 * punctuation) — callers must omit the FTS branch entirely in that case,
 * since an empty FTS5 MATCH string is a syntax error, not an empty match. */
function ftsMatchQuery(normalizedQuery: string): string | undefined {
  const tokens = normalizedQuery.split(" ").filter(Boolean);
  if (!tokens.length) return undefined;
  // Every token individually double-quoted (FTS5 string-literal escaping:
  // embedded `"` doubled) and space-joined — FTS5's implicit AND between
  // phrase groups, with each token neutralized against being parsed as an
  // operator/column-filter/wildcard. This is what keeps a raw, untrusted
  // query safe to splice into a MATCH string: never string-interpolated
  // as bare FTS5 query syntax.
  return tokens.map((token) => `"${token.replace(/"/g, '""')}"`).join(" ");
}

/** Shared tiered-candidate query. `table.fts` rows are additionally scoped
 * by `scopeSql`/`scopeBindings` (Articles only — `kind = ?`); Cases and
 * Organizations pass an empty scope. `table.ftsTitleColumn` is the FTS
 * table's title/name column name; `table.ftsOtherColumns` are its
 * remaining searchable columns (summary/body[/organization_name]). */
async function rankedCandidates(
  db: D1Database,
  rawQuery: string,
  table: {
    index: string;
    fts: string;
    titleColumn: string;
    ftsTitleColumn: string;
    ftsOtherColumns: string[];
  },
  scopeSql: string,
  scopeBindings: unknown[],
): Promise<SearchCandidate[]> {
  const normalized = normalizeSearchText(rawQuery);
  if (!normalized) return [];
  const likePattern = `${escapeLikeWildcards(normalized)}%`;
  const fts = ftsMatchQuery(normalized);
  const branches = [
    // COLLATE NOCASE on the comparison (not just the index) is required for
    // the planner to actually use article_search_index_by_title's NOCASE
    // index here — confirmed via EXPLAIN QUERY PLAN: a bare `=` defaults to
    // BINARY collation and falls back to a full SCAN even though the index
    // exists, exactly like the LIKE-prefix case migration 0015 documents.
    `SELECT content_id, 1 AS tier FROM ${table.index} WHERE ${scopeSql}${table.titleColumn} = ? COLLATE NOCASE`,
    `SELECT content_id, 2 AS tier FROM ${table.index} WHERE ${scopeSql}${table.titleColumn} LIKE ? ESCAPE '\\'`,
  ];
  const bindings = [...scopeBindings, normalized, ...scopeBindings, likePattern];
  if (fts !== undefined) {
    // Tier 2b: the query appears as a whole word in the title/name but
    // isn't a prefix of it (e.g. title "Grupo ZF" matched by query "ZF") —
    // still a title/name match, not a body match.
    branches.push(
      `SELECT content_id, 2 AS tier FROM ${table.fts} WHERE ${scopeSql}${table.ftsTitleColumn} MATCH ?`,
    );
    bindings.push(...scopeBindings, fts);
    // Tier 3: summary/body(/organization_name) only — FTS5's column-filter
    // syntax (`{col1 col2}: query`) excludes the title/name column outright,
    // so a title hit is never also counted here as a weaker, duplicate
    // match.
    const columnFilter = `{${table.ftsOtherColumns.join(" ")}}`;
    branches.push(
      `SELECT content_id, 3 AS tier FROM ${table.fts} WHERE ${scopeSql}${table.fts} MATCH ?`,
    );
    bindings.push(...scopeBindings, `${columnFilter} : ${fts}`);
  }
  const sql = `SELECT content_id, MIN(tier) AS tier FROM (${branches.join(" UNION ALL ")})
    GROUP BY content_id ORDER BY tier ASC, content_id ASC LIMIT ?`;
  bindings.push(SEARCH_CANDIDATE_CAP);
  const rows = await db
    .prepare(sql)
    .bind(...bindings)
    .all<{ content_id: string; tier: number }>();
  if (!rows.success) throw new Error("Search candidate query unavailable");
  return rows.results.map((row) => ({ contentId: row.content_id, tier: row.tier }));
}

/** Joins ranked candidates with their hydrated public items (dropping any
 * id that no longer resolves — see each getPublic*ByIds's own doc comment)
 * and applies the final within-tier tie-break. `dateKey` extracts the
 * ISO-ish string to sort newest-first; omit it (Organizations) to sort
 * alphabetically by `nameKey` instead. */
function orderByTierThenTieBreak<T>(
  candidates: SearchCandidate[],
  hydrated: { contentId: string; item: T }[],
  tieBreak: { dateKey: (item: T) => string } | { nameKey: (item: T) => string },
): T[] {
  const tierById = new Map(candidates.map((c) => [c.contentId, c.tier]));
  const items = hydrated
    .filter((h) => tierById.has(h.contentId))
    .map((h) => ({ tier: tierById.get(h.contentId) ?? 99, item: h.item }));
  items.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    if ("dateKey" in tieBreak)
      return tieBreak.dateKey(b.item).localeCompare(tieBreak.dateKey(a.item));
    return tieBreak.nameKey(a.item).localeCompare(tieBreak.nameKey(b.item), "pt-BR", {
      sensitivity: "base",
    });
  });
  return items.map((i) => i.item);
}

function paginate<T>(items: T[], page: number, pageSize: number): SearchPage<T> {
  const total = items.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  const start = (page - 1) * pageSize;
  return { items: items.slice(start, start + pageSize), page, pageSize, total, totalPages };
}

const articleTable = {
  index: "article_search_index",
  fts: "article_search_fts",
  titleColumn: "normalized_title",
  ftsTitleColumn: "title",
  ftsOtherColumns: ["summary", "body_text"],
};

async function rankedArticles(db: D1Database, kind: "release" | "editorial", q: string) {
  const candidates = await rankedCandidates(db, q, articleTable, "kind = ? AND ", [kind]);
  if (!candidates.length) return [];
  const hydrated = await getPublicArticlesByIds(
    db,
    candidates.map((c) => c.contentId),
  );
  return orderByTierThenTieBreak(candidates, hydrated, {
    dateKey: (item: PublicArticleItem) => item.editorialDate ?? item.publishedAt,
  });
}

export async function searchPublicArticlesPreview(
  db: D1Database,
  kind: "release" | "editorial",
  q: string,
  limit = SEARCH_PREVIEW_LIMIT,
): Promise<PublicArticleItem[]> {
  return (await rankedArticles(db, kind, q)).slice(0, limit);
}

export async function searchPublicArticlesPage(
  db: D1Database,
  kind: "release" | "editorial",
  q: string,
  page: number,
  pageSize: number,
): Promise<SearchPage<PublicArticleItem>> {
  return paginate(await rankedArticles(db, kind, q), page, pageSize);
}

const caseTable = {
  index: "case_search_index",
  fts: "case_search_fts",
  titleColumn: "normalized_title",
  ftsTitleColumn: "title",
  ftsOtherColumns: ["summary", "organization_name", "body_text"],
};

async function rankedCases(db: D1Database, q: string) {
  const candidates = await rankedCandidates(db, q, caseTable, "", []);
  if (!candidates.length) return [];
  const hydrated = await getPublicCasesByIds(
    db,
    candidates.map((c) => c.contentId),
  );
  return orderByTierThenTieBreak(candidates, hydrated, {
    dateKey: (item: PublicCaseItem) => item.publishedAt,
  });
}

export async function searchPublicCasesPreview(
  db: D1Database,
  q: string,
  limit = SEARCH_PREVIEW_LIMIT,
): Promise<PublicCaseItem[]> {
  return (await rankedCases(db, q)).slice(0, limit);
}

export async function searchPublicCasesPage(
  db: D1Database,
  q: string,
  page: number,
  pageSize: number,
): Promise<SearchPage<PublicCaseItem>> {
  return paginate(await rankedCases(db, q), page, pageSize);
}

const organizationTable = {
  index: "organization_search_index",
  fts: "organization_search_fts",
  titleColumn: "normalized_name",
  ftsTitleColumn: "name",
  ftsOtherColumns: ["summary", "body_text"],
};

async function rankedOrganizations(db: D1Database, q: string) {
  const candidates = await rankedCandidates(db, q, organizationTable, "", []);
  if (!candidates.length) return [];
  const hydrated = await getPublicOrganizationsByIds(
    db,
    candidates.map((c) => c.contentId),
  );
  // Relevance overrides the normal archive order during an active search
  // (current-clients-first is a browsing convenience, not a relevance
  // signal) — alphabetical tie-break within a tier instead.
  return orderByTierThenTieBreak(candidates, hydrated, {
    nameKey: (item: PublicOrganizationItem) => item.name,
  });
}

export async function searchPublicOrganizationsPreview(
  db: D1Database,
  q: string,
  limit = SEARCH_PREVIEW_LIMIT,
): Promise<PublicOrganizationItem[]> {
  return (await rankedOrganizations(db, q)).slice(0, limit);
}

export async function searchPublicOrganizationsPage(
  db: D1Database,
  q: string,
  page: number,
  pageSize: number,
): Promise<SearchPage<PublicOrganizationItem>> {
  return paginate(await rankedOrganizations(db, q), page, pageSize);
}
