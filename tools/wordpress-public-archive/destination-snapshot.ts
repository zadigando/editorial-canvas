/** Read-only fingerprint of the destination content that existed BEFORE the
 * WordPress archive import. Scope deliberately excludes rows the importer
 * itself creates (content_id 'wp-post:%', wordpress_archive_* tables) and the
 * migration list (applying 0012 is part of apply, verified separately by
 * preflight). The fingerprint therefore stays stable while the import runs,
 * and changes whenever an editor touches any pre-existing content — which is
 * exactly the "unexpected production drift" the plan must fail closed on. */
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";
import { sha256 } from "./core.ts";

const NOT_IMPORTED = "content_id NOT LIKE 'wp-post:%'";

/** Only SELECTs, one table per statement (no multi-statement SQL). */
export const DESTINATION_SNAPSHOT_QUERIES: Readonly<Record<string, string>> = {
  articles: `SELECT content_id, kind, created_at FROM articles WHERE ${NOT_IMPORTED} ORDER BY content_id`,
  article_drafts: `SELECT content_id, version, kind, updated_at, trashed_at FROM article_drafts WHERE ${NOT_IMPORTED} ORDER BY content_id`,
  article_revisions: `SELECT revision_id, content_id, normalization_status, metadata_fingerprint, body_fingerprint, created_at FROM article_revisions WHERE ${NOT_IMPORTED} ORDER BY revision_id`,
  article_publication_head: `SELECT content_id, revision_id, published_at, editorial_date FROM article_publication_head WHERE ${NOT_IMPORTED} ORDER BY content_id`,
  canonical_urls: `SELECT canonical_path, content_id, is_primary FROM canonical_urls WHERE ${NOT_IMPORTED} ORDER BY canonical_path`,
  cases: "SELECT content_id, created_at FROM cases ORDER BY content_id",
  case_drafts: "SELECT content_id, version, updated_at, trashed_at FROM case_drafts ORDER BY content_id",
  case_revisions: "SELECT revision_id, content_id, content_fingerprint, created_at FROM case_revisions ORDER BY revision_id",
  case_publication_head: "SELECT content_id, revision_id, published_at FROM case_publication_head ORDER BY content_id",
  case_canonical_urls: "SELECT canonical_path, content_id, is_primary FROM case_canonical_urls ORDER BY canonical_path",
  events: "SELECT content_id, created_at FROM events ORDER BY content_id",
  event_drafts: "SELECT content_id, version, updated_at, trashed_at FROM event_drafts ORDER BY content_id",
  event_publication_head: "SELECT content_id, revision_id, published_at FROM event_publication_head ORDER BY content_id",
  event_canonical_urls: "SELECT canonical_path, content_id, is_primary FROM event_canonical_urls ORDER BY canonical_path",
  organizations: "SELECT content_id, created_at FROM organizations ORDER BY content_id",
  organization_drafts: "SELECT content_id, version, updated_at, trashed_at FROM organization_drafts ORDER BY content_id",
  organization_publication_head: "SELECT content_id, revision_id, published_at FROM organization_publication_head ORDER BY content_id",
  organization_canonical_urls: "SELECT canonical_path, content_id, is_primary FROM organization_canonical_urls ORDER BY canonical_path",
  media_assets: "SELECT media_id, object_key, content_hash, byte_size FROM media_assets ORDER BY media_id",
  home_case_curation: "SELECT content_id, position FROM home_case_curation ORDER BY position",
};

export type DestinationSnapshot = {
  schema: "mm-editorial.destination-snapshot.v1";
  sha256: string;
  tables: Record<string, Record<string, unknown>[]>;
};

export type HeadRow = { content_id: string; revision_id: string; published_at: string; editorial_date?: string | null };
export type DraftRow = { content_id: string; version: number; updated_at: string; trashed_at: string | null };
export type RevisionRow = { revision_id: string; content_id: string; metadata_fingerprint: string; body_fingerprint: string };
export type UrlRow = { canonical_path: string; content_id: string; is_primary: number };

/** Typed view of one snapshot table (rows are exactly what the SELECT returned). */
export function snapshotRows<T>(snapshot: Pick<DestinationSnapshot, "tables">, table: string): T[] {
  return (snapshot.tables[table] ?? []) as T[];
}

const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, val: unknown) =>
    val && typeof val === "object" && !Array.isArray(val)
      ? Object.fromEntries(Object.entries(val as Record<string, unknown>)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : val);

export function destinationSnapshotSha256(tables: DestinationSnapshot["tables"]): string {
  return sha256(canonical({ schema: "mm-editorial.destination-snapshot.v1", tables }));
}

export async function readDestinationSnapshot(db: D1Database): Promise<DestinationSnapshot> {
  const tables: DestinationSnapshot["tables"] = {};
  for (const [name, sql] of Object.entries(DESTINATION_SNAPSHOT_QUERIES))
    tables[name] = (await db.prepare(sql).all<Record<string, unknown>>()).results;
  return { schema: "mm-editorial.destination-snapshot.v1", sha256: destinationSnapshotSha256(tables), tables };
}
