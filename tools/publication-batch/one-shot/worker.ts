/**
 * MM EDITORIAL — TEMPORARY ONE-SHOT PUBLICATION-BATCH WORKER.
 *
 * Deployed ONLY as `mm-editorial-publish-once` — a SEPARATE, disposable
 * Worker, never the real `mm-editorial` application Worker. Its only job is
 * to publish the migration-created Releases (and, in a later, explicitly
 * separate phase, the single migration-created Case) named in the approved,
 * SHA-256-locked PUBLICATION_MANIFEST.json (see manifest-guard.ts), using
 * the SAME real publication primitives the admin app itself uses
 * (publishSavedDraft -> assessArticleProduction) — no handwritten SQL
 * publication shortcut.
 *
 * MANIFEST LOCK: every request is resolved by contentId strictly against
 * the manifest bundled into this Worker at build time. There is no route
 * that accepts or publishes an arbitrary contentId. The Case
 * (wp-portfolio-case:brasil-road-show) is excluded at every layer.
 *
 * Routes (all POST, all require `Authorization: Bearer <PUBLISH_TOKEN>`):
 *   POST /dry-run   { contentId }  -> read-only guard check, no writes
 *   POST /publish   { contentId }  -> re-checks guards, then publishes
 *   POST /verify    { contentId }  -> read-only postcondition check
 *   POST /summary   {}             -> manifest counts (no content details)
 *   POST /inspect-media-review    { contentId } -> read-only readiness check
 *     (reuses assessArticleProduction, never writes)
 *   POST /confirm-media-review    { contentId } -> confirms rights +
 *     accessibility for the draft's current native media usages via
 *     saveArticleDraftWithMediaReview() — refuses on any drift/asset issue
 *   POST /inspect-media-normalization { contentId } -> read-only: reports
 *     each media target's object_key shape (already-native /
 *     legacy-needs-copy / unrecognized / asset-missing), never touches R2
 *   POST /prepare-media-review { contentId } -> normalizes legacy
 *     wordpress-public-archive/sha256/<sha> object keys to the contractual
 *     native/<sha> key (same bytes, re-verified by SHA-256, legacy object
 *     never deleted), then runs the same confirm-media-review flow —
 *     idempotent, fails closed on any SHA/asset/CAS mismatch
 *
 * The single-use wp-post:12584 accessibility remediation
 * (POST /fix-12584-alt, see fix-12584-alt.ts) completed successfully in
 * production and has been REMOVED from active routing below — its
 * implementation/tests remain on disk for audit only, never reachable by
 * any deployed build of this Worker again.
 *
 * The single-use wp-post:14753 title/canonical-path repair
 * (POST /fix-14753-slug, see fix-14753-slug.ts) and its accessibility
 * follow-up (POST /fix-14753-accessibility, see fix-14753-accessibility.ts)
 * both completed successfully in production and have likewise been REMOVED
 * from active routing below — implementation/tests remain on disk for audit
 * only, never reachable by any deployed build of this Worker again.
 */
import type { D1Database } from "../../../src/server/editorial/db/d1-types.ts";
import type { R2Bucket } from "../../../src/server/editorial/db/r2-types.ts";
import { getArticleDraft } from "../../../src/server/editorial/persistence/article-drafts.ts";
import { getCanonicalPath } from "../../../src/server/editorial/persistence/canonical-urls.ts";
import { getPublishedArticle } from "../../../src/server/editorial/persistence/publication.ts";
import { getArticleRevision } from "../../../src/server/editorial/persistence/article-revisions.ts";
import { publishSavedDraft } from "../../../src/server/editorial/persistence/lifecycle.ts";
import {
  verifyManifestIntegrity,
  findEligibleReleaseCandidate,
  manifestSummary,
  type ManifestCandidate,
} from "./manifest-guard.ts";
import { inspectCandidateReadiness, confirmMediaReview } from "./media-review-confirm.ts";
import {
  inspectMediaNormalization,
  normalizeAndConfirmMediaReview,
  verifyAlreadyPrepared,
} from "./media-normalize.ts";
// fix-12584-alt.ts's handleFix12584Alt, fix-14753-slug.ts's
// handleFix14753Slug and fix-14753-accessibility.ts's
// handleFix14753Accessibility are intentionally NOT imported here — all
// three remediations are complete and permanently retired from active
// routing (see the module doc comment above). Their implementations/tests
// remain on disk for audit only.

const MEDIA_REVIEW_ACTOR = "migration-publication-user-confirmed";

