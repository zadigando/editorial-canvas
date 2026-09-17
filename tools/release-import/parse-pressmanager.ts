import { isDocumentLinkUrl } from "../../src/content/domain/document-urls.ts";
import { pressManagerImageUrls, suspiciousImageHostWarnings } from "./source.ts";

/** Wire-format tokens seen across the batch: ZF uses PRESSE-INFORMATION +
 * PRESS RELEASE (two lines); Librelato uses IMPRENSA; Foton/Atacama omit a
 * preamble token entirely. All three recognized names are stripped as
 * boilerplate — never rendered as body content. */
const PREAMBLE_TOKENS = new Set(["presse-information", "press release", "imprensa"]);
const DATE_LINE = /^\d{2}\/\d{2}\/\d{4}$/;
/** Line-level (not whole-block) marker — matches the marker whether it is
 * its own blank-line-separated block (most ZF messages) or the first line of
 * a block whose remaining lines are single-newline-separated contact rows
 * (e.g. sequence 17's compact shape) — see the contact-section handling in
 * the main loop below. Covers all 4 variants seen in the batch: singular/
 * plural "contato(s)" x "de imprensa"/"com a imprensa", optional colon. */
const CONTACTS_MARKER_LINE = /^contatos?\s+(?:de|com\s+a)\s+imprensa:?$/i;
/** A retained contact row that is a phone number, with or without a "Tel:"
 * label — never itself turned into a link (see Fix 4/classifyContactLine). */
const PHONE_LINE = /^(?:tel\.?:?\s*)?\+?\d[\d\s()-]{5,}$/i;
const IMAGES_MARKER = /^imagens\s+relacionadas$/i;
const SOBRE_MARKER = /^sobre\s+/i;
const DOWNLOAD_LINK = /\[baixar em alta resolu[cç][aã]o\]\((https?:\/\/[^)\s]+)\)/i;
const UNSUBSCRIBE_LINK = /\[cancele aqui sua inscri[cç][aã]o\]\((https?:\/\/[^)\s]+)\)/i;

export type ParsedImageGroup = {
  order: number;
  url: string;
  description: string | null;
  credit: string | null;
};

export type ParsedBodyBlock =
  | { kind: "heading"; text: string }
  | { kind: "paragraph"; text: string; strong?: boolean }
  | { kind: "bullet-list"; items: string[]; strong?: boolean };

/** A single retained press-contact row, classified so build-plan.ts/
 * build-document.ts can apply Fix 1's formatting rules without re-parsing
 * text. "marker"/"company" rows render as bold paragraphs; "person" rows
 * render as plain paragraphs with any bare email linked as mailto: (see
 * textToInlines in build-document.ts); "phone" rows render as plain,
 * unlinked paragraphs. Classification never rewrites the row's own text. */
export type ContactRow =
  | { kind: "marker"; text: string }
  | { kind: "company"; text: string }
  | { kind: "person"; text: string }
  | { kind: "phone"; text: string };

/** Explicit, machine-readable wire-template classification (Fix 5) — derived
 * only from the recognized leading preamble token(s), never from title/body
 * content, so company identity is never inferred from wording. Only
 * "zf-wire" has a manually-entered gold standard in this batch (sequence 1);
 * "imprensa-wire" and "bare" stay unvalidated template families (see
 * TemplateMappingState in compare-gold.ts) until a future gold standard
 * confirms one of them too. */
export type SourceTemplate = "zf-wire" | "imprensa-wire" | "bare";

export function classifyTemplate(preambleTokensFound: readonly string[]): SourceTemplate {
  const normalized = preambleTokensFound.map(normalizeForCompare);
  if (normalized.includes("presse-information") || normalized.includes("press release"))
    return "zf-wire";
  if (normalized.includes("imprensa")) return "imprensa-wire";
  return "bare";
}

/** Classifies one already-marker-stripped contact line. Order matters: an
 * "@" is definitive for a person/email row even if it also happens to
 * contain digits; a phone row never contains "@". Everything else short
 * that reaches here is a bare company label ("ZF", "MM Editorial"). Never
 * alters the line's text. */
