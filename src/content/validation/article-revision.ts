import { z } from "zod";

const text = z
  .string()
  .min(1)
  .refine((value) => value.trim().length > 0);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const identity = z.object({ contentId: text, revisionId: text }).strict();
const normalizationStatus = z.enum(["complete", "review-required", "blocked"]);
export const bodyTraceSchema = z
  .object({
    sourceKey: text,
    sourceRevision: text,
    normalizationVersion: text,
    inputFingerprint: text,
  })
  .strict();
export const artifactEnvelopeSchema = z
  .object({ identity, document: z.unknown(), trace: bodyTraceSchema, normalizationStatus })
  .strict();
export const documentBindingSchema = z
  .object({
    version: z.literal(1),
    identity,
    metadataFingerprint: digest,
    bodyFingerprint: digest,
    traceFingerprint: digest,
    normalizationStatus,
  })
  .strict();
export const assemblyEnvelopeSchema = z
  .object({ article: z.unknown(), body: z.unknown(), binding: z.unknown(), snapshot: z.unknown() })
  .strict();
const state = z.enum(["ready", "review-required", "blocked"]);
const aspectSchema = z
  .object({
    aspect: text,
    state,
    basis: z.array(
      z.object({ record: text, fingerprint: digest, locator: text, fact: text }).strict(),
    ),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.state === "ready" && !value.basis.length)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["basis"],
        message: "Ready evidence needs a cited source fact",
      });
  });
const reviewCheckSchema = z
  .object({
    category: z.enum(["accessibility", "media", "editorial"]),
    state,
    code: text,
    path: text,
    message: text,
    evidenceRequired: z.literal(true).optional(),
    aspects: z.array(aspectSchema).min(1).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const aspects = value.aspects ?? [];
    if (value.evidenceRequired && value.state === "ready" && !aspects.length)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["aspects"],
        message: "Ready check requires substantiated aspects",
      });
    const seen = new Set<string>();
    for (const [index, aspect] of aspects.entries()) {
      if (seen.has(aspect.aspect))
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["aspects", index, "aspect"],
          message: "Duplicate evidence aspect",
        });
      seen.add(aspect.aspect);
      if (
        (aspect.state === "blocked" && value.state !== "blocked") ||
        (aspect.state === "review-required" && value.state === "ready")
      )
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["state"],
          message: "Check cannot be more permissive than its evidence aspects",
        });
    }
  });
export const articleReviewSchema = z
  .object({
    assemblyId: text,
    normalization: state.optional(),
    media: z.array(
      z
        .object({
          target: text,
          source: state,
          accessibility: state,
          rights: state,
          delivery: state,
        })
        .strict(),
    ),
    checks: z.array(reviewCheckSchema),
  })
  .strict();
