import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type {
  FeasibilityRequestLogEntry,
  FeasibilityResultRow,
  FeasibilitySummary,
  SampleSelectionEntry,
} from "./contracts.ts";
import { renderFeasibilityReport } from "./report.ts";

// Duplicated locally rather than importing from wordpress-inventory/output.ts,
// whose csv()/csvValue() are module-private (not exported) — keeps the diff
// scoped to this tool only. Behavior is identical to the Slice 12 convention.
function csvValue(value: unknown): string {
  const text = Array.isArray(value) ? value.join("|") : value === null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function csv<T extends object>(rows: readonly T[], columns: readonly (keyof T)[]): string {
  return [
    columns.join(","),
    ...rows.map((row) => columns.map((column) => csvValue(row[column])).join(",")),
    "",
  ].join("\n");
}

type FlatFeasibilityRow = {
  postId: number;
  slug: string;
  publishedAt: string;
  selectedForCohorts: string[];
  sourceConsistencyStatus: string;
  normalizationOutcome: string;
  normalizedBlockCount: number;
  normalizedBlockTypes: string[];
  diagnosticCodes: string[];
  withheldContentCount: number;
  normalizedMediaReferenceCount: number;
  documentValid: boolean;
  sourceHeadings: number;
  sourceParagraphs: number;
  sourceLists: number;
  sourceBlockquotes: number;
  sourceTables: number;
  sourceImages: number;
  sourceIframes: number;
  sourceEmbeds: number;
  sourceYoutubeEmbeds: number;
  sourceVimeoEmbeds: number;
  sourceRecognizedShortcodes: number;
  sourceBracketConstructs: number;
  sourceInlineStyles: number;
  sourceActiveMarkup: number;
  sourcePageMarkers: number;
  sourceGutenbergComments: number;
  sourceUnusualTags: string[];
  sourceSimpleStructure: boolean;
};

function flattenResultRow(row: FeasibilityResultRow): FlatFeasibilityRow {
  const f = row.inventorySourceFeatures;
  return {
    postId: row.postId,
    slug: row.slug,
    publishedAt: row.publishedAt,
    selectedForCohorts: row.selectedForCohorts,
    sourceConsistencyStatus: row.sourceConsistencyStatus,
    normalizationOutcome: row.normalizationOutcome,
    normalizedBlockCount: row.normalizedBlockCount,
    normalizedBlockTypes: row.normalizedBlockTypes,
    diagnosticCodes: row.diagnosticCodes,
    withheldContentCount: row.withheldContentCount,
    normalizedMediaReferenceCount: row.normalizedMediaReferenceCount,
    documentValid: row.documentValid,
    sourceHeadings: f.headings,
    sourceParagraphs: f.paragraphs,
    sourceLists: f.lists,
    sourceBlockquotes: f.blockquotes,
    sourceTables: f.tables,
    sourceImages: f.images,
    sourceIframes: f.iframes,
    sourceEmbeds: f.embeds,
    sourceYoutubeEmbeds: f.youtubeEmbeds,
    sourceVimeoEmbeds: f.vimeoEmbeds,
    sourceRecognizedShortcodes: f.recognizedShortcodes,
    sourceBracketConstructs: f.bracketConstructs,
    sourceInlineStyles: f.inlineStyles,
    sourceActiveMarkup: f.activeMarkup,
    sourcePageMarkers: f.pageMarkers,
    sourceGutenbergComments: f.gutenbergComments,
    sourceUnusualTags: f.unusualTags,
    sourceSimpleStructure: f.simpleStructure,
  };
}

const FLAT_RESULT_COLUMNS: readonly (keyof FlatFeasibilityRow)[] = [
  "postId",
  "slug",
  "publishedAt",
  "selectedForCohorts",
  "sourceConsistencyStatus",
  "normalizationOutcome",
  "normalizedBlockCount",
  "normalizedBlockTypes",
  "diagnosticCodes",
  "withheldContentCount",
  "normalizedMediaReferenceCount",
  "documentValid",
  "sourceHeadings",
  "sourceParagraphs",
  "sourceLists",
  "sourceBlockquotes",
  "sourceTables",
  "sourceImages",
  "sourceIframes",
  "sourceEmbeds",
  "sourceYoutubeEmbeds",
  "sourceVimeoEmbeds",
  "sourceRecognizedShortcodes",
  "sourceBracketConstructs",
  "sourceInlineStyles",
  "sourceActiveMarkup",
  "sourcePageMarkers",
  "sourceGutenbergComments",
  "sourceUnusualTags",
  "sourceSimpleStructure",
];

/**
 * Writes derived local artifacts only — never raw HTML, never full article
 * prose, never full WordPress API response bodies (task §22).
 */
export async function writeFeasibilityArtifacts(
  input: {
    sampleSelection: SampleSelectionEntry[];
    results: FeasibilityResultRow[];
    summary: FeasibilitySummary;
    requests: FeasibilityRequestLogEntry[];
  },
  directory: string,
): Promise<string> {
  const output = resolve(directory);
  await mkdir(output, { recursive: true });
  await Promise.all([
    writeFile(
      resolve(output, "sample-selection.json"),
      JSON.stringify(input.sampleSelection, null, 2) + "\n",
    ),
    writeFile(
      resolve(output, "feasibility-results.json"),
      JSON.stringify(input.results, null, 2) + "\n",
    ),
    writeFile(
      resolve(output, "feasibility-results.csv"),
      csv(input.results.map(flattenResultRow), FLAT_RESULT_COLUMNS),
    ),
    writeFile(resolve(output, "request-log.json"), JSON.stringify(input.requests, null, 2) + "\n"),
    writeFile(
      resolve(output, "LEGACY_MIGRATION_FEASIBILITY.generated.md"),
      renderFeasibilityReport({
        summary: input.summary,
        sampleSelection: input.sampleSelection,
        results: input.results,
      }),
    ),
  ]);
  return output;
}
