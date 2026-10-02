import type { D1Database } from "../db/d1-types.ts";
import { getArticleRevision } from "./article-revisions.ts";
import { documentBindingSchema } from "../../../content/validation/article-revision.ts";
import { articleSchema } from "../../../content/validation/archive.ts";
import { articleMetadataFingerprint, contentFingerprint } from "../../../content/fingerprint.ts";
import { CorruptPersistedDataError } from "./errors.ts";
import type {
  PublicArticle,
  PublicArticleItem,
  PublicArticlesPage,
} from "../../../public-editorial/contracts.ts";
import { getPublicCasesForArticle } from "./cases.ts";

export const PUBLIC_LIST_LIMIT = 50;
// Select from heads, not URLs, so a missing primary reservation cannot disappear
// through an inner join. Event ID is causal order, independent of wall clocks.
const selection = `WITH selected AS (
 SELECT h.*, a.kind AS registered_kind, r.content_id AS revision_content_id,
 r.article_json, r.binding_json, r.metadata_fingerprint,
 (SELECT MIN(canonical_path) FROM canonical_urls u WHERE u.content_id = h.content_id AND is_primary = 1) AS canonical_path,
 (SELECT COUNT(*) FROM canonical_urls u WHERE u.content_id = h.content_id AND is_primary = 1) AS primary_count,
 (SELECT id FROM publication_events e WHERE e.content_id = h.content_id ORDER BY id DESC LIMIT 1) AS event_id,
 (SELECT operation FROM publication_events e WHERE e.content_id = h.content_id ORDER BY id DESC LIMIT 1) AS operation,
 (SELECT revision_id FROM publication_events e WHERE e.content_id = h.content_id ORDER BY id DESC LIMIT 1) AS event_revision,
 (SELECT occurred_at FROM publication_events e WHERE e.content_id = h.content_id ORDER BY id DESC LIMIT 1) AS event_at,
 (SELECT occurred_at FROM publication_events e WHERE e.content_id = h.content_id AND operation = 'publish' ORDER BY id LIMIT 1) AS first_published
 FROM article_publication_head h LEFT JOIN article_revisions r ON r.revision_id = h.revision_id
 LEFT JOIN articles a ON a.content_id = h.content_id
), checked AS (SELECT *,
 EXISTS(SELECT 1 FROM canonical_urls other WHERE other.content_id <> selected.content_id
 AND rtrim(other.canonical_path, '/') = rtrim(selected.canonical_path, '/')) AS ambiguous,
 -- Effective public editorial chronology: the canonical editorial date when
 -- set, otherwise the calendar day of first CMS publication. Never the
 -- latest republish time (published_at/updatedAt) — a republish must not
 -- make an old Article look editorially new. No fabricated time-of-day.
 COALESCE(editorial_date, substr(first_published, 1, 10)) AS effective_date
 FROM selected)`;
// Cheap relational integrity guard across ALL active heads, even beyond the page.
// It returns at most one row and never transfers a document body.
const invalid = `primary_count <> 1 OR ambiguous OR revision_content_id IS NOT content_id
 OR registered_kind IS NULL OR operation IS NOT 'publish' OR event_revision IS NOT revision_id
 OR event_at IS NOT published_at OR first_published IS NULL
 OR CASE WHEN json_valid(article_json) THEN json_extract(article_json, '$.revision.identity.contentId') END IS NOT content_id
 OR CASE WHEN json_valid(article_json) THEN json_extract(article_json, '$.revision.identity.revisionId') END IS NOT revision_id
 OR CASE WHEN json_valid(article_json) THEN json_extract(article_json, '$.kind') END IS NOT registered_kind
 OR CASE WHEN json_valid(binding_json) THEN json_extract(binding_json, '$.identity.contentId') END IS NOT content_id
 OR CASE WHEN json_valid(binding_json) THEN json_extract(binding_json, '$.identity.revisionId') END IS NOT revision_id
 OR editorial_date IS NOT CASE WHEN json_valid(article_json) THEN json_extract(article_json, '$.editorialDate') END`;
