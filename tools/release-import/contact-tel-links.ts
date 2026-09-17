import type {
  AnyEditorialBlock,
  EditorialBlock,
  EditorialBlockV2,
  EditorialDocument,
  EditorialInline,
} from "../../src/content/domain/document.ts";
import { isDocumentTelUrl } from "../../src/content/domain/document-urls.ts";

/**
 * Converts already-canonical press-contact "Tel: <phone>" paragraphs from
 * plain text into a canonical `link` inline wrapping only the phone number —
 * never a new inline type, never touching anything but a `paragraph` block
 * whose flattened text starts with the literal "Tel:" prefix used across
 * this batch. Conservative by construction: any line that merely looks
 * eligible but doesn't cleanly parse is left untouched and reported, never
 * guessed at.
 */
const TEL_LINE_START = "Tel:";
const TEL_LINE_PATTERN = /^(Tel:\s*)(\+[\d\s().-]*\d)(\s*)$/;

export type TelLineOutcome =
  | { status: "already-linked" }
  | { status: "would-link"; href: string; phoneText: string }
  | { status: "invalid"; reason: string };

export type TelLineReport = {
  blockIndex: number;
  text: string;
  outcome: TelLineOutcome;
};

export type ContactTelTransformResult = {
  document: EditorialDocument;
  changed: boolean;
  report: TelLineReport[];
};

function flattenInlineText(inlines: readonly EditorialInline[]): string {
  return inlines
    .map((inline) => {
      if (inline.type === "text") return inline.text;
      if (inline.type === "line-break") return "\n";
      return flattenInlineText(inline.children);
    })
    .join("");
}

function containsTelLink(inlines: readonly EditorialInline[]): boolean {
  return inlines.some((inline) => {
    if (inline.type === "link")
      return isDocumentTelUrl(inline.href) || containsTelLink(inline.children);
    if (inline.type === "strong" || inline.type === "emphasis")
      return containsTelLink(inline.children);
    return false;
  });
}

/** Only when every inline is a plain, unmarked text node — anything else
 * (existing strong/emphasis/link) is conservatively treated as ambiguous. */
function plainTextOnly(inlines: readonly EditorialInline[]): string | null {
  let text = "";
  for (const inline of inlines) {
    if (inline.type !== "text") return null;
    text += inline.text;
  }
  return text;
}

function canonicalizeTelHref(candidate: string): string | null {
  const stripped = candidate.replace(/[\s()-]/g, "");
  const href = `tel:${stripped}`;
  return isDocumentTelUrl(href) ? href : null;
}

function transformParagraphInlines(
  content: readonly EditorialInline[],
): { content: EditorialInline[]; outcome: TelLineOutcome } | null {
  const flattened = flattenInlineText(content);
  if (!flattened.startsWith(TEL_LINE_START)) return null;
  if (containsTelLink(content))
    return { content: [...content], outcome: { status: "already-linked" } };
  const plain = plainTextOnly(content);
  if (plain === null)
    return {
      content: [...content],
      outcome: {
        status: "invalid",
        reason: "line already has other formatting/links; not a plain Tel line",
      },
    };
  const match = TEL_LINE_PATTERN.exec(plain);
  if (!match)
    return {
      content: [...content],
      outcome: {
        status: "invalid",
        reason: "line does not match the expected 'Tel: <international phone>' shape",
      },
    };
  const [, prefix, phoneText, trailing] = match as unknown as [string, string, string, string];
  const href = canonicalizeTelHref(phoneText);
  if (!href)
    return {
      content: [...content],
      outcome: {
        status: "invalid",
        reason: `phone number does not canonicalize to a valid tel: URI (candidate "${phoneText}")`,
      },
    };
  const newContent: EditorialInline[] = [
    { type: "text", text: prefix },
    { type: "link", href, children: [{ type: "text", text: phoneText }] },
    ...(trailing ? [{ type: "text" as const, text: trailing }] : []),
  ];
  return { content: newContent, outcome: { status: "would-link", href, phoneText } };
}

function transformBlock(
  block: AnyEditorialBlock,
  blockIndex: number,
  report: TelLineReport[],
): { block: AnyEditorialBlock; changed: boolean } {
  if (block.type !== "paragraph") return { block, changed: false };
  const result = transformParagraphInlines(block.content);
  if (!result) return { block, changed: false };
  report.push({ blockIndex, text: flattenInlineText(block.content), outcome: result.outcome });
  if (result.outcome.status !== "would-link") return { block, changed: false };
  return { block: { type: "paragraph", content: result.content }, changed: true };
}

/** Pure and deterministic: same input always produces the same output.
 * Idempotent: a document already containing the produced tel links reports
 * every such line as "already-linked" and changes nothing on a second run. */
export function applyContactTelLinks(document: EditorialDocument): ContactTelTransformResult {
  const report: TelLineReport[] = [];
  let changed = false;
  const blocks = document.blocks.map((block, index) => {
    const result = transformBlock(block, index, report);
    if (result.changed) changed = true;
    return result.block;
  });
  const nextDocument: EditorialDocument =
    document.version === 1
      ? { version: 1, blocks: blocks as EditorialBlock[] }
      : { version: 2, blocks: blocks as EditorialBlockV2[] };
  return { document: nextDocument, changed, report };
}
