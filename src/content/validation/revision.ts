import { z } from "zod";
import type { Provenance, RevisionCandidate } from "../domain/publication.ts";

export const opaqueIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/, "Expected an opaque ID, not a URL or slug path");
export const timestampSchema = z.string().datetime({ offset: true });
export const httpUrl = z
  .string()
  .url()
  .refine((value) => /^https?:\/\//.test(value), "Expected an HTTP(S) URL");
const identity = z.object({ contentId: opaqueIdSchema, revisionId: opaqueIdSchema }).strict();

/** Slice 01 provenance shape, shared without importing a CMS or a clock. */
export const provenanceSchema = z
  .discriminatedUnion("system", [
    z.object({ system: z.literal("native") }).strict(),
    z
      .object({
        system: z.literal("wordpress"),
        sourceSite: httpUrl,
        sourceType: opaqueIdSchema,
        sourceId: z.number().int().positive().safe(),
        originalUrl: httpUrl,
        originalPublishedAt: timestampSchema.optional(),
        originalModifiedAt: timestampSchema.optional(),
        extractedAt: timestampSchema,
        originalSlug: z.string().min(1).optional(),
        sourceFingerprintSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
        snapshotFingerprintSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
      })
      .strict(),
    z
      .object({
        system: z.literal("external"),
        sourceSystem: opaqueIdSchema.refine(
          (value) => !["native", "wordpress"].includes(value.toLowerCase()),
          "Use the dedicated provenance variant",
        ),
        sourceId: z.string().trim().min(1),
        originalUrl: httpUrl.optional(),
        extractedAt: timestampSchema,
      })
      .strict(),
  ])
  .superRefine((origin, ctx) => {
    const issue = (field: string, message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message });
    if (origin.system === "wordpress") {
      if (
        URL.canParse(origin.sourceSite) &&
        URL.canParse(origin.originalUrl) &&
        new URL(origin.sourceSite).origin !== new URL(origin.originalUrl).origin
      )
        issue("originalUrl", "Original URL must belong to the source site");
      if (
        origin.originalModifiedAt &&
        Date.parse(origin.originalModifiedAt) > Date.parse(origin.extractedAt)
      )
        issue("originalModifiedAt", "Modification cannot follow extraction");
      if (
        origin.originalPublishedAt &&
        Date.parse(origin.originalPublishedAt) > Date.parse(origin.extractedAt)
      )
        issue("originalPublishedAt", "Original publication cannot follow extraction");
    }
  }) satisfies z.ZodType<Provenance>;

export const revisionCandidateSchema = z
  .object({
    identity,
    provenance: provenanceSchema,
    availability: z.enum(["active", "archived", "withdrawn"]),
    authorization: identity
      .extend({ approvedAt: timestampSchema, publishAt: timestampSchema })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine(({ identity: revision, authorization }, ctx) => {
    if (!authorization) return;
    if (
      authorization.contentId !== revision.contentId ||
      authorization.revisionId !== revision.revisionId
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["authorization"],
        message: "Authorization belongs to a different content/revision",
      });
    }
    if (Date.parse(authorization.approvedAt) > Date.parse(authorization.publishAt)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["authorization", "publishAt"],
        message: "Publication cannot precede approval",
      });
    }
  }) satisfies z.ZodType<RevisionCandidate>;
