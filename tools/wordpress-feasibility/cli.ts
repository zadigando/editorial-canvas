import { resolve } from "node:path";
import { FEASIBILITY_APPROVED_SNAPSHOT_ID, isApprovedSnapshot } from "./contracts.ts";
import { runFeasibilitySample } from "./feasibility.ts";
import { loadFeasibilityInputs } from "./load-inventory.ts";
import { writeFeasibilityArtifacts } from "./output.ts";
import { createFeasibilityClient } from "./read-client.ts";
import { FeasibilityStaleSnapshotError } from "./source-consistency.ts";

if (process.argv.length > 2)
  throw new Error(
    "The feasibility sampler has no URL/endpoint overrides; its public source and limits are fixed",
  );

const inventory = await loadFeasibilityInputs(
  resolve(import.meta.dirname, "../../.content-inventory"),
);

if (!isApprovedSnapshot(inventory.snapshotId)) {
  console.error(
    JSON.stringify(
      {
        error: "MATERIAL_SNAPSHOT_MISMATCH",
        approvedSnapshotId: FEASIBILITY_APPROVED_SNAPSHOT_ID,
        loadedSnapshotId: inventory.snapshotId,
        message:
          "The loaded .content-inventory snapshot does not match the approved Slice 12 " +
          "material snapshot. Re-run npm run content:inventory and compare against " +
          "docs/LEGACY_ARCHIVE_INVENTORY.md before drawing feasibility conclusions.",
      },
      null,
      2,
    ),
  );
  process.exitCode = 1;
} else {
  const client = createFeasibilityClient();
  try {
    const run = await runFeasibilitySample(client, inventory);
    const output = await writeFeasibilityArtifacts(
      {
        sampleSelection: run.sampleSelection,
        results: run.results,
        summary: run.summary,
        requests: run.requests,
      },
      resolve(import.meta.dirname, "../../.content-feasibility"),
    );
    console.log(
      JSON.stringify(
        {
          inventorySnapshotId: run.summary.inventorySnapshotId,
          completedAt: run.summary.completedAt,
          coverageSetSize: run.summary.coverageSetSize,
          evaluatedCount: run.summary.evaluatedCount,
          requests: run.summary.requestCount,
          retries: run.summary.retryCount,
          outcomeCounts: run.summary.outcomeCounts,
          sourceConsistency: run.summary.sourceConsistency,
          pilotIdsPresent: run.summary.pilotIdsPresent,
          pilotIdsAbsent: run.summary.pilotIdsAbsent,
          localArtifacts: output,
        },
        null,
        2,
      ),
    );
  } catch (error) {
    if (error instanceof FeasibilityStaleSnapshotError) {
      console.error(
        JSON.stringify(
          {
            error: error.code,
            mismatchCount: error.mismatchCount,
            sampleSize: error.sampleSize,
            mismatchRatio: error.mismatchRatio,
            message: error.message,
          },
          null,
          2,
        ),
      );
      process.exitCode = 1;
    } else {
      throw error;
    }
  }
}
