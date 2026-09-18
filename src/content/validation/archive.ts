import { z } from "zod";
import type {
  Article,
  Case,
  Event,
  Organization,
  PublicUrl,
  TaxonomyTerm,
} from "../domain/archive.ts";
import { httpUrl, opaqueIdSchema, provenanceSchema, revisionCandidateSchema } from "./revision.ts";

const text = z.string().trim().min(1);
const day = z.string().date();
/** Exact YYYY-MM-DD calendar day, real-calendar-validated (rejects 2026-02-30,
 * accepts leap day 2024-02-29) — reused as-is for Article.editorialDate rather
 * than inventing a second date-shape validator. Never a datetime/instant. */
export const calendarDaySchema = day;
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
/** One "Destaque do trabalho" card — title, author-managed thumbnail (the
 * existing native-image media contract, never scraped/fetched from `url`)
 * and an external destination. Never a description, embed, or platform
 * metadata — see domain/archive.ts's OrganizationHighlight for the full
 * scope guard. */
export const organizationHighlightSchema = z
  .object({
    title: text,
    thumbnail: z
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
      .strict(),
    url: httpUrl,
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
    highlights: z.array(organizationHighlightSchema).optional(),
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
    editorialDate: calendarDaySchema.optional(),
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

/** Year/month-precision partial dates, validated by the exact same
 * padding-to-a-real-calendar-day discipline `partialDate` above already
 * uses (never `Date.parse`, deterministic, timezone-safe) — reusing the
 * shared `day` validator rather than a second calendar-math implementation.
 * `day` itself (full YYYY-MM-DD) is reused unchanged for the day-precision
 * branch below. */
const eventYear = text.refine(
  (value) => /^\d{4}$/.test(value) && day.safeParse(`${value}-01-01`).success,
  "Expected a valid year",
);
const eventMonth = text.refine(
  (value) => /^\d{4}-\d{2}$/.test(value) && day.safeParse(`${value}-01`).success,
  "Expected a valid year-month",
);
/**
 * v1 precision is year, month or day — never exact time-of-day. A prior
 * "instant" + mandatory timezone variant existed in this file but had no
 * product justification for MM's portfolio/archive use case (no scheduling,
 * no registration) and risked manufacturing false precision on historical
 * events whose exact date is not actually known; removed rather than kept
 * dormant. `start`/`end` are always validated at the SAME precision within
 * one branch, so a plain string `>` comparison below is a correct
 * chronological comparison (ISO8601 partial dates of equal width sort
 * lexicographically exactly as they sort chronologically) — no Date.parse.
 */
export const eventOccurrenceSchema = z
  .discriminatedUnion("precision", [
    z
      .object({ precision: z.literal("year"), start: eventYear, end: eventYear.optional() })
      .strict(),
    z
      .object({ precision: z.literal("month"), start: eventMonth, end: eventMonth.optional() })
      .strict(),
    z.object({ precision: z.literal("day"), start: day, end: day.optional() }).strict(),
  ])
  .superRefine((value, ctx) => {
    if (value.end && value.start > value.end)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["end"],
        message: "Event end precedes start",
      });
  });
const eventCoverSchema = z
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
  .strict();
export const eventSchema = z
  .object({
    ...common,
    type: z.literal("event"),
    title: text,
    occurrence: eventOccurrenceSchema,
    location: text.optional(),
    cover: eventCoverSchema.optional(),
    organizationRefs: z.array(organizationReferenceSchema),
  })
  .strict() satisfies z.ZodType<Event>;
