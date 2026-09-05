import { editorialDocumentSchema } from "../../src/content/validation/document.ts";
import type { InventoryPostSource } from "../wordpress-inventory/contracts.ts";
import { normalizeLegacyBody } from "../wordpress-probe/normalize-body.ts";
import { classifyFeasibilityOutcome, withheldContentCount } from "./classify.ts";
import {
  FEASIBILITY_PILOT_IDS,
  FEASIBILITY_SCHEMA_VERSION,
  FILL_ORDER,
  type FeasibilityInventoryPostRow,
  type FeasibilityOutcome,
  type FeasibilityRequestLogEntry,
  type FeasibilityResultRow,
  type FeasibilitySummary,
  type SampleSelectionEntry,
  type SourceConsistencyResult,
} from "./contracts.ts";
import type { FeasibilityClient } from "./read-client.ts";
import { STRUCTURAL_PREDICATES, selectFeasibilitySample } from "./sample-selection.ts";
import { compareSourceIdentity, assertSampleConsistency } from "./source-consistency.ts";
import { buildStructuralComparison } from "./structural-comparison.ts";
import type { BodyFeatureRow } from "../wordpress-inventory/contracts.ts";

/** Matches wordpress-inventory/inventory.ts's private modifiedAt() convention exactly. */
function modifiedAtOf(post: {
  modified: string;
  modified_gmt?: string | null | undefined;
}): string {
  return post.modified_gmt ? `${post.modified_gmt}Z` : post.modified;
}

export type FeasibilityInventoryInput = {
  posts: readonly FeasibilityInventoryPostRow[];
  bodyFeatures: readonly BodyFeatureRow[];
  snapshotId: string;
};

export type FeasibilityRunResult = {
  summary: FeasibilitySummary;
  sampleSelection: SampleSelectionEntry[];
  results: FeasibilityResultRow[];
  requests: FeasibilityRequestLogEntry[];
};

/**
 * Orchestrates the full read-only feasibility pass: deterministic sample
 * selection → bounded live fetch → source-consistency check → invocation of
 * the EXISTING, unmodified normalizer → independent EditorialDocument
 * validation → classification → structural comparison. Never persists raw
 * HTML or full article prose (task §15/§22) and never touches the bulk
 * Article/publication pipeline.
 */
