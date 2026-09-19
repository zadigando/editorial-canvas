import { z } from "zod";
import { evaluateArticleDelivery } from "../content/article-delivery.ts";
import { publicUrlSchema } from "../content/validation/archive.ts";
import { timestampSchema } from "../content/validation/revision.ts";
import type { AssemblyDiagnostic } from "../content/domain/article-revision.ts";
import type { ArticleSeoInput } from "../seo/article-seo.ts";
import { buildArticleMeta, articleJsonLd } from "../seo/article-seo.ts";
import { deriveArticleSeoExcerpt } from "../content/article-excerpt.ts";

/** A reviewed, exact-assembly decision; a legacy/review path alone is not a decision. */
export const productionUrlSchema = z.discriminatedUnion("state", [
  z.object({ state: z.literal("unresolved") }).strict(),
  z
    .object({
      state: z.literal("resolved"),
      assemblyId: z.string().min(1),
      canonicalPath: publicUrlSchema.shape.canonicalPath,
      disposition: z.enum(["preserve-existing", "new-path"]),
    })
    .strict(),
]);
export type ProductionUrlDecision = z.infer<typeof productionUrlSchema>;

/** Trusted adapter evidence for dates not represented in the current Article contract. */
const seoEvidenceSchema = z
  .object({
    assemblyId: z.string().min(1),
    datePublished: timestampSchema.optional(),
    dateModified: timestampSchema.optional(),
  })
  .strict();

export type ProductionBlockerCode =
  | "INVALID_ASSEMBLY"
  | "CONTENT_REVIEW_REQUIRED"
  | "CONTENT_BLOCKED"
  | "PUBLICATION_DENIED"
  | "PUBLICATION_INVALID"
  | "CONTENT_ARCHIVED"
  | "PUBLIC_URL_UNRESOLVED"
  | "PUBLIC_URL_INVALID"
  | "PUBLIC_URL_REVISION_MISMATCH"
  | "SEO_INPUT_MISSING"
  | "SEO_INPUT_INVALID";
export type ProductionBlocker = {
  code: ProductionBlockerCode;
  path: string;
};
type Delivery = Awaited<ReturnType<typeof evaluateArticleDelivery>>;
export type ProductionAssessmentEvidence = {
  assembly: { valid: boolean; diagnostics: AssemblyDiagnostic[] };
  readiness: Delivery["readiness"];
  publication: Delivery["publication"];
  url: "unresolved" | "invalid" | "not-evaluated" | "revision-mismatch" | "resolved";
  seo: "missing" | "invalid" | "available" | "not-evaluated";
};
type DeepReadonly<T> = T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> } : T;
export type ProductionArticlePackage = DeepReadonly<{
  identity: { contentId: string; revisionId: string };
  assemblyId: string;
  document: import("../content/domain/document.ts").EditorialDocument;
  authorization: import("../content/domain/publication.ts").PublicationAuthorization;
  publicUrl: Extract<ProductionUrlDecision, { state: "resolved" }>;
  seoInput: ArticleSeoInput;
  evaluatedAt: string;
  /** The selected revision's canonical Article.editorialDate, projected here
   * only so publishProductionPackage() can write the denormalized
   * article_publication_head.editorial_date column without exposing the
   * entire Article. Deliberately not part of seoInput/datePublished — the
   * SEO datetime-vs-calendar-date mismatch is explicitly deferred. */
  editorialDate?: string | undefined;
}>;
export type ArticleProductionResult =
  | { state: "READY"; value: ProductionArticlePackage; evidence: ProductionAssessmentEvidence }
  | { state: "BLOCKED"; blockers: ProductionBlocker[]; evidence: ProductionAssessmentEvidence };

function freeze<T>(value: T): DeepReadonly<T> {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value as DeepReadonly<T>;
}

