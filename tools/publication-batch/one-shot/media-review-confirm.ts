/**
 * READ-ONLY inspection + real-flow media review confirmation for the
 * disposable mm-editorial-publish-once Worker.
 *
 * Reuses the exact same functions the real admin app uses
 * (assessArticleProduction, saveArticleDraftWithMediaReview,
 * assembleNativeMediaReviewEvidence, mediaReviewFingerprints,
 * mediaAssetMatchesUsage) — no handwritten SQL, no bypass of
 * media_review_confirmations, no change to assessArticleProduction itself.
 *
 * Every operation here is manifest-locked by the caller via
 * findEligibleReleaseCandidate (see manifest-guard.ts) — this module never
 * resolves a contentId itself.
 */
import type { D1Database } from "../../../src/server/editorial/db/d1-types.ts";
import { getArticleDraft } from "../../../src/server/editorial/persistence/article-drafts.ts";
import { saveArticleDraftWithMediaReview } from "../../../src/server/editorial/persistence/article-drafts.ts";
import { getCanonicalPath } from "../../../src/server/editorial/persistence/canonical-urls.ts";
import { getMediaAssets } from "../../../src/server/editorial/persistence/media-assets.ts";
import { listMediaReviewConfirmations } from "../../../src/server/editorial/persistence/media-review-confirmations.ts";
import { resolveArticleCaseSnapshot } from "../../../src/server/editorial/persistence/cases.ts";
import { buildRevisionContent } from "../../../src/server/editorial/persistence/article-revisions.ts";
import { proposedArticlePath } from "../../../src/server/editorial/persistence/lifecycle.ts";
import { assessArticleProduction } from "../../../src/application/article-production.ts";
import {
  assembleNativeMediaReviewEvidence,
  mediaReviewFingerprints,
  mediaAssetMatchesUsage,
} from "../../../src/server/editorial/media-review.ts";
import { articleNativeMediaUsages } from "../../../src/content/article-media.ts";

import type { ReadinessState } from "../../../src/content/domain/article-revision.ts";

export type MediaTargetInspection = {
  target: string;
  source: ReadinessState;
  delivery: ReadinessState;
  rights: ReadinessState;
  accessibility: ReadinessState;
};

export type InspectionResult =
  | {
      ok: true;
      contentId: string;
      state: "READY" | "BLOCKED";
      blockers: readonly { code: string; path: string }[];
      media: readonly MediaTargetInspection[];
    }
  | { ok: false; contentId: string; reason: string };

/** Runs the exact same assembly/review/assessment pipeline as
 * publishSavedDraft(), stopping BEFORE the final D1 write batch — never
 * inserts a revision, publication head or event. Read-only. */
export async function inspectCandidateReadiness(
  db: D1Database,
  contentId: string,
): Promise<InspectionResult> {
  const draft = await getArticleDraft(db, contentId);
  if (!draft || draft.trashedAt !== null)
    return { ok: false, contentId, reason: "No live, non-trashed draft found." };

  const now = new Date().toISOString();
  const reserved = await getCanonicalPath(db, contentId);
  const path = reserved ?? proposedArticlePath(draft.kind, draft.metadata.title);
  if (!path) return { ok: false, contentId, reason: "No resolvable canonical path." };

  const caseSnapshot = await resolveArticleCaseSnapshot(db, draft.metadata.caseIds);
  if (!caseSnapshot)
    return { ok: false, contentId, reason: "Related Case snapshot unavailable." };
  const snapshot = { ...caseSnapshot, events: [], terms: [] };
  const revisionId = crypto.randomUUID();
  const content = await buildRevisionContent({ ...draft, revisionId, now }, snapshot);

  const usages = articleNativeMediaUsages({
    cover: content.article.cover,
    document: content.body.document,
  });
  const assets = await getMediaAssets(
    db,
    usages.map((usage) => usage.mediaId),
  );
  const confirmations = await listMediaReviewConfirmations(db, contentId);
  const review = await assembleNativeMediaReviewEvidence(content, assets, confirmations);

  const article = {
    ...content.article,
    revision: {
      ...content.article.revision,
      authorization: { ...content.article.revision.identity, approvedAt: now, publishAt: now },
    },
  };
  const result = await assessArticleProduction(
    {
      article,
      body: content.body,
      binding: content.binding,
      snapshot: { articles: [article], ...snapshot },
    },
    {
      now,
      review,
      publicUrl: {
        state: "resolved",
        assemblyId: content.assemblyId,
        canonicalPath: path,
        disposition: reserved ? "preserve-existing" : "new-path",
      },
      seoEvidence: { assemblyId: content.assemblyId, datePublished: now },
    },
  );

  return {
    ok: true,
    contentId,
    state: result.state,
    blockers: result.state === "BLOCKED" ? result.blockers : [],
    media: review.media,
  };
}