function classifyContactLine(text: string): ContactRow {
  if (text.includes("@")) return { kind: "person", text };
  if (PHONE_LINE.test(text)) return { kind: "phone", text };
  return { kind: "company", text };
}

export type ParsedRelease = {
  template: SourceTemplate;
  preambleTokensFound: string[];
  dateLineFound: string | null;
  titleEchoRemoved: boolean;
  bodyBlocks: ParsedBodyBlock[];
  pressContactRows: ContactRow[];
  companyBoilerplate: { heading: string; paragraphs: string[] }[];
  relatedImages: ParsedImageGroup[];
  footerLines: string[];
  unsubscribeUrl: string | null;
  warnings: string[];
};

const normalizeForCompare = (text: string) =>
  text
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[""]/g, '"')
    .replace(/['']/g, "'")
    .toLocaleLowerCase("pt-BR");

/** Conservative "is this a real sentence" check used to decide when a
 * company-boilerplate ("Sobre X") section has ended and footer content
 * begins — never used to decide anything about body prose itself. */
function looksLikeProse(block: string): boolean {
  if (block.length <= 60) return false;
  if (/^https?:\/\//i.test(block)) return false;
  if (/^\[[^\]]+\]\(https?:\/\/[^)]+\)$/.test(block)) return false;
  return /[.!?][""')]?$/.test(block.trim());
}

/**
 * Heading-candidate SIGNAL only — never a promotion decision. Review of the
 * real batch showed this shape (short, punctuation-free, more content
 * after) is far too common in ordinary prose fragments (datelines,
 * fragments split by the source's own line breaks) to safely auto-promote
 * to a real H2 without a confirmed gold-standard pattern behind it. Per
 * "prefer paragraph + warning over inventing structure": every block stays
 * `kind: "paragraph"` in the actual output (see the loop below) — this
 * function only decides whether a warning is worth emitting for human/gold
 * review. Structure detection can be safely re-enabled once a real pattern
 * is proven against the gold standard (see compare-gold.ts).
 */