/** Application composition only. No routing, publication mutation, clock, network or renderer. */
export async function assessArticleProduction(
  input: unknown,
  options: { now: string; review?: unknown; publicUrl: unknown; seoEvidence?: unknown },
): Promise<ArticleProductionResult> {
  const delivery = await evaluateArticleDelivery(input, {
    publication: { channel: "public", exposure: "standard", now: options.now },
    readinessPolicy: "require-ready",
    review: options.review,
  });
  const blockers: ProductionBlocker[] = [];
  const add = (code: ProductionBlockerCode, path: string) => blockers.push({ code, path });
  const evidence: ProductionAssessmentEvidence = {
    assembly: { valid: delivery.assembly.valid, diagnostics: delivery.assembly.diagnostics },
    readiness: delivery.readiness,
    publication: delivery.publication,
    url: "unresolved",
    seo: "not-evaluated",
  };
  if (!delivery.assembly.valid) add("INVALID_ASSEMBLY", "assembly");
  else {
    if (delivery.readiness.state !== "ready")
      add(
        delivery.readiness.state === "blocked" ? "CONTENT_BLOCKED" : "CONTENT_REVIEW_REQUIRED",
        "readiness",
      );
    if (delivery.publication?.outcome === "denied") add("PUBLICATION_DENIED", "publication");
    if (delivery.publication?.outcome === "invalid") add("PUBLICATION_INVALID", "publication");
    // Slice 01 intentionally permits retained archived records. This NEW admission
    // boundary is stricter: archive retention is not approval for a new public route.
    if (delivery.assembly.value.article.revision.availability === "archived")
      add("CONTENT_ARCHIVED", "article.revision.availability");
  }

  const url = productionUrlSchema.safeParse(options.publicUrl);
  if (!url.success) {
    evidence.url = "invalid";
    add("PUBLIC_URL_INVALID", "publicUrl");
  } else if (url.data.state === "unresolved") add("PUBLIC_URL_UNRESOLVED", "publicUrl");
  else if (!delivery.assembly.valid) evidence.url = "not-evaluated";
  else if (url.data.assemblyId !== delivery.assembly.value.assemblyId) {
    evidence.url = "revision-mismatch";
    add("PUBLIC_URL_REVISION_MISMATCH", "publicUrl.assemblyId");
  } else evidence.url = "resolved";

  let seoFields: Omit<ArticleSeoInput, "canonicalPath"> | undefined;
  if (delivery.assembly.valid) {
    const { article, assemblyId } = delivery.assembly.value;
    const extra =
      options.seoEvidence === undefined
        ? undefined
        : seoEvidenceSchema.safeParse(options.seoEvidence);
    if (extra && (!extra.success || extra.data.assemblyId !== assemblyId)) {
      evidence.seo = "invalid";
      add("SEO_INPUT_INVALID", "seoEvidence");
    } else {
      const source = article.revision.provenance;
      const original = source.system === "wordpress" ? source.originalPublishedAt : undefined;
      const supplied = extra?.success ? extra.data : undefined;
      const datePublished = original ?? supplied?.datePublished;
      const dateModified = supplied?.dateModified;
      if (!datePublished) {
        evidence.seo = "missing";
        add("SEO_INPUT_MISSING", "datePublished");
      } else if (
        (original && supplied?.datePublished && original !== supplied.datePublished) ||
        !timestampSchema.safeParse(datePublished).success ||
        Date.parse(datePublished) > Date.parse(options.now) ||
        (dateModified &&
          (Date.parse(dateModified) < Date.parse(datePublished) ||
            Date.parse(dateModified) > Date.parse(options.now)))
      ) {
        evidence.seo = "invalid";
        add("SEO_INPUT_INVALID", "seoEvidence.dates");
      } else {
        evidence.seo = "available";
        seoFields = {
          kind: article.kind,
          title: article.title,
          excerpt: deriveArticleSeoExcerpt({
            summary: article.summary,
            document: delivery.assembly.value.body.document,
            title: article.title,
          }),
          // This readiness check exercises the contract exactly as a genuine
          // public production would — never the review/presentation branch.
          indexability: "PUBLIC_INDEXABLE",
          datePublished,
          // This admission-time value is always a verified timestampSchema-
          // checked ISO datetime (see the safeParse above) — never the
          // calendar-only public editorialDate, which plays no role in this
          // pre-existing admission flow (Slice A/C deliberately leave it
          // untouched; see article-production.ts's own doc comment).
          datePublishedIsDateTime: true,
          ...(dateModified ? { dateModified } : {}),
          ...(article.byline && article.byline.kind !== "none" ? { author: article.byline } : {}),
        };
      }
    }
  }
  // BLOCKED deliberately returns no assembly, Article, public URL or SEO input.
  if (
    blockers.length ||
    !delivery.assembly.valid ||
    !delivery.deliverable ||
    !url.success ||
    url.data.state !== "resolved" ||
    !seoFields
  )
    return { state: "BLOCKED", blockers, evidence };

  const seoInput: ArticleSeoInput = { ...seoFields, canonicalPath: url.data.canonicalPath };
  // Exercise the existing SEO contract, never a parallel metadata implementation.
  buildArticleMeta(seoInput);
  articleJsonLd(seoInput);
  const value = delivery.assembly.value;
  return {
    state: "READY",
    evidence,
    value: freeze(
      structuredClone({
        identity: value.article.revision.identity,
        assemblyId: value.assemblyId,
        document: value.body.document,
        authorization: value.article.revision.authorization!,
        publicUrl: url.data,
        seoInput,
        evaluatedAt: options.now,
        ...(value.article.editorialDate !== undefined
          ? { editorialDate: value.article.editorialDate }
          : {}),
      }),
    ),
  };
}
