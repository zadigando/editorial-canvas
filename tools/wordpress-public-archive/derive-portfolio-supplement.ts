import { readFileSync, writeFileSync } from "node:fs";
import {
  EXECUTABLE_OPERATIONS,
  PLAN_SCHEMA,
  readApprovedPlan,
  sha256,
  type ArchiveOperation,
  type ArchivePlan,
} from "./core.ts";

const canonical = (value: unknown, indent?: number): string =>
  JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item as Record<string, unknown>)
            .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0),
        )
      : item, indent);

export function derivePortfolioSupplement(input: {
  appliedPlanBytes: Uint8Array;
  appliedPlanSha256: string;
  reviewedPlanBytes: Uint8Array;
  reviewedPlanSha256: string;
}) {
  const applied = readApprovedPlan(
    input.appliedPlanBytes,
    input.appliedPlanSha256,
  );
  const reviewed = readApprovedPlan(
    input.reviewedPlanBytes,
    input.reviewedPlanSha256,
  );

  if (applied.schema !== PLAN_SCHEMA || reviewed.schema !== PLAN_SCHEMA)
    throw new Error("Both plans must use the current plan schema");

  for (const key of [
    "source_snapshot_manifest_sha256",
    "new_source_fingerprint_sha256",
    "target_identity",
  ] as const)
    if (applied[key] !== reviewed[key])
      throw new Error(`Reviewed plan changed frozen ${key}`);

  const appliedBySource = new Map(
    applied.operations.map((op) => [op.source_key, op]),
  );
  const reviewedBySource = new Map(
    reviewed.operations.map((op) => [op.source_key, op]),
  );

  if (appliedBySource.size !== reviewedBySource.size)
    throw new Error("Reviewed plan changed source accounting");

  for (const [sourceKey, oldOp] of appliedBySource) {
    const next = reviewedBySource.get(sourceKey);
    if (!next) throw new Error(`Reviewed plan lost ${sourceKey}`);
    if (oldOp.phase !== "PORTFOLIO" &&
        oldOp.operation_id !== next.operation_id)
      throw new Error(`Non-Portfolio operation changed: ${sourceKey}`);
  }

  const oldPortfolio = applied.operations.filter(
    (op) => op.phase === "PORTFOLIO",
  );
  const portfolio = reviewed.operations.filter(
    (op) => op.phase === "PORTFOLIO",
  );

  if (oldPortfolio.length !== 19 || portfolio.length !== 19)
    throw new Error("Portfolio source count must remain exactly 19");

  if (oldPortfolio.some((op) => op.operation !== "REVIEW_AMBIGUOUS"))
    throw new Error("Applied base plan Portfolio was not fully review-held");

  const counts: Record<string, number> = {};
  for (const op of portfolio) {
    if (!["RECONCILE_CASE", "CREATE_CASE", "HISTORICAL_PAGE_IMPORT"]
      .includes(op.operation))
      throw new Error(`Portfolio operation is not executable: ${op.source_key}`);
    if (op["review_status"] !== "APPROVED")
      throw new Error(`Portfolio item is not approved: ${op.source_key}`);
    counts[op.operation] = (counts[op.operation] ?? 0) + 1;
  }

  if (counts["RECONCILE_CASE"] !== 12 ||
      counts["CREATE_CASE"] !== 1 ||
      counts["HISTORICAL_PAGE_IMPORT"] !== 6)
    throw new Error(`Unexpected Portfolio disposition counts: ${canonical(counts)}`);

  const phaseCounts: Record<string, number> = {};
  for (const op of applied.operations)
    if (EXECUTABLE_OPERATIONS.has(op.operation)) {
      const phase = String(op.phase);
      phaseCounts[phase] = (phaseCounts[phase] ?? 0) + 1;
    }

  const plan: ArchivePlan = {
    schema: PLAN_SCHEMA,
    plan_kind: "PORTFOLIO_SUPPLEMENT",
    supersedes_plan_sha256: input.appliedPlanSha256,
    superseded_phase_counts: phaseCounts,
    reviewed_full_plan_sha256: input.reviewedPlanSha256,
    source_snapshot_manifest_sha256:
      applied.source_snapshot_manifest_sha256,
    new_source_fingerprint_sha256:
      applied.new_source_fingerprint_sha256,
    destination_snapshot_sha256:
      reviewed.destination_snapshot_sha256,
    target_identity: applied.target_identity,
    operations: portfolio,
  };

  const bytes = new TextEncoder().encode(canonical(plan, 2) + "\n");
  return { plan, bytes, sha256: sha256(bytes) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [appliedPath, appliedSha, reviewedPath, reviewedSha, out] =
    process.argv.slice(2);

  if (!appliedPath || !appliedSha || !reviewedPath || !reviewedSha || !out)
    throw new Error(
      "usage: derive-portfolio-supplement.ts " +
      "<applied-plan> <applied-sha> <reviewed-plan> <reviewed-sha> <out>",
    );

  const result = derivePortfolioSupplement({
    appliedPlanBytes: readFileSync(appliedPath),
    appliedPlanSha256: appliedSha,
    reviewedPlanBytes: readFileSync(reviewedPath),
    reviewedPlanSha256: reviewedSha,
  });

  writeFileSync(out, result.bytes);
  writeFileSync(`${out}.sha256`, `${result.sha256}  ${out.split("/").at(-1)}\n`);

  const counts: Record<string, number> = {};
  for (const op of result.plan.operations)
    counts[op.operation] = (counts[op.operation] ?? 0) + 1;

  process.stdout.write(
    canonical({
      planSha256: result.sha256,
      operations: result.plan.operations.length,
      supersedesPlanSha256: result.plan.supersedes_plan_sha256,
      supersededPhaseCounts: result.plan.superseded_phase_counts,
      counts,
    }, 2) + "\n",
  );
}
