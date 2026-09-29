/**
 * SINGLE-USE, HARD-SCOPED remediation for exactly `wp-post:14753`.
 *
 * The migration imported this Release's title AND its cover image's alt
 * text (an exact copy of the title) with a trailing U+FFFC OBJECT
 * REPLACEMENT CHARACTER, which the URL-slug derivation then percent-encoded
 * into the canonical path as `%ef%bf%bc`. `publishSavedDraft`
 * (src/server/editorial/persistence/lifecycle.ts) requires a path matching
 * `^/releases/[a-z0-9-]+/?$` — the percent-encoded path never matches, so
 * publication was blocked with "O endereço deste conteúdo precisa ser
 * revisado...". The fix is three things, the first two in ONE official
 * `saveArticleDraft()` call (the same primitive the admin editor's plain
 * title/summary save path uses — never a second save, so the draft
 * increments exactly once): the draft's `metadata.title` AND
 * `metadata.cover.alt`, both set to the identical approved clean text; then
 * the canonical path's PRIMARY reservation (there is no official "rename"
 * function for an already-reserved primary path — `reserveDraftCanonicalPath`
 * only ever reserves a content's FIRST primary path — so this performs the
 * minimal, guarded, atomic swap directly: DELETE the exact contaminated row,
 * INSERT the clean one, in one D1 batch so it can never land half-done).
 *
 * Every identifying value below is hard-coded. There is no contentId, title,
 * or path accepted from the request. This module is unusable for any other
 * content or any other edit.
 */
import { getArticleDraft, saveArticleDraft } from "../../../src/server/editorial/persistence/article-drafts.ts";
import { getCanonicalPath, resolvePath } from "../../../src/server/editorial/persistence/canonical-urls.ts";
import { getPublishedArticle } from "../../../src/server/editorial/persistence/publication.ts";
import type { Env } from "./worker.ts";
import { inspectCandidateReadiness } from "./media-review-confirm.ts";

const TARGET_CONTENT_ID = "wp-post:14753";
const EXPECTED_VERSION = 3;
const CONTAMINATED_TITLE =
  "ZF Aftermarket lança novo servo embreagem para modelos Volkswagen de 08 a 13 toneladas ￼";
const CLEAN_TITLE = "ZF Aftermarket lança novo servo embreagem para modelos Volkswagen de 08 a 13 toneladas";
const CONTAMINATED_PATH =
  "/releases/zf-aftermarket-lanca-novo-servo-embreagem-para-modelos-volkswagen-de-08-a-13-toneladas-%ef%bf%bc";
const CLEAN_PATH =
  "/releases/zf-aftermarket-lanca-novo-servo-embreagem-para-modelos-volkswagen-de-08-a-13-toneladas";
const ACTOR = "publication-batch:one-shot:fix-14753-slug";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "private, no-store" },
  });
}

function fail(reason: string) {
  return jsonResponse({ ok: false, contentId: TARGET_CONTENT_ID, reason }, 409);
}