export async function runFeasibilitySample(
  client: FeasibilityClient,
  inventory: FeasibilityInventoryInput,
  options: { now?: () => string } = {},
): Promise<FeasibilityRunResult> {
  const now = options.now ?? (() => new Date().toISOString());
  const startedAt = now();

  const sampleSelection = selectFeasibilitySample({
    snapshotId: inventory.snapshotId,
    posts: inventory.posts,
    bodyFeatures: inventory.bodyFeatures,
  });

  const selectedIds = sampleSelection.map((entry) => entry.postId);
  const fetchedPosts = selectedIds.length ? await client.postsByIds(selectedIds) : [];
  const fetchedById = new Map(fetchedPosts.map((post) => [post.id, post]));

  const consistencyByPostId = new Map<number, SourceConsistencyResult>();
  for (const entry of sampleSelection) {
    const fetched = fetchedById.get(entry.postId);
    if (!fetched) {
      consistencyByPostId.set(entry.postId, { status: "removed" });
      continue;
    }
    consistencyByPostId.set(
      entry.postId,
      compareSourceIdentity(
        { id: fetched.id, slug: fetched.slug, modifiedAt: modifiedAtOf(fetched) },
        { id: entry.postId, slug: entry.slug, modifiedAt: entry.modifiedAt },
      ),
    );
  }

  // Aggregate stale-snapshot guard — aborts (throws) before any normalization
  // if more than 10% of the sample's source identity has drifted.
  assertSampleConsistency(
    sampleSelection.map((entry) => ({
      postId: entry.postId,
      consistency: consistencyByPostId.get(entry.postId)!,
    })),
  );

  // Tallied once, per actual BodyDiagnostic record, while `normalized` is in
  // memory — never reconstructed later from the deduplicated per-row
  // `diagnosticCodes[]`. occurrenceCounts = every diagnostic record;
  // affectedPostCounts = distinct evaluated posts carrying that code.
  const diagnosticOccurrenceCounts: Record<string, number> = {};
  const diagnosticAffectedPostCounts: Record<string, number> = {};

  function buildRow(entry: SampleSelectionEntry): FeasibilityResultRow {
    const consistency = consistencyByPostId.get(entry.postId)!;
    if (consistency.status !== "consistent") {
      return {
        postId: entry.postId,
        slug: entry.slug,
        publishedAt: entry.publishedAt,
        selectedForCohorts: entry.selectedForCohorts,
        inventorySourceFeatures: entry.inventoryBodyFeatures,
        sourceConsistencyStatus: consistency.status,
        normalizationOutcome: classifyFeasibilityOutcome(consistency, null),
        normalizedBlockCount: 0,
        normalizedBlockTypes: [],
        diagnosticCodes: [],
        withheldContentCount: 0,
        normalizedMediaReferenceCount: 0,
        documentValid: false,
        structuralComparison: [],
      };
    }
    const fetched: InventoryPostSource = fetchedById.get(entry.postId)!;
    // media: [] is deliberate — task §13/§20 authorize fetching post bodies
    // and minimal identity metadata only, not media-library metadata.
    const normalized = normalizeLegacyBody({
      source: {
        key: `wp:${fetched.id}`,
        postId: fetched.id,
        url: fetched.link,
        revision: modifiedAtOf(fetched),
      },
      html: fetched.content.rendered,
      media: [],
      ...(fetched.featured_media > 0 ? { featuredMediaId: fetched.featured_media } : {}),
    });
    const documentValid = normalized.document
      ? editorialDocumentSchema.safeParse(normalized.document).success
      : false;
    const blocks = normalized.document?.blocks ?? [];
    // Tally raw occurrences from the actual diagnostics array (not from the
    // deduplicated list below) — this is the only place BodyDiagnostic
    // records for this post are ever seen.
    for (const diagnostic of normalized.diagnostics)
      diagnosticOccurrenceCounts[diagnostic.code] =
        (diagnosticOccurrenceCounts[diagnostic.code] ?? 0) + 1;
    const diagnosticCodes = [...new Set(normalized.diagnostics.map((d) => d.code))].sort((a, b) =>
      a.localeCompare(b, "en"),
    );
    for (const code of diagnosticCodes)
      diagnosticAffectedPostCounts[code] = (diagnosticAffectedPostCounts[code] ?? 0) + 1;
    return {
      postId: entry.postId,
      slug: entry.slug,
      publishedAt: entry.publishedAt,
      selectedForCohorts: entry.selectedForCohorts,
      inventorySourceFeatures: entry.inventoryBodyFeatures,
      sourceConsistencyStatus: "consistent",
      normalizationOutcome: classifyFeasibilityOutcome(consistency, normalized),
      normalizedBlockCount: blocks.length,
      normalizedBlockTypes: [...new Set(blocks.map((block) => block.type))].sort((a, b) =>
        a.localeCompare(b, "en"),
      ),
      diagnosticCodes,
      withheldContentCount: withheldContentCount(normalized.diagnostics),
      normalizedMediaReferenceCount: blocks.filter((block) => block.type === "image").length,
      documentValid,
      structuralComparison: buildStructuralComparison(entry.inventoryBodyFeatures, normalized),
    };
  }

  const results = sampleSelection.map(buildRow).sort((a, b) => a.postId - b.postId);
  const completedAt = now();
  const requests = [...client.requests];

  const outcomeCounts: Record<FeasibilityOutcome, number> = {
    NORMALIZED_CLEAN: 0,
    NORMALIZED_WITH_REVIEW: 0,
    CONTENT_WITHHELD: 0,
    NORMALIZATION_FAILED: 0,
    SOURCE_CHANGED: 0,
  };
  for (const row of results) outcomeCounts[row.normalizationOutcome]++;

  const archiveBodyById = new Map(inventory.bodyFeatures.map((row) => [row.postId, row]));
  const archivePostById = new Map(inventory.posts.map((row) => [row.id, row]));
  const cohortCoverage: FeasibilitySummary["cohortCoverage"] = [
    {
      cohort: "pilot",
      archiveCount: FEASIBILITY_PILOT_IDS.filter((id) => archivePostById.has(id)).length,
      selectedCount: sampleSelection.filter((entry) => entry.selectedForCohorts.includes("pilot"))
        .length,
    },
    ...FILL_ORDER.map((entry) => ({
      cohort: entry.cohort,
      archiveCount: inventory.posts.filter((post) => {
        const body = archiveBodyById.get(post.id);
        return body ? STRUCTURAL_PREDICATES[entry.cohort](post, body) : false;
      }).length,
      selectedCount: sampleSelection.filter((row) => row.selectedForCohorts.includes(entry.cohort))
        .length,
    })),
    {
      cohort: "chronologyFloor",
      archiveCount: inventory.posts.filter((post) => post.year < 2020).length,
      selectedCount: sampleSelection.filter((row) =>
        row.selectedForCohorts.includes("chronologyFloor"),
      ).length,
    },
    {
      cohort: "chronologyCeiling",
      archiveCount: inventory.posts.filter((post) => post.year >= 2024).length,
      selectedCount: sampleSelection.filter((row) =>
        row.selectedForCohorts.includes("chronologyCeiling"),
      ).length,
    },
  ];

  const consistentCount = results.filter(
    (row) => row.sourceConsistencyStatus === "consistent",
  ).length;
  const changedCount = results.filter((row) => row.sourceConsistencyStatus === "changed").length;
  const removedCount = results.filter((row) => row.sourceConsistencyStatus === "removed").length;

  const summary: FeasibilitySummary = {
    schemaVersion: FEASIBILITY_SCHEMA_VERSION,
    inventorySnapshotId: inventory.snapshotId,
    startedAt,
    completedAt,
    coverageSetSize: sampleSelection.length,
    // SOURCE_CHANGED rows are, by definition, "not evaluated against the
    // stale inventory row" (task §16) — evaluatedCount excludes them.
    evaluatedCount: consistentCount,
    requestCount: requests.length,
    retryCount: requests.filter((request) => request.attempt > 1).length,
    cohortCoverage,
    outcomeCounts,
    sourceConsistency: {
      consistent: consistentCount,
      changed: changedCount,
      removed: removedCount,
      mismatchRatio:
        sampleSelection.length === 0 ? 0 : (changedCount + removedCount) / sampleSelection.length,
    },
    diagnosticOccurrenceCounts,
    diagnosticAffectedPostCounts,
    pilotIdsPresent: FEASIBILITY_PILOT_IDS.filter((id) => archivePostById.has(id)),
    pilotIdsAbsent: FEASIBILITY_PILOT_IDS.filter((id) => !archivePostById.has(id)),
  };

  return { summary, sampleSelection, results, requests };
}
