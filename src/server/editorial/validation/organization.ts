import { z } from "zod";
import type {
  MMRelationshipProfile,
  OrganizationLogoImage,
} from "../../../content/domain/archive.ts";
import {
  mmRelationshipProfileSchema,
  organizationSchema,
} from "../../../content/validation/archive.ts";
import { organizationBodySchema } from "../../../content/validation/organization-body.ts";
import { opaqueIdSchema, timestampSchema } from "../../../content/validation/revision.ts";

export const organizationLogoSchema = organizationSchema.shape.logo.unwrap();
export const organizationHighlightsSchema = organizationSchema.shape.highlights.unwrap();
export const organizationRelationshipSchema = mmRelationshipProfileSchema;

export const organizationDraftMetadataSchema = z
  .object({
    name: z.string().trim().min(1).max(500),
    summary: z.string().trim().min(1).max(5000).optional(),
    sector: z.string().trim().min(1).max(500).optional(),
    slug: z
      .string()
      .trim()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .max(120),
    mmRelationship: organizationRelationshipSchema,
    logo: organizationLogoSchema.optional(),
    highlights: organizationHighlightsSchema.optional(),
  })
  .strict();

export type OrganizationDraftMetadata = Omit<
  z.infer<typeof organizationDraftMetadataSchema>,
  "mmRelationship" | "logo"
> & {
  mmRelationship: MMRelationshipProfile;
  logo?: OrganizationLogoImage | undefined;
};

export const organizationDraftRowSchema = z
  .object({
    contentId: opaqueIdSchema,
    version: z.number().int().positive().safe(),
    metadata: organizationDraftMetadataSchema,
    /** Canonical long-form EditorialDocument body — separate from
     * `metadata`/`summary` on purpose (see content/validation/organization-body.ts).
     * Never absent: migration 0010 defaults every existing row to the
     * canonical empty body, and every draft-write path validates/supplies
     * one explicitly. */
    body: organizationBodySchema,
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    trashedAt: timestampSchema.nullable(),
    trashedBy: z.string().nullable(),
  })
  .strict();

export type OrganizationDraftRow = z.infer<typeof organizationDraftRowSchema>;
