import { editorialDocumentSchema } from "../../content/validation/document.ts";
import type { EditorialDocument } from "../../content/domain/document.ts";

export type EditorialRenderInput =
  | { valid: true; document: EditorialDocument }
  | { valid: false; issues: { path: (string | number)[]; message: string }[] };

/** Parse once at an untrusted delivery boundary, not inside the React render traversal. */
export function validateEditorialRenderInput(input: unknown): EditorialRenderInput {
  const parsed = editorialDocumentSchema.safeParse(input);
  return parsed.success
    ? { valid: true, document: parsed.data }
    : {
        valid: false,
        issues: parsed.error.issues.map(({ path, message }) => ({ path, message })),
      };
}