function isHeadingCandidateSignal(block: string, hasMoreBodyAfter: boolean): boolean {
  if (!hasMoreBodyAfter) return false;
  if (block.length > 90) return false;
  if (/[.!?:;,]$/.test(block)) return false;
  if (/https?:\/\//i.test(block)) return false;
  if (block.includes("\n")) return false;
  return true;
}

export function parsePressRelease(body: string, canonicalTitle: string): ParsedRelease {
  const warnings: string[] = [...suspiciousImageHostWarnings(body)];
  const rawBlocks = body
    .split(/\n\s*\n+/)
    .map((block) => block.trim())
    .filter(Boolean);

  let i = 0;
  const preambleTokensFound: string[] = [];
  while (i < rawBlocks.length && PREAMBLE_TOKENS.has(normalizeForCompare(rawBlocks[i]!))) {
    preambleTokensFound.push(rawBlocks[i]!);
    i++;
  }

  let dateLineFound: string | null = null;
  if (i < rawBlocks.length && DATE_LINE.test(rawBlocks[i]!)) {
    dateLineFound = rawBlocks[i]!;
    i++;
  }

  let titleEchoRemoved = false;
  if (
    i < rawBlocks.length &&
    normalizeForCompare(rawBlocks[i]!) === normalizeForCompare(canonicalTitle)
  ) {
    titleEchoRemoved = true;
    i++;
  } else {
    warnings.push(
      "Title is not echoed as the first content line after the wire preamble — kept subject/title-derivation as-is, nothing stripped or guessed.",
    );
  }

  const deckBulletItems: string[] = [];
  while (i < rawBlocks.length && /^-\s+/.test(rawBlocks[i]!)) {
    deckBulletItems.push(rawBlocks[i]!.replace(/^-\s+/, "").trim());
    i++;
  }

  type Mode = "body" | "contacts" | "images" | "boilerplate" | "footer";
  let mode: Mode = "body";
  const bodyProse: string[] = [];
  const pressContactRows: ContactRow[] = [];
  const companyBoilerplate: { heading: string; paragraphs: string[] }[] = [];
  let currentBoilerplate: { heading: string; paragraphs: string[] } | null = null;
  const imagesRawBlocks: string[] = [];
  const footerLines: string[] = [];
  let unsubscribeUrl: string | null = null;

  for (; i < rawBlocks.length; i++) {
    const block = rawBlocks[i]!;

    const unsubMatch = UNSUBSCRIBE_LINK.exec(block);
    if (unsubMatch) {
      unsubscribeUrl = unsubMatch[1]!;
      mode = "footer";
      continue;
    }
    // A contact section can appear either as one marker per blank-line-
    // separated block, with each subsequent fact its own block (most ZF
    // messages — handled by the "contacts" case below, one block per
    // iteration), or as a single block whose marker is the first line and
    // every following fact is single-newline-separated within THAT SAME
    // block (sequence 17's compact shape). Splitting this block by single
    // newlines first, unconditionally, handles both shapes with one path.
    const firstLine = block.split("\n")[0]!.trim();
    if (CONTACTS_MARKER_LINE.test(firstLine)) {
      pressContactRows.push({ kind: "marker", text: firstLine });
      const embeddedLines = block
        .split("\n")
        .slice(1)
        .map((line) => line.trim())
        .filter(Boolean);
      for (const line of embeddedLines) pressContactRows.push(classifyContactLine(line));
      mode = "contacts";
      continue;
    }
    if (IMAGES_MARKER.test(block)) {
      mode = "images";
      continue;
    }
    if (SOBRE_MARKER.test(block) && block.length < 80 && !block.includes(".")) {
      mode = "boilerplate";
      currentBoilerplate = { heading: block, paragraphs: [] };
      companyBoilerplate.push(currentBoilerplate);
      continue;
    }

    if (mode === "boilerplate" && !looksLikeProse(block)) mode = "footer";

    switch (mode) {
      case "body":
        bodyProse.push(block);
        break;
      case "contacts": {
        // Almost always a single already-separated line by this point
        // (double-newline shape); splitting on "\n" here too keeps this
        // path correct even if a later block in a future template embeds
        // more than one contact row without a blank line between them.
        const lines = block
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean);
        for (const line of lines) pressContactRows.push(classifyContactLine(line));
        break;
      }
      case "images":
        imagesRawBlocks.push(block);
        break;
      case "boilerplate":
        currentBoilerplate?.paragraphs.push(block);
        break;
      case "footer":
        footerLines.push(block);
        break;
    }
  }

  const template = classifyTemplate(preambleTokensFound);

  // Body prose -> paragraph blocks, with a deck-bullet list first when
  // present. Every body-prose block stays a paragraph — see
  // isHeadingCandidateSignal's doc comment for why heading auto-promotion
  // is disabled until a real pattern is gold-standard confirmed; a
  // candidate line only ever earns a warning, never a structural change.
  //
  // For the gold-confirmed "zf-wire" template only (never generalized to
  // imprensa-wire/bare — see classifyTemplate/SourceTemplate above), three
  // additional formatting facts are now deterministic, proven against the
  // manually-entered gold standard: the deck bullets and the first ("lede")
  // paragraph are entirely bold, and the two heading-shaped lines that
  // isHeadingCandidateSignal already detects stay paragraph blocks (never
  // promoted to a heading block) but are also entirely bold.
  const bodyBlocks: ParsedBodyBlock[] = [];
  if (deckBulletItems.length)
    bodyBlocks.push({
      kind: "bullet-list",
      items: deckBulletItems,
      strong: template === "zf-wire",
    });
  for (let index = 0; index < bodyProse.length; index++) {
    const block = bodyProse[index]!;
    const hasMoreAfter = index < bodyProse.length - 1;
    const isHeadingCandidate = isHeadingCandidateSignal(block, hasMoreAfter);
    if (isHeadingCandidate && template !== "zf-wire")
      warnings.push(
        `Unconfirmed heading candidate kept as paragraph (no gold-standard-proven heading pattern yet): "${block.slice(0, 60)}..."`,
      );
    const isZfLede = template === "zf-wire" && index === 0;
    const isZfHeadingLine = template === "zf-wire" && isHeadingCandidate;
    bodyBlocks.push({ kind: "paragraph", text: block, strong: isZfLede || isZfHeadingLine });
  }

  // Press-contact section — FIX 1: contacts are retained body content, never
  // excluded. Marker/company-label rows are bold paragraphs; person rows
  // stay plain (their bare email becomes a mailto: link — see
  // textToInlines in build-document.ts); phone rows stay plain, unlinked
  // text. Appended after body prose, matching the gold standard's block
  // order (contacts come after the article body, before the excluded
  // "Sobre ..." boilerplate).
  for (const row of pressContactRows)
    bodyBlocks.push({
      kind: "paragraph",
      text: row.text,
      strong: row.kind === "marker" || row.kind === "company",
    });

  // Related images: authoritative URL list from source.ts's proven
  // extractor; description/credit attached from each image's OWN metadata
  // group, grouped PER-IMAGE (reset at every download link) rather than by
  // a single flat running index across the whole "Imagens relacionadas"
  // section — a flat index silently misassigns description<->credit (or
  // loses the description entirely) the moment any one image's line count
  // differs from its siblings'. Two evidenced source shapes are
  // recognized: 3-line (description, credit, link) and 2-line (description,
  // link — credit is never fabricated for this shape). Anything else (zero
  // or more than two lines of metadata before the link) is left with both
  // fields null rather than guessed — never a fragile generalization beyond
  // these two shapes.
  const authoritativeUrls = pressManagerImageUrls(body);
  const relatedImages: ParsedImageGroup[] = [];
  let urlCursor = 0;
  let pendingMetadata: string[] = [];
  for (const block of imagesRawBlocks) {
    const linkMatch = DOWNLOAD_LINK.exec(block);
    if (!linkMatch) {
      pendingMetadata.push(block);
      continue;
    }
    const url = linkMatch[1]!;
    const [description, credit]: [string | null, string | null] =
      pendingMetadata.length === 2
        ? [pendingMetadata[0]!, pendingMetadata[1]!]
        : pendingMetadata.length === 1
          ? [pendingMetadata[0]!, null]
          : [null, null];
    relatedImages.push({
      order: relatedImages.length + 1,
      url,
      description: description && description !== url ? description : null,
      credit,
    });
    urlCursor++;
    pendingMetadata = [];
  }
  if (urlCursor !== authoritativeUrls.length)
    warnings.push(
      `Image description/credit grouping found ${urlCursor} image(s) but the authoritative URL scan found ${authoritativeUrls.length} — falling back to URL-only entries for the difference.`,
    );
  if (relatedImages.length < authoritativeUrls.length) {
    const groupedUrls = new Set(relatedImages.map((image) => image.url));
    for (const url of authoritativeUrls) {
      if (groupedUrls.has(url)) continue;
      relatedImages.push({ order: relatedImages.length + 1, url, description: null, credit: null });
    }
  }

  // Legitimate editorial hyperlinks inside body prose (e.g. a company site
  // link cited mid-paragraph) are left untouched as part of the paragraph
  // text — the document builder validates them through isDocumentLinkUrl
  // exactly like the hand-authored editor already does, never a bespoke
  // second URL policy.
  for (const block of bodyProse) {
    const linkMatches = block.matchAll(/\[[^\]]+\]\((https?:\/\/[^)\s]+)\)/g);
    for (const match of linkMatches) {
      if (!isDocumentLinkUrl(match[1]!))
        warnings.push(
          `Body paragraph contains a link that fails the document link-URL policy: ${match[1]}`,
        );
    }
  }

  return {
    template,
    preambleTokensFound,
    dateLineFound,
    titleEchoRemoved,
    bodyBlocks,
    pressContactRows,
    companyBoilerplate,
    relatedImages,
    footerLines,
    unsubscribeUrl,
    warnings,
  };
}
