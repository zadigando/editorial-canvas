import { z } from "zod";
import type { PublicationInput } from "../domain/publication.ts";

const identityToken = z
  .string()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/, "Expected an opaque ID, not a URL or slug path");
const timestamp = z.string().datetime({ offset: true });
const httpUrl = z
  .string()
  .url()
  .refine((value) => /^https?:\/\//.test(value), "Expected an HTTP(S) URL");
const identity = z.object({ contentId: identityToken, revisionId: identityToken }).strict();

const provenance = z.discriminatedUnion("system", [
  z.object({ system: z.literal("native") }).strict(),
  z
    .object({
      system: z.literal("wordpress"),
      sourceSite: httpUrl,
      sourceType: identityToken,
      sourceId: z.number().int().positive().safe(),
      originalUrl: httpUrl,
      originalPublishedAt: timestamp.optional(),
      originalModifiedAt: timestamp.optional(),
      extractedAt: timestamp,
    })
    .strict(),
  z
    .object({
      system: z.literal("external"),
      sourceSystem: identityToken.refine(
        (value) => !["native", "wordpress"].includes(value.toLowerCase()),
        "Use the dedicated provenance variant",
      ),
      sourceId: z.string().trim().min(1),
      originalUrl: httpUrl.optional(),
      extractedAt: timestamp,
    })
    .strict(),
]);

/** Validate only the publication boundary, not the entire future content domain. */
export const publicationInputSchema = z
  .object({
    revision: z
      .object({
        identity,
        provenance,
        availability: z.enum(["active", "archived", "withdrawn"]),
        authorization: identity
          .extend({ approvedAt: timestamp, publishAt: timestamp })
          .strict()
          .optional(),
      })
      .strict(),
    exposure: z.enum(["standard", "fixture", "presentation"]),
    channel: z.enum(["development", "presentation", "public"]),
    now: timestamp,
    includeFixtures: z.boolean().optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });
    const { identity: revision, authorization, provenance: origin } = input.revision;
    if (authorization) {
      if (
        authorization.contentId !== revision.contentId ||
        authorization.revisionId !== revision.revisionId
      ) {
        issue(
          ["revision", "authorization"],
          "Authorization belongs to a different content/revision",
        );
      }
      if (input.exposure === "fixture")
        issue(["exposure"], "A fixture cannot carry public authorization");
      if (Date.parse(authorization.approvedAt) > Date.parse(authorization.publishAt)) {
        issue(["revision", "authorization", "publishAt"], "Publication cannot precede approval");
      }
      if (Date.parse(authorization.approvedAt) > Date.parse(input.now)) {
        issue(["revision", "authorization", "approvedAt"], "Approval cannot be in the future");
      }
    }
    if (origin.system !== "native" && Date.parse(origin.extractedAt) > Date.parse(input.now)) {
      issue(["revision", "provenance", "extractedAt"], "Extraction cannot be in the future");
    }
    if (origin.system === "wordpress") {
      if (
        URL.canParse(origin.sourceSite) &&
        URL.canParse(origin.originalUrl) &&
        new URL(origin.sourceSite).origin !== new URL(origin.originalUrl).origin
      ) {
        issue(
          ["revision", "provenance", "originalUrl"],
          "Original URL must belong to the source site",
        );
      }
      if (
        origin.originalModifiedAt &&
        Date.parse(origin.originalModifiedAt) > Date.parse(origin.extractedAt)
      ) {
        issue(
          ["revision", "provenance", "originalModifiedAt"],
          "Modification cannot follow extraction",
        );
      }
      if (
        origin.originalPublishedAt &&
        Date.parse(origin.originalPublishedAt) > Date.parse(origin.extractedAt)
      ) {
        issue(
          ["revision", "provenance", "originalPublishedAt"],
          "Original publication cannot follow extraction",
        );
      }
    }
  }) satisfies z.ZodType<PublicationInput>;
