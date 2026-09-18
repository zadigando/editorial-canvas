import { z } from "zod";
import type { EditorialDocument } from "../domain/document.ts";
import { contentFingerprint } from "../fingerprint.ts";
import { editorialDocumentSchema } from "./document.ts";

/**
 * The one canonical empty Organization body. Every place that needs an
 * empty/default Organization body — draft creation, legacy-row
 * interpretation, tests — uses this constant rather than duplicating the
 * literal. It is also, byte-for-byte, the SQL DEFAULT baked into
 * organization_drafts.body_json/organization_revisions.body_json by
 * migration 0010 — see that file's comment.
 */
export const CANONICAL_EMPTY_ORGANIZATION_BODY: EditorialDocument = {
  version: 2,
  blocks: [],
};

/**
 * Organization long-form body — TEXTUAL EDITORIAL CONTENT ONLY in this
 * slice. Composes (never forks) the canonical EditorialDocument validator,
 * so every existing structural-budget, link-safety and nested-link
 * guarantee applies unchanged, then additionally rejects image and embed
 * blocks: media/highlights are a later, explicit slice with their own
 * authoring, rights-review and presentation decisions. Do not lift this
 * restriction merely because EditorialDocument can represent media for
 * Articles — Organization bodies must never gain it by accident.
 */
export const organizationBodySchema = editorialDocumentSchema.superRefine((document, ctx) => {
  document.blocks.forEach((block, index) => {
    if (block.type === "image" || block.type === "embed")
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["blocks", index],
        message: "Organization bodies do not support media or embed blocks in this slice",
      });
  });
}) satisfies z.ZodType<EditorialDocument, z.ZodTypeDef, unknown>;

/**
 * Memoized: the canonical empty body is a fixed constant, so its
 * fingerprint is computed once per process rather than re-hashed on every
 * legacy-revision read. Existing organization_revisions rows created before
 * migration 0010 have body_fingerprint = NULL; every read site interprets
 * that NULL through this function rather than inventing a second meaning
 * for "no fingerprint" (see persistence/organizations.ts).
 */
let emptyBodyFingerprintPromise: Promise<string> | undefined;
export function emptyOrganizationBodyFingerprint(): Promise<string> {
  emptyBodyFingerprintPromise ??= contentFingerprint(CANONICAL_EMPTY_ORGANIZATION_BODY);
  return emptyBodyFingerprintPromise;
}
