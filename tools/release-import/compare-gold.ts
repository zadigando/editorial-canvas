import type {
  AnyEditorialBlock,
  EditorialDocument,
  EditorialInline,
} from "../../src/content/domain/document.ts";
import type { ParsedImageGroup, SourceTemplate } from "./parse-pressmanager.ts";

const normalizeForEvidenceCompare = (text: string) =>
  text.trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");

/**
 * The minimal semantic shape of the manually-entered gold-standard Release
 * needed for comparison — never the raw DB row (content UUID, revision UUID,
 * timestamps, optimistic version, media UUID/hash identity and publication
 * event IDs are explicitly excluded; only identity-independent semantic
 * facts are compared). Populated from a private, offline CMS snapshot (see
 * cms-snapshot.ts) — this module has no D1/network dependency of its own,
 * so the tooling stays a pure, isolated, side-effect-free CLI regardless of
 * whether that snapshot is available.
 */
export type GoldStandardActual = {
  title: string;
  summary: string;
  /** The full, real EditorialDocument — an ORDERED block sequence, not
   * three independent paragraph/heading/list arrays. A reordering of the
   * same blocks (paragraph → heading → paragraph vs heading → paragraph →
   * paragraph) is a real, detectable difference. */
  document: EditorialDocument;
  byline: { kind: "person" | "institution"; name: string } | { kind: "none" } | null;
  cover: {
    present: boolean;
    alt: string | null;
    sourceDimensions: { width: number; height: number } | null;
  };
  /** Count of native/legacy image blocks inline in the body — Phase 1 never
   * predicts any (it is image-PLAN only), so any actual count > 0 is always
   * reported as a gap, never silently ignored. */
  inlineMediaCount: number;
  organizationRefCount: number;
  taxonomyRefCount: number;
};

export type PredictedRelease = {
  title: string;
  summary: string;
  document: EditorialDocument | null;
};

export type GoldStandardComparison = {
  performed: boolean;
  reason: string;
  diff?: string[];
};

/** GOLD_CONFIRMED only when the comparison actually ran and found nothing
 * material; GOLD_BLOCKED when it could not run at all (no snapshot, no gold
 * match, or the predicted document itself failed to build) — the two are
 * never conflated, so a future candidate can never become READY merely
 * because comparison was skipped. */
export type MappingState = "GOLD_CONFIRMED" | "GOLD_REVIEW_REQUIRED" | "GOLD_BLOCKED";

export function deriveMappingState(comparison: GoldStandardComparison): MappingState {
  if (!comparison.performed) return "GOLD_BLOCKED";
  return comparison.diff && comparison.diff.length > 0 ? "GOLD_REVIEW_REQUIRED" : "GOLD_CONFIRMED";
}

/**
 * FIX 6: mapping readiness is per-template, not one single global state.
 * "zf-wire" is the only template with a manually-entered gold standard in
 * this batch (sequence 1) — it inherits the real comparison outcome above,
 * so it (and only it) can ever reach GOLD_CONFIRMED. "imprensa-wire" and
 * "bare" have no gold standard of their own at all — they are always
 * UNVALIDATED_TEMPLATE, a state distinct from GOLD_BLOCKED (which means "a
 * gold comparison exists for this template but could not run") precisely so
 * a future template's own gold confirmation is never accidentally implied
 * by ZF's. Never widened by a passing ZF comparison alone.
 */
export type TemplateMappingState =
  "GOLD_CONFIRMED" | "GOLD_REVIEW_REQUIRED" | "GOLD_BLOCKED" | "UNVALIDATED_TEMPLATE";
export type TemplateMappingStates = Record<SourceTemplate, TemplateMappingState>;

export function deriveTemplateMappingStates(
  zfWireComparison: GoldStandardComparison,
): TemplateMappingStates {
  return {
    "zf-wire": deriveMappingState(zfWireComparison),
    "imprensa-wire": "UNVALIDATED_TEMPLATE",
    bare: "UNVALIDATED_TEMPLATE",
  };
}

function normalizeInline(node: EditorialInline): unknown {
  if (node.type === "text") return { type: "text", text: node.text };
  if (node.type === "line-break") return { type: "line-break" };
  if (node.type === "link")
    return { type: "link", href: node.href, children: node.children.map(normalizeInline) };
  return { type: node.type, children: node.children.map(normalizeInline) };
}
const normalizeInlines = (nodes: readonly EditorialInline[]) => nodes.map(normalizeInline);

/** Normalizes one block to a plain, order-preserving, identity-free shape
 * for structural comparison. Returns null for an "image" block — those are
 * counted separately (inlineMediaCount) rather than compared inline, since
 * Phase 1 never predicts any image block at all. */
function normalizeBlock(block: AnyEditorialBlock): unknown {
  switch (block.type) {
    case "paragraph":
      return { type: "paragraph", content: normalizeInlines(block.content) };
    case "heading":
      return { type: "heading", level: block.level, content: normalizeInlines(block.content) };
    case "unordered-list":
      return { type: "unordered-list", items: block.items.map(normalizeInlines) };
    case "ordered-list":
      return { type: "ordered-list", start: block.start, items: block.items.map(normalizeInlines) };
    case "blockquote":
      return { type: "blockquote", paragraphs: block.paragraphs.map(normalizeInlines) };
    case "horizontal-rule":
      return { type: "horizontal-rule" };
    case "embed":
      return { type: "embed", provider: block.provider, resourceId: block.resourceId };
    case "image":
      return null;
  }
}

function normalizeDocumentBody(document: EditorialDocument): unknown[] {
  return document.blocks.map(normalizeBlock).filter((block) => block !== null);
}

