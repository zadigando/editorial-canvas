import { z } from "zod";
import type { MappingState } from "./compare-gold.ts";

/**
 * Shape of the local JSON bundle supplied out-of-band by the user (a Gmail
 * export snapshot). This is DATA, never application source — no real
 * message body/subject/Gmail ID is ever hardcoded here. `sequence` is the
 * only authoritative ordering (see source.ts); this schema does not by
 * itself enforce sequence continuity/uniqueness — that is validateBundle's
 * job, so a genuinely malformed bundle fails with a specific, actionable
 * reason instead of a generic Zod error.
 */
export const sourceMessageSchema = z
  .object({
    sequence: z.number().int().positive(),
    gmailMessageId: z.string().min(1),
    receivedAt: z.string().min(1),
    subject: z.string().min(1),
    body: z.string().min(1),
    goldStandardExisting: z.boolean().optional(),
  })
  .strict();
export type SourceMessage = z.infer<typeof sourceMessageSchema>;

export const sourceBundleSchema = z
  .object({
    schemaVersion: z.literal(1),
    source: z
      .object({
        provider: z.string(),
        sender: z.string(),
        batchDescription: z.string().optional(),
        ordering: z.string(),
        notes: z.string().optional(),
      })
      .passthrough(),
    messages: z.array(sourceMessageSchema).min(1),
  })
  .strict();
export type SourceBundle = z.infer<typeof sourceBundleSchema>;

/** Every explainable, deterministic outcome a dry-run item can land in — no
 * confidence scores, no invented in-between states. */
export type DryRunStatus = "GOLD_EXISTING" | "READY" | "REVIEW_REQUIRED" | "BLOCKED" | "DUPLICATE";

export type RelatedImagePlan = {
  order: number;
  url: string;
  description: string | null;
  credit: string | null;
  accessibilityReview: "ok" | "review-required";
  accessibilityReason: string | null;
};

export type ImagePlan = {
  totalCount: number;
  images: RelatedImagePlan[];
  coverCandidateOrder: number | null;
  coverDecisionBasis: "gold-standard-confirmed" | "unconfirmed-heuristic" | "none";
  additionalImagePolicy: string;
};

export type DryRunItem = {
  sequence: number;
  gmailMessageId: string;
  subject: string;
  status: DryRunStatus;
  canonicalTitle: string;
  summaryDecision: { summary: ""; basis: "locked-empty-no-source-summary" };
  documentBlockCount: number;
  structuralNotes: string[];
  boilerplatePolicy: string;
  contactPolicy: string;
  images: ImagePlan;
  organizationTaxonomyDecision: string;
  duplicateFinding: { checked: boolean; reason: string; matches: string[] };
  warnings: string[];
  errors: string[];
};

export type DryRunTotals = {
  sourceCount: number;
  goldCount: number;
  futureCandidateCount: number;
  readyCount: number;
  reviewRequiredCount: number;
  blockedCount: number;
  duplicateCount: number;
  totalRelatedImages: number;
  multiImageReleaseCount: number;
};

export type DryRunReport = {
  bundleIntegrity: {
    sha256: string | null;
    schemaVersion: number;
    messageCount: number;
    sequencesValid: boolean;
    uniqueGmailIds: boolean;
    uniqueSubjects: boolean;
    goldStandardCount: number;
    goldStandardSequence: number | null;
    allBodiesNonEmpty: boolean;
  };
  goldStandardDiff: {
    performed: boolean;
    reason: string;
    diff?: string[];
  };
  /** GOLD_CONFIRMED/GOLD_REVIEW_REQUIRED/GOLD_BLOCKED — see compare-gold.ts's
   * deriveMappingState(). This single global state gates whether ANY future
   * candidate can ever become READY (see build-plan.ts). */
  mappingState: MappingState;
  items: DryRunItem[];
  totals: DryRunTotals;
};
