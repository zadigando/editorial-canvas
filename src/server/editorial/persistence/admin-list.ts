import { matchesDraftMetadata } from "./lifecycle.ts";
import type { D1Database } from "../db/d1-types.ts";
import type { ContentItem } from "../../../admin/contracts.ts";
import { articleDraftMetadataSchema } from "../validation/draft.ts";
import { articleSchema } from "../../../content/validation/archive.ts";
import { editorialDocumentSchema } from "../../../content/validation/document.ts";
import { contentFingerprint } from "../../../content/fingerprint.ts";

export const ADMIN_LIST_LIMIT = 100;
/** One bounded projection. Draft body is needed only for its canonical fingerprint;
 * no revision body, revision list, URL lookup or history collection is loaded. */
export async function listAdminArticles(db: D1Database) {
  const rows = await db
    .prepare(
      `SELECT d.content_id, d.kind, d.metadata_json, CASE WHEN h.revision_id IS NOT NULL THEN d.document_json END AS document_json,
    h.revision_id, r.article_json, r.body_fingerprint,
    MAX(d.updated_at, COALESCE((SELECT MAX(occurred_at) FROM publication_events e WHERE e.content_id = d.content_id), d.updated_at)) AS activity,
    EXISTS(SELECT 1 FROM publication_events e WHERE e.content_id = d.content_id AND operation = 'publish') AS was_published,
    COUNT(*) OVER() AS total
    FROM article_drafts d LEFT JOIN article_publication_head h ON h.content_id = d.content_id
    LEFT JOIN article_revisions r ON r.revision_id = h.revision_id
    WHERE d.trashed_at IS NULL
    ORDER BY activity DESC, d.content_id ASC LIMIT ?`,
    )
    .bind(ADMIN_LIST_LIMIT)
    .all<{
      content_id: string;
      kind: "release" | "editorial";
      metadata_json: string;
      document_json: string;
      revision_id: string | null;
      article_json: string | null;
      body_fingerprint: string | null;
      activity: string;
      was_published: number;
      total: number;
    }>();
  if (!rows.success) throw new Error("Editorial list unavailable");
  const items: ContentItem[] = await Promise.all(
    rows.results.map(async (row) => {
      const metadata = articleDraftMetadataSchema.parse(JSON.parse(row.metadata_json));
      let situation: ContentItem["situation"] = row.was_published ? "withdrawn" : "draft";
      if (row.revision_id) {
        const article = articleSchema.parse(JSON.parse(row.article_json ?? "null"));
        if (
          article.revision.identity.contentId !== row.content_id ||
          article.revision.identity.revisionId !== row.revision_id ||
          !row.body_fingerprint
        )
          throw new Error("Invalid editorial list selection");
        const same =
          matchesDraftMetadata(row.kind, metadata, article) &&
          (await contentFingerprint(
            editorialDocumentSchema.parse(JSON.parse(row.document_json)),
          )) === row.body_fingerprint;
        situation = same ? "published" : "changes";
      }
      return {
        id: row.content_id,
        kind: row.kind,
        title: metadata.title,
        summary: metadata.summary ?? "",
        situation,
        lastActivity: row.activity,
      };
    }),
  );
  return { items, total: rows.results[0]?.total ?? 0, limit: ADMIN_LIST_LIMIT };
}
