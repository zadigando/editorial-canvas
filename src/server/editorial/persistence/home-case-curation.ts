import { HOME_CASES_LIMIT } from "../../../public-home/contracts.ts";
import type { D1Database } from "../db/d1-types.ts";
import { activePublicCaseIds } from "./cases.ts";

/** Home Case curation — explicit, persistent selection of up to
 * HOME_CASES_LIMIT published Cases for the Home "Cases selecionados"
 * section, distinct from Case *publication* itself. "Published" and
 * "selected for Home" are separate concepts: a Case can be public without
 * being curated, and (while withdrawn) a Case can stay curated — see
 * saveHomeCaseCuration's "preserved selection" semantics below. This
 * module owns only the curation relation/state; resolving curated ids to
 * their current public projection is getHomeCuratedCases in cases.ts. */

export type HomeCaseCuration = {
  version: number;
  items: string[];
  updatedAt: string;
  updatedBy: string;
};

const DEFAULT_STATE = {
  version: 0,
  updatedAt: "1970-01-01T00:00:00.000Z",
  updatedBy: "system:migration",
} as const;

export async function getHomeCaseCuration(db: D1Database): Promise<HomeCaseCuration> {
  const [state, rows] = await Promise.all([
    db
      .prepare("SELECT version, updated_at, updated_by FROM home_case_curation_state WHERE id = 1")
      .first<{ version: number; updated_at: string; updated_by: string }>(),
    db.prepare("SELECT content_id FROM home_case_curation ORDER BY position ASC").all<{
      content_id: string;
    }>(),
  ]);
  if (!rows.success) throw new Error("Unable to list Home Case curation");
  return {
    version: state?.version ?? DEFAULT_STATE.version,
    items: rows.results.map((row) => row.content_id),
    updatedAt: state?.updated_at ?? DEFAULT_STATE.updatedAt,
    updatedBy: state?.updated_by ?? DEFAULT_STATE.updatedBy,
  };
}

export type HomeCaseCurationSaveOutcome =
  | { ok: true; curation: HomeCaseCuration }
  | { ok: false; reason: "invalid"; message: string }
  | { ok: false; reason: "ineligible"; message: string; invalidIds: string[] }
  | { ok: false; reason: "stale-version"; message: string; currentVersion: number };

const opaqueId = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

/** Atomic replace of the whole curated set. `actor`/`now` are always the
 * server-trusted values from the authenticated editorial context — never
 * accepted from the browser (see admin/case-operations.ts's saveHomeCuration,
 * which is the only caller and never forwards client-supplied actor/time). */
export async function saveHomeCaseCuration(
  db: D1Database,
  input: {
    items: readonly string[];
    expectedVersion: number;
    actor: string;
    now: string;
  },
): Promise<HomeCaseCurationSaveOutcome> {
  if (
    input.items.length > HOME_CASES_LIMIT ||
    new Set(input.items).size !== input.items.length ||
    input.items.some((id) => !opaqueId.test(id))
  )
    return {
      ok: false,
      reason: "invalid",
      message: `Selecione no máximo ${HOME_CASES_LIMIT} cases, sem repetição.`,
    };

  const current = await getHomeCaseCuration(db);
  if (current.version !== input.expectedVersion)
    return {
      ok: false,
      reason: "stale-version",
      message: "Esta seleção foi alterada em outro lugar. Recarregue antes de continuar.",
      currentVersion: current.version,
    };

  // Only NEWLY added ids need a live public-head check — an id already in
  // the current curation (e.g. a since-withdrawn Case being deliberately
  // kept so republishing restores it) may be re-saved unchanged even while
  // currently unavailable. This is the app-level pre-check, for a clear
  // error message; the INSERT below re-guards the same fact in-batch,
  // narrowing (never eliminating, per D1's model) the TOCTOU window
  // between this read and the commit.
  const currentIds = new Set(current.items);
  const newlyAdded = input.items.filter((id) => !currentIds.has(id));
  if (newlyAdded.length) {
    const eligible = await activePublicCaseIds(db, newlyAdded);
    const invalidIds = newlyAdded.filter((id) => !eligible.has(id));
    if (invalidIds.length)
      return {
        ok: false,
        reason: "ineligible",
        message: "Um dos cases selecionados não existe ou não está publicado.",
        invalidIds,
      };
  }

  const nextVersion = input.expectedVersion + 1;
  const versionGuard =
    "EXISTS (SELECT 1 FROM home_case_curation_state WHERE id = 1 AND version = ?)";
  const result = await db.batch([
    db
      .prepare(
        `UPDATE home_case_curation_state SET version = version + 1, updated_at = ?, updated_by = ?
         WHERE id = 1 AND version = ?`,
      )
      .bind(input.now, input.actor, input.expectedVersion),
    db.prepare(`DELETE FROM home_case_curation WHERE ${versionGuard}`).bind(nextVersion),
    ...input.items.map((contentId, index) => {
      const position = index + 1;
      // Newly added ids are additionally guarded on a live publication
      // head existing right now — kept ids are not, by design (see above).
      const guard = currentIds.has(contentId)
        ? versionGuard
        : `${versionGuard} AND EXISTS (SELECT 1 FROM case_publication_head WHERE content_id = ?)`;
      const statement = db.prepare(
        `INSERT INTO home_case_curation (content_id, position) SELECT ?, ? WHERE ${guard}`,
      );
      return currentIds.has(contentId)
        ? statement.bind(contentId, position, nextVersion)
        : statement.bind(contentId, position, nextVersion, contentId);
    }),
  ]);
  if (Number(result[0]?.meta["changes"] ?? 0) !== 1) {
    const now = await getHomeCaseCuration(db);
    return {
      ok: false,
      reason: "stale-version",
      message: "Esta seleção foi alterada em outro lugar. Recarregue antes de continuar.",
      currentVersion: now.version,
    };
  }
  const saved = await getHomeCaseCuration(db);
  // Each INSERT above is individually guarded, not atomic as a set — a
  // last-instant concurrent withdrawal of a newly-added id (the one race
  // the pre-check above can't fully close) would silently drop just that
  // one row rather than fail the whole batch. Re-verify the actual result
  // matches what was requested rather than trust the row count alone;
  // treat any mismatch as a conflict so the caller retries with fresh
  // state instead of silently keeping a short selection.
  if (
    saved.items.length !== input.items.length ||
    saved.items.some((id, index) => id !== input.items[index])
  )
    return {
      ok: false,
      reason: "stale-version",
      message: "Esta seleção foi alterada em outro lugar. Recarregue antes de continuar.",
      currentVersion: saved.version,
    };
  return { ok: true, curation: saved };
}