export interface Env {
  EDITORIAL_DB: D1Database;
  /** Temporary Worker's own R2 binding — production media bucket, used ONLY
   * to copy legacy object bytes to their contractual native/ key. */
  EDITORIAL_MEDIA: R2Bucket;
  /** One-time Bearer token — a Worker secret, never a tracked value. */
  PUBLISH_TOKEN?: string;
  /** The one approved manifest SHA-256 this Worker will accept requests against. */
  PUBLISH_MANIFEST_SHA256?: string;
}

const ACTOR = "publication-batch:one-shot";

const NO_STORE_HEADERS = {
  "content-type": "application/json",
  "cache-control": "private, no-store",
} as const;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: NO_STORE_HEADERS });
}

function authorize(request: Request, env: Env): string | null {
  if (!env.PUBLISH_TOKEN || !env.PUBLISH_MANIFEST_SHA256)
    return "Worker is missing a required secret/var (PUBLISH_TOKEN/PUBLISH_MANIFEST_SHA256) — refusing to proceed.";
  const provided = request.headers.get("authorization") ?? "";
  if (provided !== `Bearer ${env.PUBLISH_TOKEN}`) return "Unauthorized.";
  return null;
}

type GuardResult =
  | { ok: true; candidate: ManifestCandidate; liveVersion: number }
  | { ok: false; reason: string };

/** Every guard from the verification report, re-run against LIVE D1 state
 * immediately before dry-run, publish, or verify — never trusting the
 * manifest's frozen snapshot alone.
 *
 * `candidateSource` defaults to undefined (real bundled manifest); tests
 * pass a synthetic candidate list so guard logic can be exercised without
 * depending on live production content identities. */
export async function checkGuards(
  db: D1Database,
  contentId: string,
  candidateSource?: ManifestCandidate[],
): Promise<GuardResult> {
  const candidate = findEligibleReleaseCandidate(contentId, candidateSource);
  if (!candidate)
    return {
      ok: false,
      reason:
        "contentId is not an eligible Release in the authorized manifest for this phase (or is the excluded Case) — refusing before touching D1.",
    };
  if (candidate.contentKind !== "article")
    return { ok: false, reason: "Only Release (article) candidates are eligible this phase." };

  const draft = await getArticleDraft(db, contentId);
  if (!draft) return { ok: false, reason: "No live draft found for this contentId." };
  if (draft.trashedAt !== null) return { ok: false, reason: "Draft is trashed." };
  if (draft.version !== candidate.currentDraftVersion)
    return {
      ok: false,
      reason: `Draft version drift: live=${draft.version} manifest=${candidate.currentDraftVersion}.`,
    };

  const head = await getPublishedArticle(db, contentId);
  if (head)
    return {
      ok: false,
      reason:
        "A publication head already exists for this contentId — already published; refusing to blindly republish.",
    };

  const canonicalPath = await getCanonicalPath(db, contentId);
  if (canonicalPath && canonicalPath !== candidate.canonicalPath)
    return {
      ok: false,
      reason: `Canonical path drift: live=${canonicalPath} manifest=${candidate.canonicalPath}.`,
    };

  return { ok: true, candidate, liveVersion: draft.version };
}

export async function handleDryRun(
  env: Env,
  contentId: string,
  candidateSource?: ManifestCandidate[],
): Promise<Response> {
  const guard = await checkGuards(env.EDITORIAL_DB, contentId, candidateSource);
  if (!guard.ok) return jsonResponse({ ok: false, contentId, reason: guard.reason }, 409);
  return jsonResponse({
    ok: true,
    contentId,
    pass: true,
    canonicalPath: guard.candidate.canonicalPath,
    liveVersion: guard.liveVersion,
  });
}

export async function handlePublish(
  env: Env,
  contentId: string,
  candidateSource?: ManifestCandidate[],
): Promise<Response> {
  const guard = await checkGuards(env.EDITORIAL_DB, contentId, candidateSource);
  if (!guard.ok) return jsonResponse({ ok: false, contentId, reason: guard.reason }, 409);

  const now = new Date().toISOString();
  const outcome = await publishSavedDraft(
    env.EDITORIAL_DB,
    contentId,
    guard.liveVersion,
    ACTOR,
    now,
  );
  if (outcome.ok)
    return jsonResponse({
      ok: true,
      contentId,
      status: outcome.changed ? "published" : "already-matched-published-head",
    });
  return jsonResponse(
    { ok: false, contentId, reason: `${outcome.reason}: ${outcome.message}` },
    409,
  );
}

/** Manifest-locked, read-only: reuses the exact assessArticleProduction
 * pipeline (via inspectCandidateReadiness), never writes. */
