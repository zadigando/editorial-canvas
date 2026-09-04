import type { Article } from "../../src/content/domain/archive.ts";
import type {
  ArticleReviewEvidence,
  DocumentRevisionArtifact,
  DocumentRevisionBinding,
} from "../../src/content/domain/article-revision.ts";
import {
  articleMetadataFingerprint,
  contentFingerprint,
  canonicalContentJson,
} from "../../src/content/fingerprint.ts";
import { evaluateArticleDelivery } from "../../src/content/article-delivery.ts";
import { articleMediaReviewTargets } from "../../src/content/article-readiness.ts";
import type { BodyNormalizationResult } from "./normalize-body.ts";
import { analyzePost } from "./analyze.ts";
import { BODY_NORMALIZATION_VERSION } from "./normalize-body.ts";
import { fingerprint } from "./staging.ts";
import type { LegacyMedia, LegacyTerm, SampleEntry, StagedPost } from "./contracts.ts";

/** Initial UNAPPROVED binding proposal only. Runtime domain never imports this adapter. */
export async function assembleProbeArticle(
  stage: StagedPost,
  sample: SampleEntry,
  candidate: Article | null,
  body: BodyNormalizationResult,
  media: LegacyMedia[],
  terms: LegacyTerm[],
  now: string,
) {
  const base = { postId: stage.raw.id };
  if (!candidate)
    return {
      ...base,
      status: "unresolved-article" as const,
      reason: "Article classification/metadata unresolved; body remains independently available",
    };
  const recomputed = analyzePost(stage, sample, media, terms).candidate;
  if (
    candidate.revision.authorization ||
    canonicalContentJson(recomputed) !== canonicalContentJson(candidate)
  )
    return {
      ...base,
      status: "adapter-invalid" as const,
      reason: "Candidate must be the exact unapproved metadata derived from this staging record",
    };
  if (
    !body.document ||
    body.trace.sourceKey !== stage.sourceKey ||
    body.trace.sourceRevision !== stage.responseHash ||
    body.trace.normalizationVersion !== BODY_NORMALIZATION_VERSION ||
    body.trace.inputFingerprint !==
      fingerprint({ html: stage.raw.content.rendered, media, version: BODY_NORMALIZATION_VERSION })
  )
    return {
      ...base,
      status: "adapter-invalid" as const,
      reason: "Missing body or source/input trace mismatch; no relabeling performed",
    };
  const artifact: DocumentRevisionArtifact = {
    identity: { ...candidate.revision.identity },
    document: body.document,
    trace: {
      sourceKey: body.trace.sourceKey,
      sourceRevision: body.trace.sourceRevision,
      normalizationVersion: body.trace.normalizationVersion,
      inputFingerprint: body.trace.inputFingerprint,
    },
    normalizationStatus: body.status,
  };
  const binding: DocumentRevisionBinding = {
    version: 1,
    identity: { ...candidate.revision.identity },
    metadataFingerprint: await articleMetadataFingerprint(candidate),
    bodyFingerprint: await contentFingerprint(body.document),
    traceFingerprint: await contentFingerprint(artifact.trace),
    normalizationStatus: artifact.normalizationStatus,
  };
  const input = {
    article: candidate,
    body: artifact,
    binding,
    snapshot: { articles: [candidate], organizations: [], cases: [], events: [], terms: [] },
  };
  const preliminary = await evaluateArticleDelivery(input, {
    publication: { channel: "public", exposure: "standard", now },
  });
  if (!preliminary.assembly.valid)
    return {
      ...base,
      status: "assembly-invalid" as const,
      diagnostics: preliminary.assembly.diagnostics,
    };
  const value = preliminary.assembly.value;
  const review: ArticleReviewEvidence = {
    assemblyId: value.assemblyId,
    media: articleMediaReviewTargets(value).map((target) => ({
      target,
      source: "review-required",
      accessibility: "review-required",
      rights: "review-required",
      delivery: "review-required",
    })),
    checks: [
      {
        category: "editorial",
        state: "review-required",
        code: "LEGACY_MAPPING_REVIEW_REQUIRED",
        path: "staging.taxonomy",
        message: "Legacy categories/organizations remain unmapped; no approval inferred",
      },
      ...(stage.raw.featured_media
        ? [
            {
              category: "media" as const,
              state: "review-required" as const,
              code: "FEATURED_MEDIA_REVIEW_REQUIRED",
              path: "staging.featured_media",
              message:
                "Featured media association/rights/delivery remain outside the body assembly",
            },
          ]
        : []),
    ],
  };
  const result = await evaluateArticleDelivery(input, {
    review,
    publication: { channel: "public", exposure: "standard", now },
  });
  return {
    ...base,
    status: "assembled" as const,
    valid: result.assembly.valid,
    assemblyId: value.assemblyId,
    bindingProposal: binding,
    readiness: result.readiness,
    publication: result.publication,
    deliverable: result.deliverable,
  };
}
