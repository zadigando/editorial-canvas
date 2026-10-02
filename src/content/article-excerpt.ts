import type { AnyEditorialBlock, EditorialDocument, EditorialInline } from "./domain/document.ts";

/** A conventional meta-description length; no existing repository constant to reuse. */
const MAX_EXCERPT_LENGTH = 160;

function inlineText(inlines: EditorialInline[]): string {
  return inlines
    .map((inline) => {
      if (inline.type === "text") return inline.text;
      if (inline.type === "line-break") return " ";
      return inlineText(inline.children);
    })
    .join("");
}

/**
 * Human-readable textual content only, in document order — never synthetic
 * image/video labels, media URLs or implementation/debug text. Images,
 * embeds and horizontal rules carry no textual content here by design.
 *
 * Exported for reuse by src/content/search-text.ts (scoped public search's
 * body-text extraction) — same walker, no second implementation; that
 * caller applies its own, longer bound instead of this file's
 * MAX_EXCERPT_LENGTH (meta-description-sized), which would cut body search
 * coverage down to the first ~160 characters of an article.
 */
export function documentPlainText(document: EditorialDocument): string {
  const parts: string[] = [];
  for (const block of document.blocks as AnyEditorialBlock[]) {
    switch (block.type) {
      case "paragraph":
      case "heading":
        parts.push(inlineText(block.content));
        break;
      case "unordered-list":
      case "ordered-list":
        for (const item of block.items) parts.push(inlineText(item));
        break;
      case "blockquote":
        for (const paragraph of block.paragraphs) parts.push(inlineText(paragraph));
        break;
      default:
        break;
    }
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

/** Bounded to MAX_EXCERPT_LENGTH, preserving whole words where practical. */
function boundExcerpt(text: string, maxLength = MAX_EXCERPT_LENGTH): string {
  if (text.length <= maxLength) return text;
  const truncated = text.slice(0, maxLength);
  const lastSpace = truncated.lastIndexOf(" ");
  return `${(lastSpace > 0 ? truncated.slice(0, lastSpace) : truncated).trimEnd()}…`;
}

/**
 * Deterministic, source-derived SEO excerpt shared by publication admission
 * and public head generation. A non-empty editorial summary always wins,
 * used exactly as authored (never truncated). Otherwise the excerpt is
 * extracted verbatim from the canonical document's own textual content and
 * bounded to a meta-description length. If no usable body text exists, the
 * title is the final source-derived fallback. Never AI-written, never
 * rewritten, never invents facts.
 */
export function deriveArticleSeoExcerpt(input: {
  summary: string | null | undefined;
  document: EditorialDocument;
  title: string;
}): string {
  const summary = input.summary?.trim();
  if (summary) return summary;
  const text = documentPlainText(input.document);
  if (text) return boundExcerpt(text);
  return input.title.trim();
}
