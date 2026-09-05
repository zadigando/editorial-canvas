import type { BodyFeatureRow } from "../wordpress-inventory/contracts.ts";

export const FEASIBILITY_SCHEMA_VERSION = "mm-migration-feasibility/v1";

/** The Slice 12 material snapshot this feasibility sample is defined against. */
export const FEASIBILITY_APPROVED_SNAPSHOT_ID =
  "293ae1167c9d3091babdb85fbbb1154e52fba95d85caf381eee3b8e7642b8e2c";

/** Pure comparison so the CLI's material-integrity check is independently testable. */
export function isApprovedSnapshot(snapshotId: string): boolean {
  return snapshotId === FEASIBILITY_APPROVED_SNAPSHOT_ID;
}

export const FEASIBILITY_MAX_SAMPLE = 60;
export const FEASIBILITY_MAX_REQUESTS = 20;
export const FEASIBILITY_MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
export const FEASIBILITY_SOURCE_CONSISTENCY_MISMATCH_THRESHOLD = 0.1;

/** Known pilot posts (read-only cross-check only; not exported by wordpress-inventory). */
export const FEASIBILITY_PILOT_IDS = [16905, 16908, 16912] as const;

export type SampleCohort =
  | "pilot"
  | "pageMarker"
  | "recognizedShortcode"
  | "embed"
  | "table"
  | "inlineImage"
  | "inlineStyle"
  | "bracketConstruct"
  | "unusualTag"
  | "simpleStructureBaseline"
  | "noFeaturedMedia"
  | "chronologyFloor"
  | "chronologyCeiling";

export type StructuralCohort = Exclude<
  SampleCohort,
  "pilot" | "chronologyFloor" | "chronologyCeiling"
>;

/**
 * Sequential, budget-aware fill order (task §11). The first four cohorts are
 * "all X posts, up to N" — they do not exclude posts already selected by an
 * earlier step, so a pilot or earlier-cohort post can still consume one of
 * their slots (and picks up that cohort's label too). Cohorts whose spec
 * bullet reads "... not already selected" set `excludeAlreadySelected: true`.
 * `simpleStructureBaseline` carries no such wording in the spec and uses the
 * approved Slice 12 `simpleStructure` predicate exactly (it does not exclude
 * headings/lists/blockquotes/bracket constructs/Page N/M), so overlap with
 * earlier cohorts is expected and allowed, not excluded.
 */
export const FILL_ORDER: readonly {
  cohort: StructuralCohort;
  cap: number;
  excludeAlreadySelected: boolean;
}[] = [
  { cohort: "pageMarker", cap: 5, excludeAlreadySelected: false },
  { cohort: "recognizedShortcode", cap: 10, excludeAlreadySelected: false },
  { cohort: "embed", cap: 10, excludeAlreadySelected: false },
  { cohort: "table", cap: 20, excludeAlreadySelected: false },
  { cohort: "inlineImage", cap: 8, excludeAlreadySelected: true },
  { cohort: "inlineStyle", cap: 8, excludeAlreadySelected: true },
  { cohort: "bracketConstruct", cap: 6, excludeAlreadySelected: true },
  { cohort: "unusualTag", cap: 6, excludeAlreadySelected: true },
  { cohort: "simpleStructureBaseline", cap: 8, excludeAlreadySelected: false },
  { cohort: "noFeaturedMedia", cap: 4, excludeAlreadySelected: true },
];

/** Minimal per-post identity/feature row this tool needs from the loaded inventory. */
export type FeasibilityInventoryPostRow = {
  id: number;
  slug: string;
  publishedAt: string;
  modifiedAt: string;
  year: number;
  sourceUrl: string;
  featuredMediaId: number | null;
};

export type SampleSelectionEntry = {
  postId: number;
  slug: string;
  publishedAt: string;
  modifiedAt: string;
  year: number;
  sourceUrl: string;
  selectedForCohorts: SampleCohort[];
  cohortRanks: { cohort: SampleCohort; rank: string }[];
  inventoryBodyFeatures: BodyFeatureRow;
  inventorySnapshotId: string;
};

export type FeasibilityOutcome =
  | "NORMALIZED_CLEAN"
  | "NORMALIZED_WITH_REVIEW"
  | "CONTENT_WITHHELD"
  | "NORMALIZATION_FAILED"
  | "SOURCE_CHANGED";

export type SourceConsistencyStatus = "consistent" | "changed" | "removed";

export type SourceConsistencyResult =
  | { status: "consistent" }
  | { status: "changed"; changedFields: ("id" | "slug" | "modifiedAt")[] }
  | { status: "removed" };

export type StructuralCategory =
  | "headings"
  | "lists"
  | "inlineImages"
  | "tables"
  | "embeds"
  | "shortcodes"
  | "inlineStyles"
  | "unusualTags"
  | "pageMarkers";

export type StructuralObservation = {
  category: StructuralCategory;
  sourceCount: number;
  normalizedCount: number | null;
  observation: string;
};

export type FeasibilityResultRow = {
  postId: number;
  slug: string;
  publishedAt: string;
  selectedForCohorts: SampleCohort[];
  inventorySourceFeatures: BodyFeatureRow;
  sourceConsistencyStatus: SourceConsistencyStatus;
  normalizationOutcome: FeasibilityOutcome;
  normalizedBlockCount: number;
  normalizedBlockTypes: string[];
  diagnosticCodes: string[];
  withheldContentCount: number;
  normalizedMediaReferenceCount: number;
  documentValid: boolean;
  structuralComparison: StructuralObservation[];
};

export type FeasibilityRequestLogEntry = {
  endpoint: "posts";
  url: string;
  attempt: number;
  status: number | null;
  bytes: number | null;
  error: string | null;
};

export type FeasibilitySummary = {
  schemaVersion: typeof FEASIBILITY_SCHEMA_VERSION;
  inventorySnapshotId: string;
  startedAt: string;
  completedAt: string;
  coverageSetSize: number;
  evaluatedCount: number;
  requestCount: number;
  retryCount: number;
  cohortCoverage: { cohort: SampleCohort; archiveCount: number; selectedCount: number }[];
  outcomeCounts: Record<FeasibilityOutcome, number>;
  sourceConsistency: {
    consistent: number;
    changed: number;
    removed: number;
    mismatchRatio: number;
  };
  diagnosticOccurrenceCounts: Record<string, number>;
  diagnosticAffectedPostCounts: Record<string, number>;
  pilotIdsPresent: number[];
  pilotIdsAbsent: number[];
};