function inlineImageCount(document: EditorialDocument): number {
  return document.blocks.filter((block) => block.type === "image").length;
}

/**
 * Structural/semantic diff only — never a byte-for-byte DB row comparison.
 * When `actual` is null (no CMS snapshot available), returns performed:false
 * with an explicit reason rather than fabricating a passing or failing
 * comparison. Never itself upgrades a status to READY; build-plan.ts's own
 * status computation applies deriveMappingState()'s result explicitly.
 *
 * Phase 1 never predicts a byline, cover, inline media or
 * Organization/taxonomy relation (all deliberately out of scope — see
 * organizationTaxonomyDecision in build-plan.ts), so the predicted side of
 * those fields is always the empty/none/zero case; any actual non-empty
 * value is a real, reportable gap, not a bug in the comparison.
 */
export function compareToGoldStandard(
  predicted: PredictedRelease,
  actual: GoldStandardActual | null,
): GoldStandardComparison {
  if (!actual)
    return {
      performed: false,
      reason:
        "No CMS snapshot supplied (see --cms-snapshot) — gold-standard comparison not attempted.",
    };
  if (!predicted.document)
    return {
      performed: false,
      reason: "Predicted EditorialDocument failed to build — see item errors.",
    };
  const diff: string[] = [];
  if (predicted.title !== actual.title)
    diff.push(`title: predicted "${predicted.title}" vs actual "${actual.title}"`);
  if (predicted.summary !== actual.summary)
    diff.push(`summary: predicted "${predicted.summary}" vs actual "${actual.summary}"`);
  if (predicted.document.version !== actual.document.version)
    diff.push(
      `document version: predicted ${predicted.document.version} vs actual ${actual.document.version}`,
    );
  const predictedBody = normalizeDocumentBody(predicted.document);
  const actualBody = normalizeDocumentBody(actual.document);
  if (JSON.stringify(predictedBody) !== JSON.stringify(actualBody))
    diff.push(
      `ordered body block sequence differs (predicted ${predictedBody.length} non-image block(s) vs actual ${actualBody.length}) — see documentBlockCount and re-inspect wording/structure/order`,
    );
  if (JSON.stringify(null) !== JSON.stringify(actual.byline))
    diff.push(`byline: predicted none vs actual ${JSON.stringify(actual.byline)}`);
  if (actual.cover.present)
    diff.push(
      `cover: predicted none vs actual present (alt: ${actual.cover.alt ?? "(no alt)"}) — Phase 1 never creates a cover`,
    );
  const actualInlineMedia = actual.inlineMediaCount || inlineImageCount(actual.document);
  if (actualInlineMedia > 0)
    diff.push(`inline media: predicted 0 vs actual ${actualInlineMedia} image block(s)`);
  if (actual.organizationRefCount > 0)
    diff.push(`organizationRefs: predicted 0 vs actual ${actual.organizationRefCount}`);
  if (actual.taxonomyRefCount > 0)
    diff.push(`taxonomyRefs: predicted 0 vs actual ${actual.taxonomyRefCount}`);
  return { performed: true, reason: "Compared against the supplied CMS snapshot.", diff };
}

export type CoverEvidence = { ruleConfirmed: boolean; evidenceNote: string };

/**
 * Never assumes "first PressManager image = cover" merely because a
 * Release has one. The ONLY way this rule is ever confirmed is if the gold
 * standard's actual cover alt text matches exactly one related image's
 * source description, AND that image is order #1. Any other outcome —
 * no cover, no matching description, a match on a later image — leaves the
 * rule unconfirmed, so build-plan.ts keeps cover selection REVIEW REQUIRED
 * for every candidate (including the gold item's own report).
 */
export function evaluateCoverEvidence(
  actual: GoldStandardActual | null,
  goldRelatedImages: readonly ParsedImageGroup[],
): CoverEvidence {
  if (!actual)
    return {
      ruleConfirmed: false,
      evidenceNote: "No CMS snapshot supplied — no cover evidence available.",
    };
  if (!actual.cover.present)
    return {
      ruleConfirmed: false,
      evidenceNote: "Gold-standard Release has no cover — cannot establish a cover-selection rule.",
    };
  if (!actual.cover.alt)
    return {
      ruleConfirmed: false,
      evidenceNote:
        "Gold-standard cover has no alt text to match against source image descriptions.",
    };
  const normalizedAlt = normalizeForEvidenceCompare(actual.cover.alt);
  const matches = goldRelatedImages.filter(
    (image) =>
      image.description && normalizeForEvidenceCompare(image.description) === normalizedAlt,
  );
  if (matches.length === 1 && matches[0]!.order === 1)
    return {
      ruleConfirmed: true,
      evidenceNote:
        'Gold-standard cover alt matches related image #1\'s source description exactly — "first image = cover" confirmed as a deterministic rule for this batch.',
    };
  if (matches.length === 1)
    return {
      ruleConfirmed: false,
      evidenceNote: `Gold-standard cover alt matches related image #${matches[0]!.order}'s description, not #1 — "first image = cover" is NOT a safe rule for this batch; cover selection stays REVIEW REQUIRED.`,
    };
  if (matches.length > 1)
    return {
      ruleConfirmed: false,
      evidenceNote:
        "Gold-standard cover alt matches more than one related image's description — cannot uniquely identify which source image was chosen; cover selection stays REVIEW REQUIRED.",
    };
  return {
    ruleConfirmed: false,
    evidenceNote:
      "Gold-standard cover alt does not match any related image's source description — cover selection stays REVIEW REQUIRED.",
  };
}
