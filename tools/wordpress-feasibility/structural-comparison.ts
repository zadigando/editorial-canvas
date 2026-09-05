import type { BodyFeatureRow } from "../wordpress-inventory/contracts.ts";
import type { BodyNormalizationResult } from "../wordpress-probe/normalize-body.ts";
import type { StructuralObservation } from "./contracts.ts";

function countBlocks(result: BodyNormalizationResult, type: string): number {
  return (result.document?.blocks ?? []).filter((block) => block.type === type).length;
}

function countCode(result: BodyNormalizationResult, code: string): number {
  return result.diagnostics.filter((diagnostic) => diagnostic.code === code).length;
}

/**
 * `normalizedCount` is `null` wherever the closed EditorialDocument block
 * grammar (src/content/domain/document.ts) has no representable block for
 * that category — a type-system fact, not an inference. Diagnostic counts
 * come only from the existing normalizer's own diagnostics; no new severity
 * or interpretation is invented (task §17/§19).
 */
export function compareTables(
  source: BodyFeatureRow,
  _result: BodyNormalizationResult,
): StructuralObservation {
  return {
    category: "tables",
    sourceCount: source.tables,
    normalizedCount: null,
    observation:
      "EditorialDocument has no table block type; every source table is withheld via UNSUPPORTED_STRUCTURE (error).",
  };
}

export function compareEmbeds(
  source: BodyFeatureRow,
  result: BodyNormalizationResult,
): StructuralObservation {
  const normalizedYoutube = countBlocks(result, "embed");
  const withheld = countCode(result, "EMBED_WITHHELD");
  return {
    category: "embeds",
    sourceCount: source.embeds,
    normalizedCount: normalizedYoutube,
    observation:
      `Source iframe/embed/object/video/audio count: ${source.embeds} ` +
      `(of which ${source.youtubeEmbeds} recognized as YouTube by inventory). ` +
      `Normalized: ${normalizedYoutube} youtube embed block(s) represented, ` +
      `${withheld} EMBED_WITHHELD diagnostic(s) for unrecognized/active embeds.`,
  };
}

export function compareShortcodes(
  source: BodyFeatureRow,
  result: BodyNormalizationResult,
): StructuralObservation {
  const reviewed = countCode(result, "SHORTCODE_REVIEW");
  return {
    category: "shortcodes",
    sourceCount: source.recognizedShortcodes,
    normalizedCount: null,
    observation:
      `Shortcodes are never executed or removed — retained as literal text. ` +
      `${reviewed} SHORTCODE_REVIEW diagnostic(s) (retained, for review).`,
  };
}

export function compareInlineStyles(
  source: BodyFeatureRow,
  result: BodyNormalizationResult,
): StructuralObservation {
  const legacyDimensions = countCode(result, "LEGACY_DIMENSIONS");
  return {
    category: "inlineStyles",
    sourceCount: source.inlineStyles,
    normalizedCount: null,
    observation:
      `No style field exists anywhere in the EditorialDocument grammar. Non-image ` +
      `inline styles are dropped silently with no diagnostic. ${legacyDimensions} ` +
      `LEGACY_DIMENSIONS diagnostic(s) (image-only, evidence-only, not blocking).`,
  };
}

export function compareUnusualTags(
  source: BodyFeatureRow,
  result: BodyNormalizationResult,
): StructuralObservation {
  const unwrapped = countCode(result, "INLINE_UNWRAPPED");
  return {
    category: "unusualTags",
    sourceCount: source.unusualTags.length,
    normalizedCount: null,
    observation:
      `Most unusual/unknown tags reached directly are unwrapped via the generic wrapper ` +
      `path (child content retained, tag identity discarded) — ${unwrapped} ` +
      `INLINE_UNWRAPPED diagnostic(s). A tag inside an already-withheld subtree (e.g. ` +
      `table descendants such as tbody/tr/td when the enclosing table is withheld) is ` +
      `not independently preserved through INLINE_UNWRAPPED.`,
  };
}

export function comparePageMarkers(
  source: BodyFeatureRow,
  result: BodyNormalizationResult,
): StructuralObservation {
  const retained = countCode(result, "PAGE_ARTIFACT");
  return {
    category: "pageMarkers",
    sourceCount: source.pageMarkers,
    normalizedCount: null,
    observation:
      `Page N/M markers are retained as plain text, never withheld. ` +
      `${retained} PAGE_ARTIFACT diagnostic(s) (retained).`,
  };
}

export function compareHeadings(
  source: BodyFeatureRow,
  result: BodyNormalizationResult,
): StructuralObservation {
  const normalized = countBlocks(result, "heading");
  const h1Normalized = countCode(result, "HEADING_LEVEL");
  return {
    category: "headings",
    sourceCount: source.headings,
    normalizedCount: normalized,
    observation: `${h1Normalized} HEADING_LEVEL diagnostic(s) for H1→H2 normalization (info).`,
  };
}

export function compareLists(
  source: BodyFeatureRow,
  result: BodyNormalizationResult,
): StructuralObservation {
  const normalized = countBlocks(result, "unordered-list") + countBlocks(result, "ordered-list");
  const withheld = countCode(result, "LIST_STRUCTURE");
  return {
    category: "lists",
    sourceCount: source.lists,
    normalizedCount: normalized,
    observation:
      `${withheld} LIST_STRUCTURE diagnostic(s) (error, withheld) for reversed ordering, ` +
      `a non-safe-integer start, an explicit per-item value, or non-item list content — ` +
      `a valid numeric start (e.g. start="5") is represented normally and is not itself ` +
      `a withholding trigger.`,
  };
}

export function compareInlineImages(
  source: BodyFeatureRow,
  result: BodyNormalizationResult,
): StructuralObservation {
  const normalized = countBlocks(result, "image");
  const unresolved = countCode(result, "MEDIA_UNRESOLVED");
  const altMissing = countCode(result, "MEDIA_ALT_MISSING");
  const http = countCode(result, "MEDIA_HTTP");
  const legacyDimensions = countCode(result, "LEGACY_DIMENSIONS");
  return {
    category: "inlineImages",
    sourceCount: source.images,
    normalizedCount: normalized,
    observation:
      `MEDIA_UNRESOLVED: ${unresolved}, MEDIA_ALT_MISSING: ${altMissing}, ` +
      `MEDIA_HTTP: ${http}, LEGACY_DIMENSIONS: ${legacyDimensions}. Counts only — ` +
      `no alt inference, no reuse-rights inference.`,
  };
}

export function buildStructuralComparison(
  source: BodyFeatureRow,
  result: BodyNormalizationResult,
): StructuralObservation[] {
  return [
    compareHeadings(source, result),
    compareLists(source, result),
    compareInlineImages(source, result),
    compareTables(source, result),
    compareEmbeds(source, result),
    compareShortcodes(source, result),
    compareInlineStyles(source, result),
    compareUnusualTags(source, result),
    comparePageMarkers(source, result),
  ];
}
