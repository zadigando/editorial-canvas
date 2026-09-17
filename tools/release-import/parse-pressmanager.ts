import { isDocumentLinkUrl } from "../../src/content/domain/document-urls.ts";
import { pressManagerImageUrls, suspiciousImageHostWarnings } from "./source.ts";

/** Wire-format tokens seen across the batch: ZF uses PRESSE-INFORMATION +
 * PRESS RELEASE (two lines); Librelato uses IMPRENSA; Foton/Atacama omit a
 * preamble token entirely. All three recognized names are stripped as
 * boilerplate — never rendered as body content. */
const PREAMBLE_TOKENS = new Set(["presse-information", "press release", "imprensa"]);
const DATE_LINE = /^\d{2}\/\d{2}\/\d{4}$/;
const CONTACTS_MARKER = /^contatos?\s+de\s+imprensa:?$/i;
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
  | { kind: "paragraph"; text: string }
  | { kind: "bullet-list"; items: string[] };

export type ParsedRelease = {
  preambleTokensFound: string[];
  dateLineFound: string | null;
  titleEchoRemoved: boolean;
  bodyBlocks: ParsedBodyBlock[];
  pressContactLines: string[];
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
  const pressContactLines: string[] = [];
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
    if (CONTACTS_MARKER.test(block)) {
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
      case "contacts":
        pressContactLines.push(block);
        break;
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

  // Body prose -> paragraph blocks, with a deck-bullet list first when
  // present. Every body-prose block stays a paragraph — see
  // isHeadingCandidateSignal's doc comment for why heading auto-promotion
  // is disabled until a real pattern is gold-standard confirmed; a
  // candidate line only ever earns a warning, never a structural change.
  const bodyBlocks: ParsedBodyBlock[] = [];
  if (deckBulletItems.length) bodyBlocks.push({ kind: "bullet-list", items: deckBulletItems });
  for (let index = 0; index < bodyProse.length; index++) {
    const block = bodyProse[index]!;
    const hasMoreAfter = index < bodyProse.length - 1;
    if (isHeadingCandidateSignal(block, hasMoreAfter))
      warnings.push(
        `Unconfirmed heading candidate kept as paragraph (no gold-standard-proven heading pattern yet): "${block.slice(0, 60)}..."`,
      );
    bodyBlocks.push({ kind: "paragraph", text: block });
  }

  // Related images: authoritative URL list from source.ts's proven
  // extractor; description/credit attached best-effort from the 3-line
  // (description, credit, download-link) grouping seen in every sample —
  // never fabricated when the grouping doesn't line up cleanly.
  const authoritativeUrls = pressManagerImageUrls(body);
  const relatedImages: ParsedImageGroup[] = [];
  let urlCursor = 0;
  for (let index = 0; index < imagesRawBlocks.length; index++) {
    const block = imagesRawBlocks[index]!;
    const linkMatch = DOWNLOAD_LINK.exec(block);
    if (!linkMatch) continue;
    const url = linkMatch[1]!;
    const description = index >= 2 ? (imagesRawBlocks[index - 2] ?? null) : null;
    const credit = index >= 1 ? (imagesRawBlocks[index - 1] ?? null) : null;
    relatedImages.push({
      order: relatedImages.length + 1,
      url,
      description: description && description !== url ? description : null,
      credit: credit && DOWNLOAD_LINK.test(credit) ? null : credit,
    });
    urlCursor++;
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
    preambleTokensFound,
    dateLineFound,
    titleEchoRemoved,
    bodyBlocks,
    pressContactLines,
    companyBoilerplate,
    relatedImages,
    footerLines,
    unsubscribeUrl,
    warnings,
  };
}