export async function handleInspectMediaReview(
  env: Env,
  contentId: string,
  candidateSource?: ManifestCandidate[],
): Promise<Response> {
  const candidate = findEligibleReleaseCandidate(contentId, candidateSource);
  if (!candidate)
    return jsonResponse(
      { ok: false, contentId, reason: "contentId is not an eligible Release in this manifest." },
      409,
    );
  const result = await inspectCandidateReadiness(env.EDITORIAL_DB, contentId);
  return jsonResponse(result, result.ok ? 200 : 409);
}

/** Manifest-locked write: confirms rights + accessibility for every native
 * media usage on the current draft via the real saveArticleDraftWithMediaReview()
 * flow. Refuses (no write) for anything not in this phase's manifest, for the
 * Case, for trashed/missing drafts, or for any usage whose asset is not
 * source/delivery-ready. */
export async function handleConfirmMediaReview(
  env: Env,
  contentId: string,
  candidateSource?: ManifestCandidate[],
): Promise<Response> {
  const candidate = findEligibleReleaseCandidate(contentId, candidateSource);
  if (!candidate)
    return jsonResponse(
      {
        ok: false,
        contentId,
        reason:
          "contentId is not an eligible Release in the authorized manifest for this phase (or is the excluded Case) — refusing before touching D1.",
      },
      409,
    );
  const draft = await getArticleDraft(env.EDITORIAL_DB, contentId);
  if (!draft || draft.trashedAt !== null)
    return jsonResponse({ ok: false, contentId, reason: "No live draft found." }, 409);
  if (draft.version !== candidate.currentDraftVersion)
    return jsonResponse(
      {
        ok: false,
        contentId,
        reason: `Draft version drift: live=${draft.version} manifest=${candidate.currentDraftVersion}.`,
      },
      409,
    );
  const head = await getPublishedArticle(env.EDITORIAL_DB, contentId);
  if (head)
    return jsonResponse(
      { ok: false, contentId, reason: "Already published — refusing to touch a published item." },
      409,
    );
  const result = await confirmMediaReview(env.EDITORIAL_DB, contentId, MEDIA_REVIEW_ACTOR);
  return jsonResponse(result, result.ok ? 200 : 409);
}

/** Manifest-locked, read-only: never touches R2 or writes D1. */
export async function handleInspectMediaNormalization(
  env: Env,
  contentId: string,
  candidateSource?: ManifestCandidate[],
): Promise<Response> {
  const candidate = findEligibleReleaseCandidate(contentId, candidateSource);
  if (!candidate)
    return jsonResponse(
      { ok: false, contentId, reason: "contentId is not an eligible Release in this manifest." },
      409,
    );
  const result = await inspectMediaNormalization(env.EDITORIAL_DB, contentId);
  return jsonResponse(result, result.ok ? 200 : 409);
}

/** Manifest-locked write: normalizes legacy object keys to native/<sha>
 * (same bytes, SHA-256 re-verified, legacy object preserved) then runs the
 * confirm-media-review flow. Refuses for the Case, anything outside this
 * phase's manifest, a trashed/missing draft, or an already-published item. */
export async function handlePrepareMediaReview(
  env: Env,
  contentId: string,
  candidateSource?: ManifestCandidate[],
): Promise<Response> {
  const candidate = findEligibleReleaseCandidate(contentId, candidateSource);
  if (!candidate)
    return jsonResponse(
      {
        ok: false,
        contentId,
        reason:
          "contentId is not an eligible Release in the authorized manifest for this phase (or is the excluded Case) — refusing before touching D1/R2.",
      },
      409,
    );
  const draft = await getArticleDraft(env.EDITORIAL_DB, contentId);
  if (!draft || draft.trashedAt !== null)
    return jsonResponse({ ok: false, contentId, reason: "No live draft found." }, 409);
  if (draft.version !== candidate.currentDraftVersion) {
    // Resuming an interrupted batch legitimately drifts by exactly the +1
    // our own prior successful call produced — verifyAlreadyPrepared proves
    // (or fails to prove) that this is ALL that happened before granting a
    // 200 no-op; any ambiguity keeps the ordinary drift refusal below.
    const proof = await verifyAlreadyPrepared(
      env.EDITORIAL_DB,
      contentId,
      candidate,
      MEDIA_REVIEW_ACTOR,
    );
    if (proof.ok)
      return jsonResponse(
        {
          ok: true,
          contentId,
          state: "READY",
          alreadyPrepared: true,
          legacyNormalized: 0,
          alreadyNative: proof.confirmedTargets.length,
          confirmedTargets: proof.confirmedTargets,
          previousVersion: candidate.currentDraftVersion,
          currentVersion: proof.currentVersion,
          readiness: proof.readiness,
        },
        200,
      );
    return jsonResponse(
      {
        ok: false,
        contentId,
        reason: `Draft version drift: live=${draft.version} manifest=${candidate.currentDraftVersion} (${proof.reason})`,
      },
      409,
    );
  }
  const head = await getPublishedArticle(env.EDITORIAL_DB, contentId);
  if (head)
    return jsonResponse(
      { ok: false, contentId, reason: "Already published — refusing to touch a published item." },
      409,
    );
  const result = await normalizeAndConfirmMediaReview(
    env.EDITORIAL_DB,
    env.EDITORIAL_MEDIA,
    contentId,
    MEDIA_REVIEW_ACTOR,
  );
  return jsonResponse(result, result.ok ? 200 : 409);
}

