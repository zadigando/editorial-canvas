import { publicUrlSchema } from "../../../content/validation/archive.ts";
import type { D1Database } from "../db/d1-types.ts";

const canonicalPathSchema = publicUrlSchema.shape.canonicalPath;

/**
 * Matches specifically a PRIMARY KEY/UNIQUE violation on canonical_path —
 * NOT the broader `SQLITE_CONSTRAINT` family, which also covers foreign-key
 * violations (e.g. an unknown contentId): D1 phrases those as "FOREIGN KEY
 * constraint failed", never "UNIQUE constraint failed", so this stays
 * precise without risking misclassifying an FK error as a path conflict.
 */
function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed/.test(error.message);
}

export type ReserveCanonicalPathResult =
  { ok: true; canonicalPath: string } | { ok: false; reason: "conflict"; ownedBy: string };

/**
 * Reserves `path` for `contentId`. Same content reserving its own path is
 * idempotent (a no-op success, not a duplicate-row error); a different
 * content attempting an already-reserved path is an explicit conflict —
 * never a silent move of the path from one contentId to another. Uses an
 * INSERT-first, resolve-conflict-after approach (not a separate existence
 * check before inserting) so there is no race window between the check and
 * the write: canonical_path is the table's own PRIMARY KEY, so a second
 * reservation attempt fails at the database level and is then classified
 * by re-reading the (single, now-authoritative) owner.
 */
export async function reserveCanonicalPath(
  db: D1Database,
  contentId: string,
  path: string,
  now: string,
): Promise<ReserveCanonicalPathResult> {
  const canonicalPath = canonicalPathSchema.parse(path);
  try {
    await db
      .prepare(
        "INSERT INTO canonical_urls (canonical_path, content_id, is_primary, reserved_at) VALUES (?, ?, 1, ?)",
      )
      .bind(canonicalPath, contentId, now)
      .run();
    return { ok: true, canonicalPath };
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;
    const owner = await db
      .prepare("SELECT content_id FROM canonical_urls WHERE canonical_path = ?")
      .bind(canonicalPath)
      .first<{ content_id: string }>();
    if (owner?.content_id === contentId) return { ok: true, canonicalPath };
    return { ok: false, reason: "conflict", ownedBy: owner?.content_id ?? "unknown" };
  }
}

/** The primary reserved path for a content record, if any. */
export async function getCanonicalPath(db: D1Database, contentId: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT canonical_path FROM canonical_urls WHERE content_id = ? AND is_primary = 1")
    .bind(contentId)
    .first<{ canonical_path: string }>();
  return row?.canonical_path ?? null;
}

/** Resolves a path to the content it currently belongs to, if reserved. */
export async function resolvePath(db: D1Database, path: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT content_id FROM canonical_urls WHERE canonical_path = ?")
    .bind(path)
    .first<{ content_id: string }>();
  return row?.content_id ?? null;
}

/** Admission reservation for a saved draft: a single conditional statement
 * prevents competing first publications from reserving two primary paths for
 * the same identity. Existing generic reservations/aliases remain unchanged.
 *
 * Checks event_canonical_urls in addition to its own table — Events are a
 * fourth canonical reservation domain now, and an Article must never be able
 * to claim a path an Event already reserved (and, per the matching edit in
 * events.ts's reserveEventPath, an Event can never claim a path an Article
 * already reserved either — the collision check is symmetric, not just
 * added on the Event side). */
