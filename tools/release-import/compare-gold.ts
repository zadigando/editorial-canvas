import type { EditorialDocument } from "../../src/content/domain/document.ts";

/**
 * The minimal semantic shape of the manually-entered gold-standard Release
 * needed for comparison — never the raw DB row (content UUID, revision UUID,
 * timestamps, optimistic version and publication event IDs are explicitly
 * excluded, per the task's "ignore operational fields" rule). Populated from
 * a one-off, human-run, read-only D1 SELECT — this module has no D1/network
 * dependency of its own, so the tooling stays a pure, isolated, side-effect-
 * free CLI regardless of whether that export is available.
 */
export type GoldStandardActual = {
  title: string;
  summary: string;
  bodyParagraphTexts: string[];
  bodyHeadingTexts: string[];
  bodyListItemTexts: string[][];
  byline: { kind: "person" | "institution"; name: string } | { kind: "none" } | null;
  hasCover: boolean;
  hasInlineMedia: boolean;
  organizationRefCount: number;
  taxonomyRefCount: number;
};

export type GoldStandardComparison = {
  performed: boolean;
  reason: string;
  diff?: string[];
};

function extractText(document: EditorialDocument) {
  const paragraphs: string[] = [];
  const headings: string[] = [];
  const lists: string[][] = [];
  const flatten = (inlines: { type: string; text?: string; children?: unknown[] }[]): string =>
    inlines
      .map((node) =>
        node.type === "text"
          ? (node.text ?? "")
          : node.type === "line-break"
            ? "\n"
            : flatten((node.children ?? []) as typeof inlines),
      )
      .join("");
  for (const block of document.blocks) {
    if (block.type === "paragraph") paragraphs.push(flatten(block.content));
    else if (block.type === "heading") headings.push(flatten(block.content));
    else if (block.type === "unordered-list" || block.type === "ordered-list")
      lists.push(block.items.map((item) => flatten(item)));
  }
  return { paragraphs, headings, lists };
}

/**
 * Structural/semantic diff only — never a byte-for-byte DB row comparison.
 * When `actual` is null (no D1 export available), returns performed:false
 * with an explicit reason rather than fabricating a passing or failing
 * comparison. Never itself upgrades a status to READY; build-plan.ts's own
 * status computation is independent of this result.
 */
export function compareToGoldStandard(
  predictedDocument: EditorialDocument | null,
  predictedSummary: string,
  actual: GoldStandardActual | null,
): GoldStandardComparison {
  if (!actual)
    return {
      performed: false,
      reason:
        "No gold-standard export supplied (read-only D1 access to the client-review CMS was unavailable in this environment) — comparison not attempted.",
    };
  if (!predictedDocument)
    return {
      performed: false,
      reason: "Predicted EditorialDocument failed to build — see item errors.",
    };
  const diff: string[] = [];
  const predicted = extractText(predictedDocument);
  if (predictedSummary !== actual.summary)
    diff.push(`summary: predicted "${predictedSummary}" vs actual "${actual.summary}"`);
  if (JSON.stringify(predicted.paragraphs) !== JSON.stringify(actual.bodyParagraphTexts))
    diff.push(
      `body paragraphs differ: predicted ${predicted.paragraphs.length} vs actual ${actual.bodyParagraphTexts.length}`,
    );
  if (JSON.stringify(predicted.headings) !== JSON.stringify(actual.bodyHeadingTexts))
    diff.push(
      `body headings differ: predicted ${predicted.headings.length} vs actual ${actual.bodyHeadingTexts.length}`,
    );
  if (JSON.stringify(predicted.lists) !== JSON.stringify(actual.bodyListItemTexts))
    diff.push(
      `body lists differ: predicted ${predicted.lists.length} vs actual ${actual.bodyListItemTexts.length}`,
    );
  return { performed: true, reason: "Compared against the supplied gold-standard export.", diff };
}