export async function handleVerify(
  env: Env,
  contentId: string,
  candidateSource?: ManifestCandidate[],
): Promise<Response> {
  const candidate = findEligibleReleaseCandidate(contentId, candidateSource);
  if (!candidate)
    return jsonResponse(
      { ok: false, contentId, reason: "contentId is not an eligible Release in this manifest." },
      409,
    );
  const db = env.EDITORIAL_DB;
  const draft = await getArticleDraft(db, contentId);
  if (!draft || draft.trashedAt !== null)
    return jsonResponse(
      { ok: false, contentId, reason: "Draft missing or trashed post-publish." },
      409,
    );
  const head = await getPublishedArticle(db, contentId);
  if (!head)
    return jsonResponse({ ok: false, contentId, reason: "No publication head found." }, 409);
  const revision = await getArticleRevision(db, head.revisionId);
  if (!revision)
    return jsonResponse(
      { ok: false, contentId, reason: "Publication head points to a missing revision." },
      409,
    );
  const canonicalPath = await getCanonicalPath(db, contentId);
  if (canonicalPath !== candidate.canonicalPath)
    return jsonResponse(
      {
        ok: false,
        contentId,
        reason: `Canonical path mismatch post-publish: live=${canonicalPath} manifest=${candidate.canonicalPath}.`,
      },
      409,
    );
  return jsonResponse({
    ok: true,
    contentId,
    revisionId: head.revisionId,
    canonicalPath,
    editorialDate: head.editorialDate,
    publishedAt: head.publishedAt,
  });
}

function readContentId(raw: unknown): string | null {
  if (!raw || typeof raw !== "object") return null;
  const { contentId } = raw as Record<string, unknown>;
  return typeof contentId === "string" && contentId.length > 0 ? contentId : null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== "POST")
      return jsonResponse({ ok: false, reason: "Only POST is supported." }, 405);

    const authReason = authorize(request, env);
    if (authReason) return jsonResponse({ ok: false, reason: authReason }, 401);

    // O(1) constant comparison — never hashes/serializes the manifest at
    // request time (see manifest-guard.ts's EMBEDDED_MANIFEST_SHA256 doc
    // comment for why, and tests/manifest-integrity-build-guard.test.ts for
    // the out-of-band cryptographic proof this constant is correct).
    const integrityReason = verifyManifestIntegrity(env.PUBLISH_MANIFEST_SHA256);
    if (integrityReason) return jsonResponse({ ok: false, reason: integrityReason }, 500);

    const url = new URL(request.url);
    if (url.pathname === "/summary") return jsonResponse({ ok: true, ...manifestSummary() });

    // /fix-12584-alt, /fix-14753-slug and /fix-14753-accessibility are all
    // permanently retired from active routing (every remediation complete)
    // — each now falls through to the generic 404 below like any other
    // unrecognized path, never dispatched.

    if (
      ![
        "/dry-run",
        "/publish",
        "/verify",
        "/inspect-media-review",
        "/confirm-media-review",
        "/inspect-media-normalization",
        "/prepare-media-review",
      ].includes(url.pathname)
    )
      return jsonResponse({ ok: false, reason: "Not found." }, 404);

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return jsonResponse({ ok: false, reason: "Invalid JSON body." }, 400);
    }
    const contentId = readContentId(raw);
    if (!contentId)
      return jsonResponse({ ok: false, reason: "Body must include string contentId." }, 400);

    switch (url.pathname) {
      case "/dry-run":
        return handleDryRun(env, contentId);
      case "/publish":
        return handlePublish(env, contentId);
      case "/verify":
        return handleVerify(env, contentId);
      case "/inspect-media-review":
        return handleInspectMediaReview(env, contentId);
      case "/confirm-media-review":
        return handleConfirmMediaReview(env, contentId);
      case "/inspect-media-normalization":
        return handleInspectMediaNormalization(env, contentId);
      case "/prepare-media-review":
        return handlePrepareMediaReview(env, contentId);
      default:
        return jsonResponse({ ok: false, reason: "Not found." }, 404);
    }
  },
};
