import type {
  ArticleReviewEvidence,
  ReviewEvidenceBasis,
} from "../../content/domain/article-revision.ts";

// Retained evidence for this exact assembly, NOT editable Article metadata or approval.
// Subset of the existing eight-post probe; no raw HTML and no network at runtime.
const source = (locator: string, fact: string): ReviewEvidenceBasis => ({
  record: "https://mmeditorial.com.br/|post|16905",
  fingerprint: "3feae0b1256f66327f531e5684eb4797b2f16593092df61b02b9d61414bb9549",
  locator,
  fact,
});
const localAsset: ReviewEvidenceBasis = {
  record: "public/Caminhoes-Foton-Aumark-S-315-800x600.jpeg",
  fingerprint: "4e4c2074af68def107e229362cc77af169d3f18c9c3092f902ecf71e3b84ba2d",
  locator: "file bytes (SHA-256)",
  fact: "Local JPEG: 800 x 600, 107192 bytes. Name, size and dimensions match the WP portfolio-landscape metadata; remote byte equality was NOT tested. No production rights or delivery decision.",
};
const evidence: ArticleReviewEvidence = {
  assemblyId:
    "article-assembly-v1:3076cf6cff293f6d4026877a39173bc6fa979d385b9105a9614c9f9c618af9de",
  media: [], // Featured cover is NOT a body-media target; Article mediaIds remain unchanged.
  checks: [
    {
      category: "editorial",
      state: "review-required",
      code: "LEGACY_MAPPING_REVIEW_REQUIRED",
      path: "staging.taxonomy",
      message:
        "Legacy Foton/uncategorized terms are verified, but no reviewed domain mapping or no-mapping decision exists; fixed Article references remain unchanged",
      evidenceRequired: true,
      aspects: [
        {
          aspect: "legacy-terms",
          state: "ready",
          basis: [
            source(
              "/categories; /tags; /_embedded/wp:term",
              "Categories [127, 1]: Foton (foton), Sem categoria (sem-categoria). Tags []. These are legacy terms, not Organization or MM relationship approvals.",
            ),
          ],
        },
        {
          aspect: "mapping-decision",
          state: "review-required",
          basis: [], // No reviewed domain target/role or explicit no-mapping decision.
        },
      ],
    },
    {
      category: "media",
      state: "review-required",
      code: "FEATURED_MEDIA_REVIEW_REQUIRED",
      path: "staging.featured_media",
      message:
        "Legacy featured association/source identity verified; production accessibility, reuse rights and asset delivery remain unreviewed",
      evidenceRequired: true,
      aspects: [
        {
          aspect: "association",
          state: "ready",
          basis: [
            source(
              "/featured_media; /_embedded/wp:featuredmedia/0/id",
              "Post 16905 featured_media is 16821; embedded attachment id is 16821. Establishes legacy featured association only, not local-file byte equivalence or production use.",
            ),
          ],
        },
        {
          aspect: "source-identity",
          state: "ready",
          basis: [
            source(
              "/_embedded/wp:featuredmedia/0/source_url; /_embedded/wp:featuredmedia/0/media_details",
              "Attachment 16821: https://mmeditorial.com.br/wp-content/uploads/2026/07/Caminhoes-Foton-Aumark-S-315-scaled.jpeg (2560 x 1866). portfolio-landscape variant: Caminhoes-Foton-Aumark-S-315-800x600.jpeg (800 x 600, 107192 bytes).",
            ),
            localAsset,
          ],
        },
        {
          aspect: "accessibility",
          state: "review-required",
          basis: [
            source(
              "/_embedded/wp:featuredmedia/0/alt_text; /_embedded/wp:featuredmedia/0/caption/rendered",
              "Source alt and caption are empty. No decorative intent or reviewed production alternative is established.",
            ),
            {
              record: "src/cms/mock/presentation-posts.ts@6902a118106fa4d0f107c4c4cf24f9526d85fb4e",
              fingerprint: "cae266ff52c637256c0dc12b978a89402d9fbbf1a0aa9ef0a2ea3bade824aeda",
              locator: "post-presentation-foton-rede.cover.alt; publicationApproved",
              fact: "Human-readable display alt exists in presentation-only content with publicationApproved false. No production accessibility sign-off is recorded.",
            },
          ],
        },
        {
          aspect: "rights",
          state: "review-required",
          basis: [
            source(
              "/_embedded/wp:featuredmedia/0/media_details/image_meta",
              "credit and copyright are empty. Public legacy availability does not establish permission for reuse on the new publication.",
            ),
          ],
        },
        {
          aspect: "delivery",
          state: "review-required",
          basis: [localAsset],
        },
      ],
    },
  ],
};

/** Detached data; callers cannot mutate the retained evidence through this accessor. */
export function getFotonReviewEvidence(): ArticleReviewEvidence {
  return structuredClone(evidence);
}
