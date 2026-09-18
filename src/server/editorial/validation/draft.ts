import { z } from "zod";
import { opaqueIdSchema } from "../../../content/validation/revision.ts";
import {
  calendarDaySchema,
  organizationReferenceSchema,
  taxonomyTermSchema,
} from "../../../content/validation/archive.ts";
import { editorialDocumentSchema } from "../../../content/validation/document.ts";

const text = z.string().trim().min(1);

/**
 * The editable subset of `Article` (src/content/domain/archive.ts) a draft
 * persists — everything needed to eventually assemble a native revision,
 * and nothing a draft doesn't own. Deliberately excludes `revision` (assigned
 * only when a revision is created, never editable draft state) and
 * `publicUrl` (owned by the canonical URL registry, not the article record —
 * see canonical-urls.ts). Reuses the existing organizationReferenceSchema/
 * opaqueIdSchema/editorialDocumentSchema rather than re-validating those
 * shapes; only the pieces genuinely specific to a draft's own metadata
 * (title/summary/byline/taxonomyRefs — not separately exported by
 * validation/archive.ts) are defined fresh here, matching that file's own
 * style exactly.
 */
export const articleDraftMetadataSchema = z
  .object({
    title: text,
    summary: text.optional(),
    organizationRefs: z.array(organizationReferenceSchema),
    caseIds: z.array(opaqueIdSchema),
    eventIds: z.array(opaqueIdSchema),
    taxonomyRefs: z.array(
      z.object({ termId: opaqueIdSchema, kind: taxonomyTermSchema.shape.kind }).strict(),
    ),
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
    mediaIds: z.array(opaqueIdSchema).optional(),
    editorialDate: calendarDaySchema.optional(),
  })
  .strict();
export type ArticleDraftMetadata = z.infer<typeof articleDraftMetadataSchema>;

const timestamp = z.string().datetime({ offset: true });

/** The full persisted-draft row shape, validated at every repository boundary. */
export const articleDraftRowSchema = z
  .object({
    contentId: opaqueIdSchema,
    version: z.number().int().positive().safe(),
    kind: z.enum(["release", "editorial"]),
    metadata: articleDraftMetadataSchema,
    document: editorialDocumentSchema,
    createdAt: timestamp,
    updatedAt: timestamp,
    trashedAt: timestamp.nullable(),
    trashedBy: z.string().nullable(),
  })
  .strict();
export type ArticleDraftRow = z.infer<typeof articleDraftRowSchema>;
