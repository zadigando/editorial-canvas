import type {
  ArticleRevisionContent,
  AssemblyDiagnostic,
  ReadinessState,
} from "./domain/article-revision.ts";
import { articleReviewSchema } from "./validation/article-revision.ts";
import { articleMediaReviewTargetList } from "./article-media.ts";

export type ArticleReadiness = { state: ReadinessState; diagnostics: AssemblyDiagnostic[] };
export function articleMediaReviewTargets(value: ArticleRevisionContent): string[] {
  return articleMediaReviewTargetList({
    cover: value.article.cover,
    document: value.body.document,
    mediaIds: value.article.mediaIds,
  });
}
/** Structural assembly is a prerequisite. Review evidence is explicit, trusted and revision-scoped. */
export function assessArticleReadiness(
  value: ArticleRevisionContent,
  evidence?: unknown,
): ArticleReadiness {
  const diagnostics: AssemblyDiagnostic[] = [];
  const add = (code: string, path: string, message: string, blocked = false) =>
    diagnostics.push({ code, path, message, severity: blocked ? "error" : "warning" });
  const review = evidence === undefined ? undefined : articleReviewSchema.safeParse(evidence);
  if (review && !review.success)
    review.error.issues.forEach((i) =>
      add("INVALID_REVIEW_EVIDENCE", i.path.join("."), i.message, true),
    );
  if (review?.success && review.data.assemblyId !== value.assemblyId)
    add(
      "REVIEW_REVISION_MISMATCH",
      "review.assemblyId",
      "Review findings belong to a different assembly",
      true,
    );
  const data =
    review?.success && review.data.assemblyId === value.assemblyId ? review.data : undefined;
  if (
    value.body.normalizationStatus === "blocked" ||
    data?.normalization === "blocked" ||
    (value.body.normalizationStatus === "review-required" && data?.normalization !== "ready")
  )
    add(
      "NORMALIZATION_REVIEW_REQUIRED",
      "body.normalizationStatus",
      "Normalization has unresolved findings",
      value.body.normalizationStatus === "blocked" || data?.normalization === "blocked",
    );
  const targets = articleMediaReviewTargets(value),
    seen = new Set<string>();
  for (const item of data?.media ?? []) {
    if (seen.has(item.target) || !targets.includes(item.target))
      add("INVALID_MEDIA_REVIEW_TARGET", item.target, "Duplicate or unknown review target", true);
    seen.add(item.target);
  }
  for (const target of targets) {
    const item = data?.media.find((m) => m.target === target);
    for (const area of ["source", "accessibility", "rights", "delivery"] as const)
      if (!item || item[area] !== "ready")
        add(
          area === "accessibility" ? "ACCESSIBILITY_REVIEW_REQUIRED" : "MEDIA_REVIEW_REQUIRED",
          `${target}.${area}`,
          `${area} review is ${item?.[area] ?? "missing"}`,
          item?.[area] === "blocked",
        );
  }
  value.body.document.blocks.forEach((block, i) => {
    if (block.type !== "image") return;
    const path = `body.blocks.${i}.media`,
      m = block.media;
    // Native media (document v2) always carries its own intrinsic `mediaId` —
    // once the document validates, that identity can never be unresolved the
    // way legacy `logicalId` sometimes still is pending WP staging/migration.
    if (!("mediaId" in m) && m.logicalId === null)
      add("UNRESOLVED_CRITICAL_MEDIA", path, "Logical source media identity is unresolved");
    if (m.alt === null || (m.alt !== "" && !m.alt.trim()) || (m.alt === "" && m.link))
      add(
        "ACCESSIBILITY_REVIEW_REQUIRED",
        `${path}.alt`,
        "Missing textual alternative or unnamed linked image remains unresolved",
      );
    else if (
      m.alt === "" &&
      !data?.media.some((item) => item.target === path && item.accessibility === "ready")
    )
      add(
        "DECORATIVE_INTENT_UNREVIEWED",
        `${path}.alt`,
        "Empty source alt does not establish approved decorative intent",
      );
  });
  if (value.article.cover && !value.article.cover.alt.trim())
    add(
      "ACCESSIBILITY_REVIEW_REQUIRED",
      "article.cover.alt",
      "Cover image needs a meaningful textual alternative",
    );
  for (const check of data?.checks ?? [])
    if (check.state !== "ready")
      add(check.code, check.path, check.message, check.state === "blocked");
  return {
    state: diagnostics.some((d) => d.severity === "error")
      ? "blocked"
      : diagnostics.length
        ? "review-required"
        : "ready",
    diagnostics,
  };
}
