import { z } from "zod";
import type { PublicationInput } from "../domain/publication.ts";
import { revisionCandidateSchema, timestampSchema } from "./revision.ts";

/** Slice 01 policy validation; shared revision checks live at the revision boundary. */
export const publicationInputSchema = z
  .object({
    revision: revisionCandidateSchema,
    exposure: z.enum(["standard", "fixture", "presentation"]),
    channel: z.enum(["development", "presentation", "public"]),
    now: timestampSchema,
    includeFixtures: z.boolean().optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });
    const { authorization, provenance: origin } = input.revision;
    if (authorization) {
      if (input.exposure === "fixture")
        issue(["exposure"], "A fixture cannot carry public authorization");
      if (Date.parse(authorization.approvedAt) > Date.parse(input.now))
        issue(["revision", "authorization", "approvedAt"], "Approval cannot be in the future");
    }
    if (origin.system !== "native" && Date.parse(origin.extractedAt) > Date.parse(input.now))
      issue(["revision", "provenance", "extractedAt"], "Extraction cannot be in the future");
  }) satisfies z.ZodType<PublicationInput>;
