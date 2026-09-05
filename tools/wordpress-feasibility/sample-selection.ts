import { createHash } from "node:crypto";
import type { BodyFeatureRow } from "../wordpress-inventory/contracts.ts";
import {
  FEASIBILITY_MAX_SAMPLE,
  FEASIBILITY_PILOT_IDS,
  FILL_ORDER,
  type FeasibilityInventoryPostRow,
  type SampleCohort,
  type SampleSelectionEntry,
  type StructuralCohort,
} from "./contracts.ts";

/** Deterministic, content-addressed rank for a (cohort, post) candidate pair. */
export function rankFor(snapshotId: string, cohort: SampleCohort, postId: number): string {
  return createHash("sha256").update(`${snapshotId}:${cohort}:${postId}`).digest("hex");
}

function byRank(snapshotId: string, cohort: SampleCohort) {
  return (a: { id: number }, b: { id: number }) => {
    const rankA = rankFor(snapshotId, cohort, a.id);
    const rankB = rankFor(snapshotId, cohort, b.id);
    return rankA < rankB ? -1 : rankA > rankB ? 1 : 0;
  };
}

type LabelPredicate = (post: FeasibilityInventoryPostRow, body: BodyFeatureRow) => boolean;

/** The approved Slice 12 predicates exactly — none redefined or tightened here. */
export const STRUCTURAL_PREDICATES: Record<StructuralCohort, LabelPredicate> = {
  pageMarker: (_post, body) => body.pageMarkers > 0,
  recognizedShortcode: (_post, body) => body.recognizedShortcodes > 0,
  embed: (_post, body) => body.embeds > 0,
  table: (_post, body) => body.tables > 0,
  inlineImage: (_post, body) => body.images > 0,
  inlineStyle: (_post, body) => body.inlineStyles > 0,
  bracketConstruct: (_post, body) => body.bracketConstructs > 0,
  unusualTag: (_post, body) => body.unusualTags.length > 0,
  simpleStructureBaseline: (_post, body) => body.simpleStructure === true,
  noFeaturedMedia: (post) => post.featuredMediaId === null,
};

const CHRONOLOGY_PREDICATES: Record<"chronologyFloor" | "chronologyCeiling", LabelPredicate> = {
  chronologyFloor: (post) => post.year < 2020,
  chronologyCeiling: (post) => post.year >= 2024,
};

export type SampleSelectionInput = {
  snapshotId: string;
  posts: readonly FeasibilityInventoryPostRow[];
  bodyFeatures: readonly BodyFeatureRow[];
};

/**
 * Deterministic structural-coverage sample (task §11). NOT statistical or
 * editorial sampling, NOT a migration-priority selection. Same snapshotId +
 * same rows always produce the same selected ID set, independent of input
 * array order.
 */
export function selectFeasibilitySample(input: SampleSelectionInput): SampleSelectionEntry[] {
  const { snapshotId, posts, bodyFeatures } = input;
  const bodyById = new Map(bodyFeatures.map((row) => [row.postId, row]));
  const postById = new Map(posts.map((row) => [row.id, row]));
  // Only posts with a body-feature row can be evaluated for any structural cohort.
  const eligible = posts.filter((post) => bodyById.has(post.id));

  const selected = new Set<number>();

  // 1. Pilots — unconditional, regardless of remaining budget.
  for (const id of FEASIBILITY_PILOT_IDS) if (postById.has(id)) selected.add(id);

  // 2. Sequential structural cohorts, in the exact spec order, budget-aware.
  for (const entry of FILL_ORDER) {
    const remaining = FEASIBILITY_MAX_SAMPLE - selected.size;
    if (remaining <= 0) break;
    const predicate = STRUCTURAL_PREDICATES[entry.cohort];
    const pool = eligible.filter((post) => {
      if (entry.excludeAlreadySelected && selected.has(post.id)) return false;
      return predicate(post, bodyById.get(post.id)!);
    });
    const ranked = [...pool].sort(byRank(snapshotId, entry.cohort));
    for (const post of ranked.slice(0, Math.min(entry.cap, remaining))) selected.add(post.id);
  }

  // 3. Chronology coverage, using any leftover budget — never fabricated.
  for (const cohort of ["chronologyFloor", "chronologyCeiling"] as const) {
    const remaining = FEASIBILITY_MAX_SAMPLE - selected.size;
    if (remaining <= 0) continue;
    const predicate = CHRONOLOGY_PREDICATES[cohort];
    const alreadyCovered = [...selected].some((id) =>
      predicate(postById.get(id)!, bodyById.get(id)!),
    );
    if (alreadyCovered) continue;
    const pool = eligible.filter(
      (post) => predicate(post, bodyById.get(post.id)!) && !selected.has(post.id),
    );
    const ranked = [...pool].sort(byRank(snapshotId, cohort));
    if (ranked[0]) selected.add(ranked[0].id);
  }

  // 4. Final labeling pass — independent of which step actually selected each
  // post. A post can belong to multiple cohorts; all applicable labels are
  // preserved, including overlap the "not already selected" exclusions above
  // don't apply to during selection (e.g. simpleStructureBaseline can overlap
  // with pageMarker, since simpleStructure doesn't check pageMarkers).
  const rows: SampleSelectionEntry[] = [...selected].map((id) => {
    const post = postById.get(id)!;
    const body = bodyById.get(id)!;
    const labels: SampleCohort[] = [];
    if ((FEASIBILITY_PILOT_IDS as readonly number[]).includes(id)) labels.push("pilot");
    for (const entry of FILL_ORDER)
      if (STRUCTURAL_PREDICATES[entry.cohort](post, body)) labels.push(entry.cohort);
    for (const cohort of ["chronologyFloor", "chronologyCeiling"] as const)
      if (CHRONOLOGY_PREDICATES[cohort](post, body)) labels.push(cohort);
    const selectedForCohorts = [...new Set(labels)].sort((a, b) => a.localeCompare(b, "en"));
    return {
      postId: id,
      slug: post.slug,
      publishedAt: post.publishedAt,
      modifiedAt: post.modifiedAt,
      year: post.year,
      sourceUrl: post.sourceUrl,
      selectedForCohorts,
      cohortRanks: selectedForCohorts.map((cohort) => ({
        cohort,
        rank: rankFor(snapshotId, cohort, id),
      })),
      inventoryBodyFeatures: body,
      inventorySnapshotId: snapshotId,
    };
  });

  return rows.sort((a, b) => a.postId - b.postId);
}
