import { evaluateArticleDelivery } from "../../content/article-delivery.ts";
import type { Article } from "../../content/domain/archive.ts";
import type {
  ArticleReviewEvidence,
  DocumentRevisionArtifact,
  DocumentRevisionBinding,
} from "../../content/domain/article-revision.ts";
import type { EditorialDocument } from "../../content/domain/document.ts";

export type ReviewCover = { src: string; alt: string; width: number; height: number };
export type ArticleReviewFixture = {
  purpose: "development-review";
  article: Article;
  body: DocumentRevisionArtifact;
  binding: DocumentRevisionBinding;
  review: ArticleReviewEvidence;
  display: { organizationLabel: string; cover: ReviewCover; basis: string };
};

/** Page composition only. No authorization, staging or full Article object reaches the view. */
export type ArticleDetailViewModel = {
  title: string;
  label: "Release" | "Editorial";
  organizationLabel: string;
  date: { iso: string; label: string };
  cover: ReviewCover;
  document: EditorialDocument;
  legacySourceUrl: string;
  legacyPath: string;
  review: { assemblyId: string; status: "ready" | "review-required"; label: string };
};

/** Defense in depth: the route also checks Vite DEV before importing any fixture. */
export async function composeArticleReview(
  fixture: ArticleReviewFixture,
  context: { development: boolean; now: string },
): Promise<
  { ok: true; value: ArticleDetailViewModel } | { ok: false; reason: string; diagnostics: string[] }
> {
  if (context.development !== true || fixture.purpose !== "development-review")
    return { ok: false, reason: "review-unavailable", diagnostics: [] };

  const result = await evaluateArticleDelivery(
    {
      article: fixture.article,
      body: fixture.body,
      binding: fixture.binding,
      snapshot: {
        articles: [fixture.article],
        organizations: [],
        cases: [],
        events: [],
        terms: [],
      },
    },
    {
      publication: { channel: "development", exposure: "presentation", now: context.now },
      readinessPolicy: "allow-review-required",
      review: fixture.review,
    },
  );
  if (!result.assembly.valid || !result.deliverable || result.readiness.state === "blocked")
    return {
      ok: false,
      reason: result.reason,
      diagnostics: result.readiness.diagnostics.map((diagnostic) => diagnostic.code),
    };

  const { article, body, assemblyId } = result.assembly.value;
  const provenance = article.revision.provenance;
  // This bridge is intentionally only for this verified legacy article, not a generic CMS adapter.
  if (provenance.system !== "wordpress" || !provenance.originalPublishedAt || !article.publicUrl)
    return { ok: false, reason: "verified-source-metadata-missing", diagnostics: [] };
  return {
    ok: true,
    value: {
      title: article.title,
      label: article.kind === "release" ? "Release" : "Editorial",
      organizationLabel: fixture.display.organizationLabel,
      date: {
        iso: provenance.originalPublishedAt,
        label: new Intl.DateTimeFormat("pt-BR", {
          day: "numeric",
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        }).format(new Date(provenance.originalPublishedAt)),
      },
      cover: { ...fixture.display.cover },
      document: body.document,
      legacySourceUrl: provenance.originalUrl,
      legacyPath: article.publicUrl.canonicalPath,
      review: { assemblyId, status: result.readiness.state, label: "Prévia de revisão" },
    },
  };
}
