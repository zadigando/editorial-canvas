import { editorialDocumentSchema } from "../../src/content/validation/document.ts";
import { isDocumentLinkUrl } from "../../src/content/domain/document-urls.ts";
import type {
  EditorialBlockV2,
  EditorialDocument,
  EditorialInline,
} from "../../src/content/domain/document.ts";
import type { ParsedBodyBlock } from "./parse-pressmanager.ts";
import { PRESSMANAGER_IMAGE_HOST } from "./source.ts";

const UNSUBSCRIBE_HOST = "unsubscribe.pressmanager.net";

type Segment =
  { kind: "text"; text: string } | { kind: "link"; href: string; label: string; raw: string };

/** Splits on markdown `[label](https://...)` links only. */
function splitMarkdownLinks(text: string): Segment[] {
  const segments: Segment[] = [];
  const linkPattern = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
  let cursor = 0;
  for (const match of text.matchAll(linkPattern)) {
    const [full, label, href] = match;
    const start = match.index!;
    if (start > cursor) segments.push({ kind: "text", text: text.slice(cursor, start) });
    segments.push({ kind: "link", href: href!, label: label!, raw: full! });
    cursor = start + full!.length;
  }
  if (cursor < text.length) segments.push({ kind: "text", text: text.slice(cursor) });
  return segments.length ? segments : [{ kind: "text", text }];
}

/** Strips trailing sentence punctuation (.,;:!?)]}'") from a greedily
 * matched bare URL, restoring one closing paren if the URL itself contains
 * an unmatched opening one — a common real-world case (e.g. a Wikipedia-
 * style URL) this simple heuristic would otherwise mis-trim. */
function stripTrailingPunctuation(url: string): { url: string; trailing: string } {
  const match = /^(.*?)([.,;:!?)\]}'"]*)$/.exec(url);
  if (!match) return { url, trailing: "" };
  let core = match[1] ?? url;
  let trailing = match[2] ?? "";
  while (
    trailing.startsWith(")") &&
    (core.match(/\(/g)?.length ?? 0) > (core.match(/\)/g)?.length ?? 0)
  ) {
    core += ")";
    trailing = trailing.slice(1);
  }
  return { url: core, trailing };
}

/** Splits a plain-text (non-markdown-link) segment on bare `https://...`
 * URLs — the real bundle represents legitimate editorial links (Instagram,
 * YouTube, Spotify, Google Drive, ordinary web pages) this way rather than
 * as markdown. PressManager download/unsubscribe hosts are deliberately
 * left as plain, unlinked text here regardless of context: those must never
 * become canonical body links even if one were ever found outside the
 * dedicated images/footer sections this parser already excludes. */
function splitBareUrls(text: string): Segment[] {
  const segments: Segment[] = [];
  const barePattern = /https?:\/\/\S+/g;
  let cursor = 0;
  for (const match of text.matchAll(barePattern)) {
    const raw = match[0]!;
    const start = match.index!;
    const { url, trailing } = stripTrailingPunctuation(raw);
    let hostname: string | null = null;
    try {
      hostname = new URL(url).hostname;
    } catch {
      hostname = null;
    }
    if (hostname === PRESSMANAGER_IMAGE_HOST || hostname === UNSUBSCRIBE_HOST) continue;
    if (start > cursor) segments.push({ kind: "text", text: text.slice(cursor, start) });
    segments.push({ kind: "link", href: url, label: url, raw: url });
    if (trailing) segments.push({ kind: "text", text: trailing });
    cursor = start + raw.length;
  }
  if (cursor < text.length) segments.push({ kind: "text", text: text.slice(cursor) });
  return segments.length ? segments : [{ kind: "text", text }];
}

/** Splits a plain-text segment on bare email addresses (no leading `mailto:`
 * in the source — that never occurs in this batch) and turns each into a
 * `mailto:` link segment. FIX 4: visible text stays the exact original
 * address (never lowercased, never given query params); only a
 * proper-shaped `local@domain.tld` substring qualifies, so an arbitrary
 * "@"-containing word (e.g. a social handle) is never converted. */
function splitBareEmails(text: string): Segment[] {
  const segments: Segment[] = [];
  const emailPattern = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  let cursor = 0;
  for (const match of text.matchAll(emailPattern)) {
    const raw = match[0]!;
    const start = match.index!;
    if (start > cursor) segments.push({ kind: "text", text: text.slice(cursor, start) });
    segments.push({ kind: "link", href: `mailto:${raw}`, label: raw, raw });
    cursor = start + raw.length;
  }
  if (cursor < text.length) segments.push({ kind: "text", text: text.slice(cursor) });
  return segments.length ? segments : [{ kind: "text", text }];
}

/** Splits a plain-text line on markdown `[text](url)` links, bare
 * `https://...` URLs, AND bare email addresses (FIX 4), producing the same
 * EditorialInline shape the hand-authored editor already emits — never a
 * bespoke inline model. An invalid/unsafe href is NOT silently dropped (that
 * would lose source wording); it falls back to plain text (the exact
 * original substring) and the caller records a warning instead. */
export function textToInlines(text: string, warn: (message: string) => void): EditorialInline[] {
  const markdownSegments = splitMarkdownLinks(text);
  const urlSegments = markdownSegments.flatMap((segment) =>
    segment.kind === "link" ? [segment] : splitBareUrls(segment.text),
  );
  const allSegments = urlSegments.flatMap((segment) =>
    segment.kind === "link" ? [segment] : splitBareEmails(segment.text),
  );
  const inlines: EditorialInline[] = [];
  for (const segment of allSegments) {
    if (segment.kind === "text") {
      if (segment.text) inlines.push({ type: "text", text: segment.text });
      continue;
    }
    if (isDocumentLinkUrl(segment.href)) {
      inlines.push({
        type: "link",
        href: segment.href,
        children: [{ type: "text", text: segment.label }],
      });
    } else {
      warn(`Link "${segment.href}" is not an allowed document link URL — kept as plain text.`);
      inlines.push({ type: "text", text: segment.raw });
    }
  }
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
  // FIX 3: strong-wrapping uses ONLY the existing canonical "strong" inline
  // node — the whole paragraph/list-item's inline content becomes the sole
  // child of one strong node, never a second document model or per-word
  // bolding.
  const strongWrap = (inlines: EditorialInline[]): EditorialInline[] => [
    { type: "strong", children: inlines },
  ];
  const blocks: EditorialBlockV2[] = bodyBlocks.map((block) => {
    if (block.kind === "heading")
      return { type: "heading", level: 2, content: textToInlines(block.text, warn) };
    if (block.kind === "bullet-list")
      return {
        type: "unordered-list",
        items: block.items.map((item) => {
          const inlines = textToInlines(item, warn);
          return block.strong ? strongWrap(inlines) : inlines;
        }),
      };
    const inlines = textToInlines(block.text, warn);
    return { type: "paragraph", content: block.strong ? strongWrap(inlines) : inlines };
  });
  const document: EditorialDocument = { version: 2, blocks };
  const result = editorialDocumentSchema.safeParse(document);
  if (!result.success)
    throw new Error(
      `Built EditorialDocument failed validation: ${result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
    );
  return result.data;
}
