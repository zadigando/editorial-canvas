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
    checks: z.array(
      z
        .object({
          category: z.enum(["accessibility", "media", "editorial"]),
          state,
          code: text,
          path: text,
          message: text,
        })
        .strict(),
    ),
  })
  .strict();