/** Zero writes on any path except the single expected happy path. */
export async function handleFix14753Slug(env: Env): Promise<Response> {
  const db = env.EDITORIAL_DB;

  const head = await getPublishedArticle(db, TARGET_CONTENT_ID);
  if (head) return fail("A publication head already exists — refusing to touch published content.");

  const draft = await getArticleDraft(db, TARGET_CONTENT_ID);
  if (!draft || draft.trashedAt !== null)
    return fail("No live, non-trashed draft found for wp-post:14753.");

  const currentPath = await getCanonicalPath(db, TARGET_CONTENT_ID);

  // Idempotence: if a prior successful call already landed, verify the live
  // state matches the post-fix shape exactly and report success with zero
  // writes, rather than either erroring or silently re-running.
  const alreadyFixed =
    draft.version === EXPECTED_VERSION + 1 &&
    draft.metadata.title === CLEAN_TITLE &&
    draft.metadata.cover?.alt === CLEAN_TITLE &&
    currentPath === CLEAN_PATH;
  if (alreadyFixed) {
    const readiness = await inspectCandidateReadiness(db, TARGET_CONTENT_ID);
    return jsonResponse({
      ok: true,
      contentId: TARGET_CONTENT_ID,
      alreadyFixed: true,
      version: draft.version,
      title: CLEAN_TITLE,
      coverAlt: CLEAN_TITLE,
      canonicalPath: CLEAN_PATH,
      readiness,
    });
  }

  if (draft.version !== EXPECTED_VERSION)
    return fail(`Version mismatch: live=${draft.version} expected=${EXPECTED_VERSION}.`);
  if (draft.metadata.title !== CONTAMINATED_TITLE)
    return fail(`Title mismatch: live=${JSON.stringify(draft.metadata.title)}.`);
  if (draft.metadata.cover?.alt !== CONTAMINATED_TITLE)
    return fail(`Cover alt mismatch: live=${JSON.stringify(draft.metadata.cover?.alt)}.`);
  if (currentPath !== CONTAMINATED_PATH)
    return fail(`Canonical path mismatch: live=${JSON.stringify(currentPath)}.`);
  const cleanPathOwner = await resolvePath(db, CLEAN_PATH);
  if (cleanPathOwner !== null)
    return fail(`Clean target path is already occupied by ${cleanPathOwner}.`);

  const now = new Date().toISOString();

  // Exactly one official save — title AND cover alt together, document/all
  // other metadata preserved byte-for-byte from the current live row.
  const saveResult = await saveArticleDraft(db, {
    contentId: TARGET_CONTENT_ID,
    expectedVersion: EXPECTED_VERSION,
    metadata: {
      ...draft.metadata,
      title: CLEAN_TITLE,
      cover: { ...draft.metadata.cover!, alt: CLEAN_TITLE },
    },
    document: draft.document,
    now,
  });
  if (!saveResult.ok)
    return fail(
      saveResult.reason === "not-found"
        ? "Draft disappeared mid-write."
        : `Stale version at write time: currentVersion=${saveResult.currentVersion}.`,
    );

  // Atomic canonical-path swap: DELETE the exact contaminated row, INSERT
  // the clean one, in one D1 batch — either both land or (on any D1-level
  // failure) neither does. Both statements are themselves guarded so a
  // concurrent change between the pre-checks above and this batch still
  // cannot silently misfire.
  const [deleteResult, insertResult] = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        "DELETE FROM canonical_urls WHERE content_id = ? AND canonical_path = ? AND is_primary = 1",
      )
      .bind(TARGET_CONTENT_ID, CONTAMINATED_PATH),
    db.prepare(
      `INSERT INTO canonical_urls (canonical_path, content_id, is_primary, reserved_at)
       SELECT ?, ?, 1, ? WHERE NOT EXISTS (SELECT 1 FROM canonical_urls WHERE canonical_path = ?)`,
    ).bind(CLEAN_PATH, TARGET_CONTENT_ID, now, CLEAN_PATH),
  ]);
  const deleteChanges = Number(deleteResult?.meta?.["changes"] ?? 0);
  const insertChanges = Number(insertResult?.meta?.["changes"] ?? 0);
  if (deleteChanges !== 1 || insertChanges !== 1)
    return fail(
      `Canonical path swap did not land as expected: deleteChanges=${deleteChanges} insertChanges=${insertChanges}. The title save already succeeded (v${EXPECTED_VERSION}→v${EXPECTED_VERSION + 1}) — this needs manual read-only investigation before any retry.`,
    );

  const afterDraft = await getArticleDraft(db, TARGET_CONTENT_ID);
  const afterPath = await getCanonicalPath(db, TARGET_CONTENT_ID);
  const oldPathOwner = await resolvePath(db, CONTAMINATED_PATH);
  const titleOk = afterDraft?.metadata.title === CLEAN_TITLE;
  const coverAltOk = afterDraft?.metadata.cover?.alt === CLEAN_TITLE;
  const pathOk = afterPath === CLEAN_PATH;
  // Every metadata field except title and cover.alt, and the entire
  // document, must be byte-identical to the pre-fix row.
  const onlyTitleAndCoverAltChanged =
    afterDraft !== null &&
    JSON.stringify({ ...afterDraft.metadata, title: undefined, cover: { ...afterDraft.metadata.cover, alt: undefined } }) ===
      JSON.stringify({ ...draft.metadata, title: undefined, cover: { ...draft.metadata.cover, alt: undefined } }) &&
    JSON.stringify(afterDraft.document) === JSON.stringify(draft.document);

  const readiness = await inspectCandidateReadiness(db, TARGET_CONTENT_ID);
  // The specific "endereço precisa ser revisado" blocker lives in
  // publishSavedDraft's OWN path-shape check (lifecycle.ts), not in
  // assessArticleProduction/inspectCandidateReadiness — so it is verified
  // here directly against the exact same regex, not inferred from the
  // (differently-scoped) readiness result above.
  const addressBlockerGone = /^\/releases\/[a-z0-9-]+\/?$/.test(afterPath ?? "");

  return jsonResponse({
    ok: true,
    contentId: TARGET_CONTENT_ID,
    previousVersion: EXPECTED_VERSION,
    newVersion: afterDraft?.version ?? null,
    oldTitle: CONTAMINATED_TITLE,
    newTitle: CLEAN_TITLE,
    oldCoverAlt: CONTAMINATED_TITLE,
    newCoverAlt: CLEAN_TITLE,
    oldCanonicalPath: CONTAMINATED_PATH,
    newCanonicalPath: CLEAN_PATH,
    titleOk,
    coverAltOk,
    pathOk,
    onlyTitleAndCoverAltChanged,
    oldPathNoLongerOwnedByThisContent: oldPathOwner !== TARGET_CONTENT_ID,
    readiness: readiness.ok ? readiness.state : "inspection-failed",
    blockers: readiness.ok ? readiness.blockers : [],
    addressBlockerGone,
  });
}
