import {
  FEASIBILITY_SOURCE_CONSISTENCY_MISMATCH_THRESHOLD,
  type SourceConsistencyResult,
} from "./contracts.ts";

export type SourceIdentity = { id: number; slug: string; modifiedAt: string };

/** Compares a freshly-fetched post's identity against its approved inventory row. */
export function compareSourceIdentity(
  fetched: SourceIdentity,
  inventory: SourceIdentity,
): SourceConsistencyResult {
  const changedFields: ("id" | "slug" | "modifiedAt")[] = [];
  if (fetched.id !== inventory.id) changedFields.push("id");
  if (fetched.slug !== inventory.slug) changedFields.push("slug");
  if (fetched.modifiedAt !== inventory.modifiedAt) changedFields.push("modifiedAt");
  return changedFields.length ? { status: "changed", changedFields } : { status: "consistent" };
}

export class FeasibilityStaleSnapshotError extends Error {
  readonly code = "STALE_SNAPSHOT_ABORT" as const;
  readonly mismatchCount: number;
  readonly sampleSize: number;
  readonly mismatchRatio: number;

  constructor(mismatchCount: number, sampleSize: number, mismatchRatio: number) {
    super(
      `Source consistency mismatch ${(mismatchRatio * 100).toFixed(1)}% ` +
        `(${mismatchCount}/${sampleSize}) exceeds the ` +
        `${(FEASIBILITY_SOURCE_CONSISTENCY_MISMATCH_THRESHOLD * 100).toFixed(0)}% abort threshold`,
    );
    this.name = "FeasibilityStaleSnapshotError";
    this.mismatchCount = mismatchCount;
    this.sampleSize = sampleSize;
    this.mismatchRatio = mismatchRatio;
  }
}

/**
 * Aggregate stale-snapshot guard (task §14): if more than 10% of the sample's
 * source identity no longer matches the approved inventory row, feasibility
 * conclusions are aborted rather than evaluated against stale data. Exactly
 * at the threshold does not abort; only strictly above it does.
 */
export function assertSampleConsistency(
  results: readonly { postId: number; consistency: SourceConsistencyResult }[],
): void {
  const sampleSize = results.length;
  const mismatchCount = results.filter((row) => row.consistency.status !== "consistent").length;
  const mismatchRatio = sampleSize === 0 ? 0 : mismatchCount / sampleSize;
  if (mismatchRatio > FEASIBILITY_SOURCE_CONSISTENCY_MISMATCH_THRESHOLD)
    throw new FeasibilityStaleSnapshotError(mismatchCount, sampleSize, mismatchRatio);
}
