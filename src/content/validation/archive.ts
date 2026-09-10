import { z } from "zod";
import type {
  Article,
  Case,
  Event,
  Organization,
  PublicUrl,
  TaxonomyTerm,
} from "../domain/archive.ts";
import {
  opaqueIdSchema,
  provenanceSchema,
  revisionCandidateSchema,
  timestampSchema,
} from "./revision.ts";

const text = z.string().trim().min(1);
const day = z.string().date();
const partialDate = z.string().refine((value) => {
  if (!/^\d{4}(?:-\d{2})?(?:-\d{2})?$/.test(value)) return false;
  return day.safeParse(
    value.length === 4 ? `${value}-01-01` : value.length === 7 ? `${value}-01` : value,
  ).success;
}, "Expected a valid year, month or day at the precision actually known");

const hasControl = (value: string) =>
  [...value].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
const path = z.string().refine((value) => {
  if (
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[?#\\\s]/.test(value) ||
    hasControl(value)
  )
    return false;
  try {
    return value.split("/").every((segment) => {
      const decoded = decodeURIComponent(segment);
      return (
        decoded !== "." && decoded !== ".." && !/[/?#\\\s]/.test(decoded) && !hasControl(decoded)
      );
    });
  } catch {
    return false;
  }
}, "Expected a site-relative path without query, fragment or traversal");

export const publicUrlSchema = z
  .object({
    canonicalPath: path,
    legacyPaths: z.array(path).optional(),
    slug: text
      .refine((value) => !/[/?#\\\s]/.test(value), "Expected a slug, not a path")
      .optional(),
  })
  .strict() satisfies z.ZodType<PublicUrl>;

const period = z
  .object({ start: partialDate.optional(), end: partialDate.optional() })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.start && !value.end)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "An empty relationship period carries no evidence",
      });
    // Compare interval bounds: a known year must not be coerced into a fabricated day.
    if (value.start && value.end && value.start.padEnd(10, "-00") > value.end.padEnd(10, "-99"))
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Relationship start follows end" });
  });
export const mmRelationshipProfileSchema = z
  .discriminatedUnion("status", [
    z.object({ status: z.literal("unclassified") }).strict(),
    z
      .object({ status: z.literal("current"), source: provenanceSchema, period: period.optional() })
      .strict(),
    z
      .object({
        status: z.literal("historical"),
        source: provenanceSchema,
        period: period.optional(),
      })
      .strict(),
  ])
  .superRefine((value, ctx) => {
    if (value.status === "current" && value.period?.end)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["period", "end"],
        message: "A confirmed current relationship cannot have a recorded end",
      });
  });

export const organizationReferenceSchema = z
  .object({
    organizationId: opaqueIdSchema,
    role: z.enum(["operation-client", "mentioned", "partner"]),
  })
  .strict();
const taxonomyKind = z.enum(["sector", "topic", "tag"]);
export const taxonomyTermSchema = z
  .object({ id: opaqueIdSchema, kind: taxonomyKind, label: text })
  .strict() satisfies z.ZodType<TaxonomyTerm>;
const common = {
  revision: revisionCandidateSchema,
  summary: text.optional(),
  publicUrl: publicUrlSchema.optional(),
  mediaIds: z.array(opaqueIdSchema).optional(),
};
export const organizationSchema = z
  .object({
    ...common,
    type: z.literal("organization"),
    name: text,
    sector: text.optional(),
    logo: z
      .object({
        mediaId: z.string().regex(/^native-image:[a-f0-9]{64}$/),
        alt: text,
        sourceDimensions: z
          .object({
            width: z.number().int().positive().safe(),
            height: z.number().int().positive().safe(),
          })
          .strict(),
      })
      .strict()
      .optional(),
    mmRelationship: mmRelationshipProfileSchema.optional(),
  })
  .strict() satisfies z.ZodType<Organization>;
export const articleSchema = z
  .object({
    ...common,
    type: z.literal("article"),
    kind: z.enum(["release", "editorial"]),
    title: text,
    organizationRefs: z.array(organizationReferenceSchema),
    caseIds: z.array(opaqueIdSchema),
    eventIds: z.array(opaqueIdSchema),
    taxonomyRefs: z.array(z.object({ termId: opaqueIdSchema, kind: taxonomyKind }).strict()),
    byline: z
      .discriminatedUnion("kind", [
        z.object({ kind: z.literal("person"), name: text }).strict(),
        z.object({ kind: z.literal("institution"), name: text }).strict(),
        z.object({ kind: z.literal("none") }).strict(),
      ])
      .optional(),
    cover: z
      .object({
        mediaId: z.string().regex(/^native-image:[a-f0-9]{64}$/),
        alt: text,
        sourceDimensions: z
          .object({
            width: z.number().int().positive().safe(),
            height: z.number().int().positive().safe(),
          })
          .strict(),
      })
      .strict()
      .optional(),
  })
  .strict() satisfies z.ZodType<Article>;
export const caseSchema = z
  .object({
    ...common,
    type: z.literal("case"),
    title: text,
    year: z
      .string()
      .regex(/^\d{4}$/)
      .optional(),
    cover: z
      .object({
        mediaId: z.string().regex(/^native-image:[a-f0-9]{64}$/),
        alt: text,
        sourceDimensions: z
          .object({
            width: z.number().int().positive().safe(),
            height: z.number().int().positive().safe(),
          })
          .strict(),
      })
      .strict()
      .optional(),
    organizationRefs: z.array(organizationReferenceSchema),
    eventIds: z.array(opaqueIdSchema),
    evidenceIds: z.array(opaqueIdSchema).optional(),
  })
  .strict() satisfies z.ZodType<Case>;

const timezone = text.refine((value) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}, "Expected a recognized timezone");
const occurrence = z
  .discriminatedUnion("precision", [
    z.object({ precision: z.literal("day"), start: day, end: day.optional() }).strict(),
    z
      .object({
        precision: z.literal("instant"),
        start: timestampSchema,
        end: timestampSchema.optional(),
        timezone,
      })
      .strict(),
  ])
  .superRefine((value, ctx) => {
    if (value.end && Date.parse(value.start) > Date.parse(value.end))
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["end"],
        message: "Event end precedes start",
      });
  });
export const eventSchema = z
  .object({
    ...common,
    type: z.literal("event"),
    title: text,
    occurrence,
    location: text.optional(),
    organizationRefs: z.array(organizationReferenceSchema),
  })
  .strict() satisfies z.ZodType<Event>;
