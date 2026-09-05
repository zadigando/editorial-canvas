import type { BodyDiagnostic, BodyNormalizationResult } from "../wordpress-probe/normalize-body.ts";
import type { FeasibilityOutcome, SourceConsistencyResult } from "./contracts.ts";

type NormalizationLike = Pick<BodyNormalizationResult, "document" | "status">;

/**
 * Deterministic classification from the existing normalizer's own signals only
 * (task §17) — no invented quality score. Every error-severity diagnostic the
 * normalizer emits also carries `decision:"withheld"`, so a present document
 * with `status:"blocked"` always has at least one withheld diagnostic — the
 * withholding case. `document` absent means no valid EditorialDocument was
 * ever produced (schema rejection, the node/depth budget, or an internal
 * exception), which is a distinct, stronger failure than withholding.
 */
export function classifyNormalizationOutcome(
  result: NormalizationLike,
): Exclude<FeasibilityOutcome, "SOURCE_CHANGED"> {
  if (!result.document) return "NORMALIZATION_FAILED";
  if (result.status === "blocked") return "CONTENT_WITHHELD";
  if (result.status === "review-required") return "NORMALIZED_WITH_REVIEW";
  return "NORMALIZED_CLEAN";
}

/** SOURCE_CHANGED is decided before normalization ever runs (task §16). */
export function classifyFeasibilityOutcome(
  consistency: SourceConsistencyResult,
  result: NormalizationLike | null,
): FeasibilityOutcome {
  if (consistency.status !== "consistent") return "SOURCE_CHANGED";
  if (!result)
    throw new Error("Normalization result required once source consistency is confirmed");
  return classifyNormalizationOutcome(result);
}

/** No separate withheld-content field exists on BodyDiagnostic; derive by count. */
export function withheldContentCount(diagnostics: readonly BodyDiagnostic[]): number {
  return diagnostics.filter((diagnostic) => diagnostic.decision === "withheld").length;
}