export type ConfirmResult =
  | {
      ok: true;
      contentId: string;
      previousVersion: number;
      newVersion: number;
      confirmedTargets: readonly string[];
      readiness: InspectionResult;
    }
  | {
      /** No native media usages at all — nothing to confirm, by design, not
       * an error. Used by callers (e.g. media-normalize.ts) for Releases
       * that never needed a media review in the first place. */
      ok: true;
      contentId: string;
      changed: false;
      reason: "no-media";
      readiness: InspectionResult;
    }
  | { ok: false; contentId: string; reason: string };

/** Confirms rights + accessibility for every current native media usage on
 * the LIVE draft (never a frozen revision), using the same
 * saveArticleDraftWithMediaReview() the admin editor's "media review" save
 * path uses. Metadata/document are resubmitted unchanged — the only
 * functional change is the new media_review_confirmations rows and the
 * resulting draft version increment. Refuses if any usage's asset is not
 * source/delivery-ready. */
export async function confirmMediaReview(
  db: D1Database,
  contentId: string,
  actor: string,
): Promise<ConfirmResult> {
  const draft = await getArticleDraft(db, contentId);
  if (!draft || draft.trashedAt !== null)
    return { ok: false, contentId, reason: "No live, non-trashed draft found." };

  const usages = articleNativeMediaUsages({
    cover: draft.metadata.cover,
    document: draft.document,
  });
  if (!usages.length)
    return { ok: false, contentId, reason: "No native media usages — nothing to confirm." };

  const assets = await getMediaAssets(
    db,
    usages.map((usage) => usage.mediaId),
  );
  const assetById = new Map(assets.map((asset) => [asset.mediaId, asset]));
  const invalid = usages.filter((usage) => !mediaAssetMatchesUsage(assetById.get(usage.mediaId), usage));
  if (invalid.length)
    return {
      ok: false,
      contentId,
      reason: `source/delivery not ready for target(s): ${invalid.map((u) => u.target).join(", ")}`,
    };

  const now = new Date().toISOString();
  const existing = await listMediaReviewConfirmations(db, contentId);
  const existingByTarget = new Map(existing.map((item) => [item.target, item]));
  const fingerprintsByTarget = new Map(
    await Promise.all(
      usages.map(async (usage) => [usage.target, await mediaReviewFingerprints(usage)] as const),
    ),
  );

  // Idempotency: if every usage already carries a valid, current
  // confirmation (same mediaId/fingerprints, real confirmedBy/At), there is
  // nothing to write — re-running this on an already-fully-confirmed draft
  // (e.g. after a prior manual confirmation, or a retried batch) must NOT
  // bump the draft version again.
  const alreadyFullyConfirmed = usages.every((usage) => {
    const previous = existingByTarget.get(usage.target);
    const fingerprints = fingerprintsByTarget.get(usage.target)!;
    return (
      previous?.mediaId === usage.mediaId &&
      previous.rightsFingerprint === fingerprints.rights &&
      !!previous.rightsConfirmedBy &&
      !!previous.rightsConfirmedAt &&
      previous.accessibilityFingerprint === fingerprints.accessibility &&
      !!previous.accessibilityConfirmedBy &&
      !!previous.accessibilityConfirmedAt
    );
  });
  if (alreadyFullyConfirmed) {
    const readiness = await inspectCandidateReadiness(db, contentId);
    return {
      ok: true,
      contentId,
      previousVersion: draft.version,
      newVersion: draft.version,
      confirmedTargets: [],
      readiness,
    };
  }

  const confirmations = usages.map((usage) => {
    const fingerprints = fingerprintsByTarget.get(usage.target)!;
    return {
      target: usage.target,
      mediaId: usage.mediaId,
      rightsFingerprint: fingerprints.rights,
      rightsConfirmedBy: actor,
      rightsConfirmedAt: now,
      accessibilityFingerprint: fingerprints.accessibility,
      accessibilityConfirmedBy: actor,
      accessibilityConfirmedAt: now,
    };
  });

  const result = await saveArticleDraftWithMediaReview(db, {
    contentId,
    expectedVersion: draft.version,
    metadata: draft.metadata,
    document: draft.document,
    now,
    confirmations,
    requiredPublishedCases: [],
  });
  if (!result.ok)
    return { ok: false, contentId, reason: `save failed: ${result.reason}` };

  const readiness = await inspectCandidateReadiness(db, contentId);
  return {
    ok: true,
    contentId,
    previousVersion: draft.version,
    newVersion: result.draft.version,
    confirmedTargets: usages.map((usage) => usage.target),
    readiness,
  };
}