type Selection = {
  content_id: string;
  revision_id: string;
  assembly_id: string;
  published_at: string;
  editorial_date: string | null;
  canonical_path: string;
  first_published: string;
  article_json: string;
  binding_json: string;
  metadata_fingerprint: string;
};
function corrupt(): never {
  throw new CorruptPersistedDataError("public publication selection", null);
}
async function verifyActiveSelections(db: D1Database, id?: string) {
  const query = db.prepare(
    `${selection} SELECT content_id FROM checked WHERE (${invalid}) ${id ? "AND content_id = ?" : ""} LIMIT 1`,
  );
  if (await (id ? query.bind(id) : query).first()) corrupt();
}
async function summary(
  row: Selection,
): Promise<PublicArticleItem & { byline: PublicArticle["byline"] }> {
  try {
    const article = articleSchema.parse(JSON.parse(row.article_json));
    const binding = documentBindingSchema.parse(JSON.parse(row.binding_json));
    if (
      (await articleMetadataFingerprint(article)) !== row.metadata_fingerprint ||
      binding.metadataFingerprint !== row.metadata_fingerprint ||
      `article-assembly-v1:${await contentFingerprint(binding)}` !== row.assembly_id
    )
      corrupt();
    return {
      path: row.canonical_path,
      kind: article.kind,
      title: article.title,
      summary: article.summary ?? "",
      byline: article.byline ?? null,
      cover: article.cover ?? null,
      publishedAt: row.first_published,
      updatedAt: row.published_at,
      // Trusted directly: the `invalid` integrity guard above already
      // fails closed if this denormalized projection ever disagrees with
      // the selected immutable revision's own Article.editorialDate.
      editorialDate: row.editorial_date,
    };
  } catch {
    return corrupt();
  }
}

/** Detail retains full immutable-assembly/document validation. No mutable source. */
export async function readPublicArticle(
  db: D1Database,
  path: string,
): Promise<PublicArticle | null> {
  const base = path.replace(/\/$/, "");
  const owners = await db
    .prepare(
      `SELECT DISTINCT content_id FROM canonical_urls WHERE canonical_path IN (?, ?) LIMIT 2`,
    )
    .bind(base, `${base}/`)
    .all<{ content_id: string }>();
  if (!owners.success) throw new Error("Public read unavailable");
  if (owners.results.length > 1) corrupt();
  const id = owners.results[0]?.content_id;
  if (!id) return null;
  await verifyActiveSelections(db, id);
  const row = await db
    .prepare(`${selection} SELECT * FROM checked WHERE content_id = ?`)
    .bind(id)
    .first<Selection>();
  if (!row) return null;
  // Aliases are not public redirects in this slice.
  if (row.canonical_path.replace(/\/$/, "") !== base) return null;
  const item = await summary(row);
  if (!path.startsWith(item.kind === "release" ? "/releases/" : "/blog/")) return null;
  const revision = await getArticleRevision(db, row.revision_id);
  if (
    !revision ||
    revision.article.revision.identity.contentId !== id ||
    revision.assemblyId !== row.assembly_id
  )
    corrupt();
  return {
    ...item,
    document: revision.body.document,
    relatedCases: await getPublicCasesForArticle(db, revision.article.caseIds),
  };
}

/** Two statements regardless of page size: relational guard + bounded metadata
 * projection. No getArticleRevision, body reconstruction or N+1 follow-up reads. */
export async function listPublicArticles(
  db: D1Database,
  kind: "release" | "editorial",
): Promise<PublicArticleItem[]> {
  await verifyActiveSelections(db);
  const rows = await db
    .prepare(
      `${selection} SELECT * FROM checked WHERE registered_kind = ? ORDER BY effective_date DESC, event_id DESC, content_id ASC LIMIT ?`,
    )
    .bind(kind, PUBLIC_LIST_LIMIT)
    .all<Selection>();
  if (!rows.success) throw new Error("Public list unavailable");
  return Promise.all(
    rows.results.map(async (row) => {
      const { byline: _byline, ...item } = await summary(row);
      if (
        !new RegExp(`^/${kind === "release" ? "releases" : "blog"}/[a-z0-9-]+/?$`).test(item.path)
      )
        corrupt();
      return item;
    }),
  );
}

/** Sitemap-only projection: every currently public canonical path for one
 * Article kind, with NO archive/UI page-size limit (unlike listPublicArticles's
 * PUBLIC_LIST_LIMIT above, which exists for the browsable archive list, not
 * for search-engine completeness). Reuses the exact same `selection`/`checked`
 * relational-integrity guard as every other public Article read, so a URL can
 * appear here only under the identical eligibility rule the public site itself
 * already enforces — never a second, independently-invented publication policy.
 * Selects only the two columns the sitemap needs; no document/body/revision is
 * ever fetched or parsed. */
export async function listAllPublicArticlePaths(
  db: D1Database,
  kind: "release" | "editorial",
): Promise<string[]> {
  await verifyActiveSelections(db);
  const rows = await db
    .prepare(
      `${selection} SELECT canonical_path FROM checked WHERE registered_kind = ? ORDER BY canonical_path ASC`,
    )
    .bind(kind)
    .all<{ canonical_path: string }>();
  if (!rows.success) throw new Error("Public sitemap projection unavailable");
  return rows.results.map((row) => row.canonical_path);
}

