import { z } from "zod";
import type { CaseCoverImage, OrganizationReference } from "../../../content/domain/archive.ts";
import type { CaseOrganizationSnapshot } from "../../../content/domain/case-revision.ts";
import { caseSchema, organizationReferenceSchema } from "../../../content/validation/archive.ts";
import { editorialDocumentSchema } from "../../../content/validation/document.ts";
import { opaqueIdSchema, timestampSchema } from "../../../content/validation/revision.ts";

export const caseCoverSchema = caseSchema.shape.cover.unwrap();

export const caseDraftMetadataSchema = z
  .object({
    title: z.string().trim().min(1).max(500),
    summary: z.string().trim().min(1).max(5000).optional(),
    slug: z
      .string()
      .trim()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .max(120),
    year: z
      .string()
      .regex(/^\d{4}$/)
      .optional(),
    organizationRefs: z.array(organizationReferenceSchema).max(20),
    cover: caseCoverSchema.optional(),
    /** Slice B: backward-compatible for Case drafts persisted before this
     * field existed (see 0009_events.sql's trigger comment — json_each on
     * an absent key yields zero rows, and `.default([])` here makes a
     * missing key parse identically to an explicitly empty array). Never
     * bump this schema's `.strict()` posture for it. */
    eventIds: z.array(opaqueIdSchema).optional().default([]),
  })
  .strict()
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    let primary = 0;
    value.organizationRefs.forEach((reference, index) => {
      const key = `${reference.organizationId}:${reference.role}`;
      if (seen.has(key))
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["organizationRefs", index],
          message: "Duplicate Case organization relationship",
        });
      seen.add(key);
      if (reference.role === "operation-client") primary += 1;
    });
    if (primary > 1)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["organizationRefs"],
        message: "A Case has at most one primary operation client",
      });
  });

export type CaseDraftMetadata = Omit<
  z.infer<typeof caseDraftMetadataSchema>,
  "organizationRefs" | "cover"
> & {
  organizationRefs: OrganizationReference[];
  cover?: CaseCoverImage | undefined;
};

export const caseDraftRowSchema = z
  .object({
    contentId: opaqueIdSchema,
    version: z.number().int().positive().safe(),
    metadata: caseDraftMetadataSchema,
    document: editorialDocumentSchema,
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    trashedAt: timestampSchema.nullable(),
    trashedBy: z.string().nullable(),
  })
  .strict();

export type CaseDraftRow = z.infer<typeof caseDraftRowSchema>;

export const caseOrganizationSnapshotSchema = organizationReferenceSchema
  .extend({
    displayName: z.string().trim().min(1).max(500),
    publicPath: z
      .string()
      .regex(/^\/clientes\/[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .nullable(),
  })
  .strict() satisfies z.ZodType<CaseOrganizationSnapshot>;

export function caseOrganizationSnapshotsMatch(
  references: readonly OrganizationReference[],
  snapshots: readonly CaseOrganizationSnapshot[],
) {
  return (
    references.length === snapshots.length &&
    snapshots.every(
      (snapshot, index) =>
        snapshot.organizationId === references[index]?.organizationId &&
        snapshot.role === references[index]?.role,
    )
  );
}

export const caseRevisionContentSchema = z
  .object({
    case: caseSchema,
    document: editorialDocumentSchema,
    organizations: z.array(caseOrganizationSnapshotSchema),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!caseOrganizationSnapshotsMatch(value.case.organizationRefs, value.organizations)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["organizations"],
        message: "Case Organization snapshots must match its references",
      });
    }
  });
