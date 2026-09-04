import { assembleArticleRevision, type AssemblyPolicy } from "./assemble-article-revision.ts";
import { assessArticleReadiness } from "./article-readiness.ts";
import { evaluatePublication } from "./domain/evaluate-publication.ts";
import type { PublicationInput } from "./domain/publication.ts";

/** Independent gates. Invalid assembly never reaches the unchanged publication policy. */
export async function evaluateArticleDelivery(
  input: unknown,
  options: {
    publication: Omit<PublicationInput, "revision">;
    review?: unknown;
    readinessPolicy?: "require-ready" | "allow-review-required";
    assemblyPolicy?: AssemblyPolicy;
  },
) {
  const assembly = await assembleArticleRevision(input, options.assemblyPolicy);
  if (!assembly.valid)
    return {
      assembly,
      readiness: { state: "blocked" as const, diagnostics: assembly.diagnostics },
      publication: null,
      deliverable: false,
      reason: "invalid-assembly",
    };
  const readiness = assessArticleReadiness(assembly.value, options.review);
  const publication = evaluatePublication({
    ...options.publication,
    revision: assembly.value.article.revision,
  });
  const policy = options.readinessPolicy ?? "require-ready";
  const ready =
    readiness.state === "ready" ||
    (readiness.state === "review-required" && policy === "allow-review-required");
  const validPolicy = policy === "require-ready" || policy === "allow-review-required";
  const deliverable = validPolicy && ready && publication.outcome === "allowed";
  return {
    assembly,
    readiness,
    publication,
    deliverable,
    reason: !validPolicy
      ? "invalid-readiness-policy"
      : !ready
        ? "readiness-withheld"
        : publication.outcome !== "allowed"
          ? "publication-withheld"
          : "eligible",
  };
}