/** Bounded archive PAGE: real server-side pagination, not listPublicArticles
 * plus a slice. Exactly three statements regardless of page size — the
 * shared verifyActiveSelections(db) integrity guard, a COUNT for the total
 * (so the caller/route can compute totalPages and normalize out-of-range
 * pages), and a single LIMIT/OFFSET metadata projection for the requested
 * page — sharing the identical `selection`/`checked` relational guard and
 * summary()/corrupt() validation as listPublicArticles above — no
 * body/revision reconstruction, no N+1 read per row. `page` is 1-based and
 * assumed already validated as a positive integer by the caller (the route's
 * validateSearch); this function does not clamp it — an out-of-range page
 * simply yields an empty `items` array (OFFSET past the end), and it is the
 * caller's job to redirect based on the returned totalPages, per the
 * separation between "this page has no rows" and "the archive is empty".
 * `pageSize` is always route/boundary-owned — this function never reads it
 * from browser input. */
export async function listPublicArticlesPage(
  db: D1Database,
  kind: "release" | "editorial",
  page: number,
  pageSize: number,
): Promise<PublicArticlesPage> {
  await verifyActiveSelections(db);
  const countRow = await db
    .prepare(`${selection} SELECT COUNT(*) AS total FROM checked WHERE registered_kind = ?`)
    .bind(kind)
    .first<{ total: number }>();
  const total = countRow?.total ?? 0;
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  const offset = Math.max((page - 1) * pageSize, 0);
  const rows = await db
    .prepare(
      `${selection} SELECT * FROM checked WHERE registered_kind = ? ORDER BY effective_date DESC, event_id DESC, content_id ASC LIMIT ? OFFSET ?`,
    )
    .bind(kind, pageSize, offset)
    .all<Selection>();
  if (!rows.success) throw new Error("Public list unavailable");
  const items = await Promise.all(
    rows.results.map(async (row) => {
      const { byline: _byline, ...item } = await summary(row);
      if (
        !new RegExp(`^/${kind === "release" ? "releases" : "blog"}/[a-z0-9-]+/?$`).test(item.path)
      )
        corrupt();
      return item;
    }),
  );
  return { items, page, pageSize, total, totalPages };
}

/** Bounded `content_id IN (...)` hydration for scoped public search (see
 * search.ts): the search index/FTS query already did the expensive
 * filtering/ranking over the full Article set and returns a small, already-
 * ranked list of ids — this fetches their real, integrity-checked summary
 * projection so rendering never trusts a second, duplicated copy of that
 * data. No separate LIMIT: the result is naturally bounded by `ids`' own
 * (already-capped) size. Returns `{contentId, item}` pairs rather than a
 * bare item list — PublicArticleItem itself carries no id (only its public
 * `path`), and the caller needs the id to re-associate each item with the
 * search ranking it came from. May return fewer entries than `ids` if an
 * id was withdrawn between the search query and this read — never an
 * error, the caller simply won't render that id. */
export async function getPublicArticlesByIds(
  db: D1Database,
  ids: readonly string[],
): Promise<{ contentId: string; item: PublicArticleItem }[]> {
  if (!ids.length) return [];
  await verifyActiveSelections(db);
  const placeholders = ids.map(() => "?").join(", ");
  const rows = await db
    .prepare(`${selection} SELECT * FROM checked WHERE content_id IN (${placeholders})`)
    .bind(...ids)
    .all<Selection>();
  if (!rows.success) throw new Error("Public list unavailable");
  return Promise.all(
    rows.results.map(async (row) => {
      const { byline: _byline, ...item } = await summary(row);
      const root = item.kind === "release" ? "releases" : "blog";
      if (!new RegExp(`^/${root}/[a-z0-9-]+/?$`).test(item.path)) corrupt();
      return { contentId: row.content_id, item };
    }),
  );
}

/** Combined Home projection: causal order spans Release and Blog because both
 * kinds share publication_events. The caller chooses a small server-owned
 * limit; browser input never reaches this persistence operation. */
export async function listRecentPublicArticles(
  db: D1Database,
  requestedLimit: number,
): Promise<PublicArticleItem[]> {
  const limit = Math.min(Math.max(Math.trunc(requestedLimit), 1), PUBLIC_LIST_LIMIT);
  await verifyActiveSelections(db);
  const rows = await db
    .prepare(
      `${selection} SELECT * FROM checked
       WHERE registered_kind IN ('release', 'editorial')
       ORDER BY effective_date DESC, event_id DESC, content_id ASC LIMIT ?`,
    )
    .bind(limit)
    .all<Selection>();
  if (!rows.success) throw new Error("Recent public Article list unavailable");
  return Promise.all(
    rows.results.map(async (row) => {
      const { byline: _byline, ...item } = await summary(row);
      const root = item.kind === "release" ? "releases" : "blog";
      if (!new RegExp(`^/${root}/[a-z0-9-]+/?$`).test(item.path)) corrupt();
      return item;
    }),
  );
}
