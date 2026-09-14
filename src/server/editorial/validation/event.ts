import { z } from "zod";
import type { EventCoverImage, OrganizationReference } from "../../../content/domain/archive.ts";
import type { EventOrganizationSnapshot } from "../../../content/domain/event-revision.ts";
import {
  eventOccurrenceSchema,
  eventSchema,
  organizationReferenceSchema,
} from "../../../content/validation/archive.ts";
import { editorialDocumentSchema } from "../../../content/validation/document.ts";
import { opaqueIdSchema, timestampSchema } from "../../../content/validation/revision.ts";

export const eventCoverSchema = eventSchema.shape.cover.unwrap();

/**
 * Mirrors caseDraftMetadataSchema exactly, with one deliberate difference:
 * no "at most one primary operation-client" constraint. A Case means exactly
 * one commissioning client by definition; an Event does not (MM can cover a
 * trade show with zero, one or several Organizations attached, none of them
 * necessarily a commissioning "operation-client") — see the approved Event
 * CMS spec, Q5. Duplicate (organizationId, role) pairs are still rejected,
 * same as Case.
 */
export const eventDraftMetadataSchema = z
  .object({
    title: z.string().trim().min(1).max(500),
    summary: z.string().trim().min(1).max(5000).optional(),
    slug: z
      .string()
      .trim()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .max(120),
    occurrence: eventOccurrenceSchema,
    location: z.string().trim().min(1).max(500).optional(),
    organizationRefs: z.array(organizationReferenceSchema).max(20),
    cover: eventCoverSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    value.organizationRefs.forEach((reference, index) => {
      const key = `${reference.organizationId}:${reference.role}`;
      if (seen.has(key))
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["organizationRefs", index],
          message: "Duplicate Event organization relationship",
        });
      seen.add(key);
    });
  });

export type EventDraftMetadata = Omit<
  z.infer<typeof eventDraftMetadataSchema>,
  "occurrence" | "organizationRefs" | "cover"
> & {
  occurrence: z.infer<typeof eventOccurrenceSchema>;
  organizationRefs: OrganizationReference[];
  cover?: EventCoverImage | undefined;
};

export const eventDraftRowSchema = z
  .object({
    contentId: opaqueIdSchema,
    version: z.number().int().positive().safe(),
    metadata: eventDraftMetadataSchema,
    document: editorialDocumentSchema,
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    trashedAt: timestampSchema.nullable(),
    trashedBy: z.string().nullable(),
  })
  .strict();

export type EventDraftRow = z.infer<typeof eventDraftRowSchema>;

export const eventOrganizationSnapshotSchema = organizationReferenceSchema
  .extend({
    displayName: z.string().trim().min(1).max(500),
    publicPath: z
      .string()
      .regex(/^\/clientes\/[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .nullable(),
  })
  .strict() satisfies z.ZodType<EventOrganizationSnapshot>;

/** Proves Event.organizationRefs and its Organization snapshots match
 * exactly, including order/identity/role — the same guarantee
 * caseOrganizationSnapshotsMatch already provides for Case. */
export function eventOrganizationSnapshotsMatch(
  references: readonly OrganizationReference[],
  snapshots: readonly EventOrganizationSnapshot[],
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

export const eventRevisionContentSchema = z
  .object({
    event: eventSchema,
    document: editorialDocumentSchema,
    organizations: z.array(eventOrganizationSnapshotSchema),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!eventOrganizationSnapshotsMatch(value.event.organizationRefs, value.organizations)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["organizations"],
        message: "Event Organization snapshots must match its references",
      });
    }
  });
