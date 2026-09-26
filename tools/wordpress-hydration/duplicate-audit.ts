/**
 * READ-ONLY duplicate-source audit for the imported WordPress CREATE
 * Releases. This is explicitly a REVIEW tool, never a mutation: it produces
 * a list of candidate duplicate groups for human editorial reconciliation —
 * it never merges, deletes, redirects, archives, or publishes anything, and
 * it is not itself a hydration decision (a Release can be a duplicate
 * candidate and still get hydrated normally; the two are independent).
 *
 * Two deterministic detectors, both exact (never fuzzy title similarity):
 *  - EXACT_HTML: `wordpress_archive_documents.rendered_html` is byte-for-byte
 *    identical between two source posts — the strongest possible signal,
 *    immune to any presentation/formatting difference.
 *  - TITLE_AND_DATE: the WordPress post's own rendered title (exact string,
 *    only whitespace-normalized) and its own calendar date match exactly.
 *    Weaker than EXACT_HTML — two posts can share this without being the
 *    same underlying content — so it is reported as a separate, explicitly
 *    weaker category, never conflated with a proven exact duplicate.
 */
import { sha256 } from "./core.ts";

export type DuplicateAuditDocument = {
  contentId: string;
  wordpressPostId: number;
  title: string;
  date: string; // YYYY-MM-DD
  renderedHtml: string;
};

export type DuplicateGroup = {
  kind: "EXACT_HTML" | "TITLE_AND_DATE";
  members: { contentId: string; wordpressPostId: number; title: string; date: string; renderedHtmlHash: string }[];
};

const normalizeWhitespace = (value: string) => value.trim().replace(/\s+/g, " ");

export function findDuplicateGroups(documents: readonly DuplicateAuditDocument[]): DuplicateGroup[] {
  const byHtmlHash = new Map<string, DuplicateAuditDocument[]>();
  const byTitleDate = new Map<string, DuplicateAuditDocument[]>();
  for (const doc of documents) {
    const htmlHash = sha256(doc.renderedHtml);
    const htmlGroup = byHtmlHash.get(htmlHash) ?? [];
    htmlGroup.push(doc);
    byHtmlHash.set(htmlHash, htmlGroup);

    const key = `${normalizeWhitespace(doc.title)}|${doc.date}`;
    const titleGroup = byTitleDate.get(key) ?? [];
    titleGroup.push(doc);
    byTitleDate.set(key, titleGroup);
  }
  const member = (doc: DuplicateAuditDocument) => ({
    contentId: doc.contentId, wordpressPostId: doc.wordpressPostId, title: doc.title, date: doc.date,
    renderedHtmlHash: sha256(doc.renderedHtml),
  });
  const exactHtmlGroups: DuplicateGroup[] = [...byHtmlHash.values()]
    .filter((g) => g.length > 1)
    .map((g) => ({ kind: "EXACT_HTML" as const, members: g.map(member) }));
  const exactHtmlContentIds = new Set(exactHtmlGroups.flatMap((g) => g.members.map((m) => m.contentId)));
  // A pair already reported as EXACT_HTML is strictly stronger evidence than
  // TITLE_AND_DATE alone — never double-report the same pair in both lists.
  const titleDateGroups: DuplicateGroup[] = [...byTitleDate.values()]
    .filter((g) => g.length > 1 && !g.every((d) => exactHtmlContentIds.has(d.contentId)))
    .map((g) => ({ kind: "TITLE_AND_DATE" as const, members: g.map(member) }));
  return [...exactHtmlGroups, ...titleDateGroups];
}

/** Standalone read-only CLI: queries production (or any injected D1Database)
 * for every CREATE-imported document and prints candidate duplicate groups.
 * Never writes anything. */
if (import.meta.url === `file://${process.argv[1]}`) {
  const path = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const { createProductionReadOnlyD1 } = await import("../release-import/wrangler-d1-readonly.ts");
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const sourceArchivePlanSha256 = process.argv[2];
  if (!sourceArchivePlanSha256) throw new Error("usage: duplicate-audit.ts <source-archive-plan-sha256>");
  const db = await createProductionReadOnlyD1(repoRoot, { timeoutMs: 60_000 });
  const ledger = await db
    .prepare(`SELECT target_id, source_key FROM wordpress_archive_ledger WHERE phase = 'DOCUMENT' AND result = 'staged' AND plan_sha256 = ?`)
    .bind(sourceArchivePlanSha256)
    .all<{ target_id: string; source_key: string }>();
  if (!ledger.success) throw new Error("Unable to read wordpress_archive_ledger");
  const ids = ledger.results.map((r) => r.target_id);
  const quoted = (values: string[]) => values.map((v) => `'${v.replace(/'/g, "''")}'`).join(", ");
  const documents: DuplicateAuditDocument[] = [];
  for (let i = 0; i < ids.length; i += 80) {
    const chunk = ids.slice(i, i + 80);
    const rows = await db
      .prepare(
        `SELECT target_id, wordpress_id, raw_rest_json, rendered_html FROM wordpress_archive_documents
         WHERE target_kind = 'article' AND target_id IN (${quoted(chunk)})`,
      )
      .all<{ target_id: string; wordpress_id: number; raw_rest_json: string; rendered_html: string }>();
    if (!rows.success) throw new Error("Unable to read wordpress_archive_documents");
    for (const row of rows.results) {
      const raw = JSON.parse(row.raw_rest_json) as { title: { rendered: string }; date: string };
      documents.push({
        contentId: row.target_id, wordpressPostId: row.wordpress_id,
        title: raw.title.rendered, date: raw.date.slice(0, 10), renderedHtml: row.rendered_html,
      });
    }
  }
  const groups = findDuplicateGroups(documents);
  process.stdout.write(JSON.stringify({ totalDocuments: documents.length, groups }, null, 2) + "\n");
}
