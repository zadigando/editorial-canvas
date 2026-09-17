import type { DryRunItem, DryRunReport, DryRunTotals } from "./contracts.ts";

export function computeTotals(items: readonly DryRunItem[]): DryRunTotals {
  return {
    sourceCount: items.length,
    goldCount: items.filter((item) => item.status === "GOLD_EXISTING").length,
    futureCandidateCount: items.filter((item) => item.status !== "GOLD_EXISTING").length,
    readyCount: items.filter((item) => item.status === "READY").length,
    reviewRequiredCount: items.filter((item) => item.status === "REVIEW_REQUIRED").length,
    blockedCount: items.filter((item) => item.status === "BLOCKED").length,
    duplicateCount: items.filter((item) => item.status === "DUPLICATE").length,
    totalRelatedImages: items.reduce((sum, item) => sum + item.images.totalCount, 0),
    multiImageReleaseCount: items.filter((item) => item.images.totalCount > 1).length,
    byTemplate: {
      "zf-wire": items.filter((item) => item.template === "zf-wire").length,
      "imprensa-wire": items.filter((item) => item.template === "imprensa-wire").length,
      bare: items.filter((item) => item.template === "bare").length,
    },
  };
}

export function formatHumanReport(report: DryRunReport): string {
  const lines: string[] = [];
  lines.push("MM EDITORIAL — RELEASE IMPORT DRY RUN (Phase 1, no mutation)");
  lines.push("=".repeat(70));
  lines.push(
    `Bundle: schemaVersion=${report.bundleIntegrity.schemaVersion} messages=${report.bundleIntegrity.messageCount} sha256=${report.bundleIntegrity.sha256 ?? "n/a"}`,
  );
  lines.push(
    `Integrity: sequencesValid=${report.bundleIntegrity.sequencesValid} uniqueGmailIds=${report.bundleIntegrity.uniqueGmailIds} uniqueSubjects=${report.bundleIntegrity.uniqueSubjects} allBodiesNonEmpty=${report.bundleIntegrity.allBodiesNonEmpty}`,
  );
  lines.push(
    `Gold standard: count=${report.bundleIntegrity.goldStandardCount} sequence=${report.bundleIntegrity.goldStandardSequence}`,
  );
  lines.push(
    `Gold-standard diff: performed=${report.goldStandardDiff.performed} — ${report.goldStandardDiff.reason}`,
  );
  if (report.goldStandardDiff.diff?.length) {
    lines.push("  Diff:");
    for (const line of report.goldStandardDiff.diff) lines.push(`    - ${line}`);
  }
  lines.push(
    `Mapping state (zf-wire gold comparison): ${report.mappingState}${report.mappingState === "GOLD_CONFIRMED" ? " — future zf-wire candidates with a clean duplicate check and no image review needs may become READY" : " — no zf-wire candidate can become READY this run"}`,
  );
  lines.push("Template-aware mapping states (FIX 6 — per-template, never a single global gate):");
  for (const template of ["zf-wire", "imprensa-wire", "bare"] as const)
    lines.push(`  ${template}: ${report.templateMappingStates[template]}`);
  lines.push(
    `Template distribution: zf-wire=${report.totals.byTemplate["zf-wire"]} imprensa-wire=${report.totals.byTemplate["imprensa-wire"]} bare=${report.totals.byTemplate.bare}`,
  );
  lines.push("");
  for (const item of report.items) {
    lines.push(`[${String(item.sequence).padStart(2, "0")}] ${item.status} — ${item.subject}`);
    lines.push(`  gmailMessageId: ${item.gmailMessageId}`);
    lines.push(`  canonicalTitle: ${item.canonicalTitle}`);
    lines.push(`  template: ${item.template} (templateMappingState=${item.templateMappingState})`);
    lines.push(`  summary: "" (${item.summaryDecision.basis})`);
    lines.push(`  documentBlockCount: ${item.documentBlockCount}`);
    for (const note of item.structuralNotes) lines.push(`  structural: ${note}`);
    lines.push(`  boilerplatePolicy: ${item.boilerplatePolicy}`);
    lines.push(`  contactPolicy: ${item.contactPolicy}`);
    lines.push(
      `  images: ${item.images.totalCount} total, cover candidate=#${item.images.coverCandidateOrder ?? "none"} (${item.images.coverDecisionBasis}), additional: ${item.images.additionalImagePolicy}`,
    );
    for (const image of item.images.images)
      lines.push(
        `    - #${image.order} ${image.accessibilityReview}${image.accessibilityReason ? ` (${image.accessibilityReason})` : ""}`,
      );
    lines.push(`  organizationTaxonomyDecision: ${item.organizationTaxonomyDecision}`);
    lines.push(
      `  duplicateFinding: checked=${item.duplicateFinding.checked} — ${item.duplicateFinding.reason}`,
    );
    for (const warning of item.warnings) lines.push(`  WARNING: ${warning}`);
    for (const error of item.errors) lines.push(`  ERROR: ${error}`);
    lines.push("");
  }
  lines.push("=".repeat(70));
  lines.push("TOTALS");
  lines.push(`  source messages: ${report.totals.sourceCount}`);
  lines.push(`  gold-standard existing: ${report.totals.goldCount}`);
  lines.push(`  future candidates: ${report.totals.futureCandidateCount}`);
  lines.push(`  READY: ${report.totals.readyCount}`);
  lines.push(`  REVIEW REQUIRED: ${report.totals.reviewRequiredCount}`);
  lines.push(`  BLOCKED: ${report.totals.blockedCount}`);
  lines.push(`  DUPLICATE: ${report.totals.duplicateCount}`);
  lines.push(`  total related images: ${report.totals.totalRelatedImages}`);
  lines.push(`  releases with more than one image: ${report.totals.multiImageReleaseCount}`);
  return lines.join("\n");
}

export function formatJsonReport(report: DryRunReport): string {
  return JSON.stringify(report, null, 2);
}
