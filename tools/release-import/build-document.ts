import { editorialDocumentSchema } from "../../src/content/validation/document.ts";
import { isDocumentLinkUrl } from "../../src/content/domain/document-urls.ts";
import type {
  EditorialBlockV2,
  EditorialDocument,
  EditorialInline,
} from "../../src/content/domain/document.ts";
import type { ParsedBodyBlock } from "./parse-pressmanager.ts";

/** Splits a plain-text line on markdown `[text](url)` links, producing the
 * same EditorialInline shape the hand-authored editor already emits — never
 * a bespoke inline model. An invalid/unsafe href is NOT silently dropped
 * (that would lose source wording); it falls back to plain text and the
 * caller records a warning instead. */
export function textToInlines(text: string, warn: (message: string) => void): EditorialInline[] {
  const inlines: EditorialInline[] = [];
  const linkPattern = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
  let cursor = 0;
  for (const match of text.matchAll(linkPattern)) {
    const [full, label, href] = match;
    const start = match.index!;
    if (start > cursor) inlines.push({ type: "text", text: text.slice(cursor, start) });
    if (isDocumentLinkUrl(href!)) {
      inlines.push({ type: "link", href: href!, children: [{ type: "text", text: label! }] });
    } else {
      warn(`Link "${href}" is not an allowed document link URL — kept as plain text.`);
      inlines.push({ type: "text", text: full! });
    }
    cursor = start + full!.length;
  }
  if (cursor < text.length) inlines.push({ type: "text", text: text.slice(cursor) });
  return inlines.length ? inlines : [{ type: "text", text }];
}

/**
 * Deterministic ParsedBodyBlock[] -> EditorialDocument v2 conversion. Never
 * duplicates the Release title as a body heading — the caller only ever
 * passes bodyBlocks with the title echo already stripped by the parser.
 * Never emits an image block: Phase 1 is image-PLAN only (see
 * build-plan.ts), so no remote/native media node is ever fabricated here.
 */
export function buildEditorialDocument(
  bodyBlocks: readonly ParsedBodyBlock[],
  warnings: string[],
): EditorialDocument {
  const warn = (message: string) => warnings.push(message);
  const blocks: EditorialBlockV2[] = bodyBlocks.map((block) => {
    if (block.kind === "heading")
      return { type: "heading", level: 2, content: textToInlines(block.text, warn) };
    if (block.kind === "bullet-list")
      return {
        type: "unordered-list",
        items: block.items.map((item) => textToInlines(item, warn)),
      };
    return { type: "paragraph", content: textToInlines(block.text, warn) };
  });
  const document: EditorialDocument = { version: 2, blocks };
  const result = editorialDocumentSchema.safeParse(document);
  if (!result.success)
    throw new Error(
      `Built EditorialDocument failed validation: ${result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
    );
  return result.data;
}
