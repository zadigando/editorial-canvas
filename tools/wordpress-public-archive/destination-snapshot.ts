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

/**
 * Case tables (`cases`/`case_drafts`/`case_revisions`/`case_publication_head`/
 * `case_canonical_urls`) are deliberately NOT part of this global drift
 * fingerprint. RECONCILE_CASE is provenance-only and its own atomic live
 * guard (apply-driver.ts's `reconcileCaseTargetChange`, and the equivalent
 * D1 batch condition in apply-one.ts) already re-verifies, at apply time,
 * exactly what matters for THAT target Case: still published, not trashed,
 * still owning the approved primary path. CREATE_CASE's own atomic
 * collision guard similarly re-checks path/identity uniqueness at apply
 * time. Including Case content here would mean any ordinary, unrelated
 * editorial edit to an existing Case changes this global fingerprint and
 * refuses the ENTIRE apply run via DESTINATION_DRIFT — exactly the false
 * positive this importer must not produce (see the reviewed business rule:
 * a legitimate Case edit after the plan was approved must never block
 * historical Portfolio provenance reconciliation).
 */
/** Only SELECTs, one table per statement (no multi-statement SQL). */
export const DESTINATION_SNAPSHOT_QUERIES: Readonly<Record<string, string>> = {
  articles: `SELECT content_id, kind, created_at FROM articles WHERE ${NOT_IMPORTED} ORDER BY content_id`,
  article_drafts: `SELECT content_id, version, kind, updated_at, trashed_at FROM article_drafts WHERE ${NOT_IMPORTED} ORDER BY content_id`,
  article_revisions: `SELECT revision_id, content_id, normalization_status, metadata_fingerprint, body_fingerprint, created_at FROM article_revisions WHERE ${NOT_IMPORTED} ORDER BY revision_id`,
  article_publication_head: `SELECT content_id, revision_id, published_at, editorial_date FROM article_publication_head WHERE ${NOT_IMPORTED} ORDER BY content_id`,
  canonical_urls: `SELECT canonical_path, content_id, is_primary FROM canonical_urls WHERE ${NOT_IMPORTED} ORDER BY canonical_path`,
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

/** Only the tables THIS algorithm's `DESTINATION_SNAPSHOT_QUERIES` still
 * fingerprints — i.e. every extra key an older snapshot (one captured before
 * Case tables were removed from scope) may carry is dropped before hashing.
 * A live snapshot from `readDestinationSnapshot` already has exactly this
 * key set; applying the same projection to it is a deliberate no-op that
 * keeps both sides of any comparison built from the identical function. */
export function projectDestinationSnapshotTables(
  tables: DestinationSnapshot["tables"],
): DestinationSnapshot["tables"] {
  const projected: DestinationSnapshot["tables"] = {};
  for (const name of Object.keys(DESTINATION_SNAPSHOT_QUERIES))
    if (name in tables) projected[name] = tables[name]!;
  return projected;
}

/**
 * Backward-compatible baseline check for a plan whose frozen
 * `destination_snapshot_sha256` was computed under the OLD algorithm (one
 * that still fingerprinted Case tables). Cryptographically meaningful, not a
 * bypass: `frozenSnapshotBytes` must independently hash (both self-
 * consistently, and against `expectedPlanBaselineSha256` — the exact value
 * the OPERATOR-APPROVED plan bytes declare) to prove it is truly the frozen
 * state the plan was built from, not an arbitrary substitute. Only once that
 * holds are Case tables projected away from BOTH sides and the remaining
 * (Article/Organization/Event/media) tables compared — so real drift in
 * anything other than Case content still fails closed, while an ordinary
 * Case content edit made after the plan was approved never does. */
export function verifyLegacyDestinationBaseline(input: {
  frozenSnapshotBytes: Uint8Array;
  expectedPlanBaselineSha256: string;
  liveSnapshot: DestinationSnapshot;
}): { ok: boolean; reason: string } {
  let frozen: DestinationSnapshot;
  try {
    frozen = JSON.parse(new TextDecoder().decode(input.frozenSnapshotBytes)) as DestinationSnapshot;
  } catch {
    return { ok: false, reason: "Legacy destination baseline artifact is not valid JSON" };
  }
  if (frozen.schema !== "mm-editorial.destination-snapshot.v1" || !frozen.tables)
    return { ok: false, reason: "Legacy destination baseline artifact has an unrecognized schema" };
  if (destinationSnapshotSha256(frozen.tables) !== frozen.sha256)
    return { ok: false, reason: "Legacy destination baseline artifact fails its own self-check" };
  if (frozen.sha256 !== input.expectedPlanBaselineSha256)
    return { ok: false, reason: "Legacy destination baseline artifact does not match the approved plan's frozen baseline" };
  const frozenProjection = destinationSnapshotSha256(projectDestinationSnapshotTables(frozen.tables));
  const liveProjection = destinationSnapshotSha256(projectDestinationSnapshotTables(input.liveSnapshot.tables));
  return frozenProjection === liveProjection
    ? { ok: true, reason: "Non-Case projection matches the verified frozen baseline" }
    : { ok: false, reason: `Non-Case content drift: frozen projection ${frozenProjection} ≠ live projection ${liveProjection}` };
}