export async function reserveDraftCanonicalPath(
  db: D1Database,
  contentId: string,
  path: string,
  version: number,
  now: string,
): Promise<{ ok: true; canonicalPath: string } | { ok: false; reason: "conflict" | "stale" }> {
  const canonicalPath = canonicalPathSchema.parse(path);
  const alternate = canonicalPath.endsWith("/") ? canonicalPath.slice(0, -1) : `${canonicalPath}/`;
  const eventCollision = await db
    .prepare("SELECT content_id FROM event_canonical_urls WHERE canonical_path IN (?, ?)")
    .bind(canonicalPath, alternate)
    .first();
  if (eventCollision) return { ok: false, reason: "conflict" };
  try {
    await db
      .prepare(
        `INSERT INTO canonical_urls (canonical_path, content_id, is_primary, reserved_at)
      SELECT ?, ?, 1, ? WHERE EXISTS
        (SELECT 1 FROM article_drafts
         WHERE content_id = ? AND version = ? AND trashed_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM canonical_urls WHERE content_id = ? AND is_primary = 1)
      AND NOT EXISTS (SELECT 1 FROM canonical_urls WHERE canonical_path = ? AND content_id <> ?)`,
      )
      .bind(canonicalPath, contentId, now, contentId, version, contentId, alternate, contentId)
      .run();
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;
    return { ok: false, reason: "conflict" };
  }
  const alternateOwner = await resolvePath(db, alternate);
  if (alternateOwner && alternateOwner !== contentId) return { ok: false, reason: "conflict" };
  const owned = await getCanonicalPath(db, contentId);
  return owned ? { ok: true, canonicalPath: owned } : { ok: false, reason: "stale" };
}

export type ReserveLegacyAliasResult =
  | { ok: true; canonicalPath: string }
  | { ok: false; reason: "conflict"; ownedBy: string }
  | { ok: false; reason: "no-primary" };

/**
 * SEO Slice 4 (legacy URL migration foundation) — registers `path` as a
 * NON-primary alias (`is_primary = 0`) for an Article that already has a
 * primary canonical path. Never mutates or replaces the primary row; an
 * alias and its primary always coexist as two distinct rows. Deliberately
 * accepts any safe site-relative path (`canonicalPathSchema`), NOT the
 * `/releases/<slug>` or `/blog/<slug>` shape a *primary* path structurally
 * implies elsewhere — legacy WordPress paths are typically root-level (see
 * docs/SEO_MIGRATION.md), and this is exactly the mechanism meant to
 * preserve them verbatim once a real migration actually runs. Registering
 * the exact same (path, contentId) pair twice is idempotent, matching
 * reserveCanonicalPath's own idempotency contract. A path already owned by
 * ANY content — this Article's own primary/alias set, another Article, or
 * an Organization/Case/Event — is never silently reassigned.
 */
export async function reserveArticleLegacyAlias(
  db: D1Database,
  contentId: string,
  path: string,
  now: string,
): Promise<ReserveLegacyAliasResult> {
  const canonicalPath = canonicalPathSchema.parse(path);
  const [ownRow, orgRow, caseRow, eventRow] = await Promise.all([
    db
      .prepare("SELECT content_id FROM canonical_urls WHERE canonical_path = ?")
      .bind(canonicalPath)
      .first<{ content_id: string }>(),
    db
      .prepare("SELECT content_id FROM organization_canonical_urls WHERE canonical_path = ?")
      .bind(canonicalPath)
      .first<{ content_id: string }>(),
    db
      .prepare("SELECT content_id FROM case_canonical_urls WHERE canonical_path = ?")
      .bind(canonicalPath)
      .first<{ content_id: string }>(),
    db
      .prepare("SELECT content_id FROM event_canonical_urls WHERE canonical_path = ?")
      .bind(canonicalPath)
      .first<{ content_id: string }>(),
  ]);
  const foreignOwner =
    orgRow?.content_id ??
    caseRow?.content_id ??
    eventRow?.content_id ??
    (ownRow && ownRow.content_id !== contentId ? ownRow.content_id : undefined);
  if (foreignOwner) return { ok: false, reason: "conflict", ownedBy: foreignOwner };
  if (ownRow) return { ok: true, canonicalPath }; // already this content's own primary or alias row
  try {
    await db
      .prepare(
        `INSERT INTO canonical_urls (canonical_path, content_id, is_primary, reserved_at)
         SELECT ?, ?, 0, ? WHERE EXISTS (
           SELECT 1 FROM canonical_urls WHERE content_id = ? AND is_primary = 1
         )`,
      )
      .bind(canonicalPath, contentId, now, contentId)
      .run();
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;
  }
  const owner = await db
    .prepare("SELECT content_id FROM canonical_urls WHERE canonical_path = ?")
    .bind(canonicalPath)
    .first<{ content_id: string }>();
  if (!owner) return { ok: false, reason: "no-primary" };
  if (owner.content_id !== contentId)
    return { ok: false, reason: "conflict", ownedBy: owner.content_id };
  return { ok: true, canonicalPath };
}
