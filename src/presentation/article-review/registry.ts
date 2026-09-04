import {
  composeArticleReview,
  type ArticleDetailViewModel,
  type ArticleReviewFixture,
} from "./compose.ts";
import { fotonReviewFixture } from "./foton-fixture.ts";
import { zfAwardReviewFixture, zfSoftwareReviewFixture } from "./zf-fixtures.ts";

type ReviewEntry = { reviewSlug: string; fixture: ArticleReviewFixture; excerpt: string };
type ReviewContext = { development: boolean; now: string };

/** Explicit curation, not persistence or a CMS. Excerpts copied from presentation-posts.ts. */
const entries: readonly ReviewEntry[] = [
  {
    reviewSlug:
      "zf-demonstra-como-veiculos-comerciais-definidos-por-software-ja-geram-valor-para-os-clientes",
    fixture: zfSoftwareReviewFixture,
    excerpt:
      "Veículos comerciais definidos por software já geram valor mensurável para os clientes da ZF — mais disponibilidade, eficiência e segurança em operação.",
  },
  {
    reviewSlug: "zf-e-finalista-do-premio-automotive-business-2026",
    fixture: zfAwardReviewFixture,
    excerpt:
      "A ZF é finalista do Prêmio Automotive Business 2026 nas categorias Empresa do Ano e Liderança, pelo segundo ano consecutivo.",
  },
  {
    reviewSlug: "foton-amplia-rede-em-quase-130-e-chega-a-77-concessionarias-no-brasil",
    fixture: fotonReviewFixture,
    excerpt:
      "A rede é abastecida pelo centro de distribuição da Foton em Itajaí (SC), com mais de 165 mil itens para o mercado de reposição.",
  },
];

/** Detached snapshots prevent a read consumer from changing the retained fixture/binding. */
export function listArticleReviewEntries(): ReviewEntry[] {
  return structuredClone(entries) as ReviewEntry[];
}

export async function loadArticleReview(slug: string, context: ReviewContext) {
  if (context.development !== true)
    return { ok: false as const, reason: "review-unavailable", diagnostics: [] };
  const entry = entries.find((item) => item.reviewSlug === slug);
  if (!entry) return { ok: false as const, reason: "not-found", diagnostics: [] };
  return composeArticleReview(structuredClone(entry.fixture), context);
}

export type ReleaseIndexItem = Pick<
  ArticleDetailViewModel,
  "title" | "organizationLabel" | "date" | "cover" | "review"
> & {
  contentId: string;
  slug: string;
  href: string;
  excerpt: string;
};
export type ReleasesReviewViewModel = { lead: ReleaseIndexItem; secondary: ReleaseIndexItem[] };

export async function loadReleasesReview(
  context: ReviewContext,
): Promise<
  | { ok: true; value: ReleasesReviewViewModel }
  | { ok: false; reason: string; diagnostics: string[] }
> {
  if (context.development !== true)
    return { ok: false, reason: "review-unavailable", diagnostics: [] };
  const items: ReleaseIndexItem[] = [];
  for (const entry of entries) {
    // Same assembly + readiness + review-delivery decision as the detail route.
    const result = await composeArticleReview(structuredClone(entry.fixture), context);
    if (!result.ok) return result;
    const { title, organizationLabel, date, cover, review } = result.value;
    items.push({
      title,
      organizationLabel,
      date,
      cover,
      review,
      contentId: entry.fixture.article.revision.identity.contentId,
      slug: entry.reviewSlug,
      href: `/releases/${entry.reviewSlug}`,
      excerpt: entry.excerpt,
    });
  }
  const [lead, ...secondary] = items;
  if (!lead) return { ok: false, reason: "empty-review-selection", diagnostics: [] };
  return { ok: true, value: { lead, secondary } };
}
