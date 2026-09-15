import { buildPageMeta } from "./meta.ts";
import { organizationJsonLd, websiteJsonLd } from "./structured-data.ts";

// Atualizado na rodada de feedback ABAV: a versão anterior ("Publicação
// viva de histórias corporativas") concentrava o posicionamento em
// "publicação"/jornalismo; o título/descrição agora usam a frase de
// abertura aprovada por Marcel e a própria descrição institucional que o
// cliente forneceu ("uma agência de comunicação estratégica, com
// diferentes competências e mercados de atuação"), não uma reformulação
// nossa.
export const HOME_TITLE = "MM Editorial — Comunicação que gera visibilidade, reputação e negócios";
export const HOME_DESCRIPTION =
  "MM Editorial é uma agência de comunicação estratégica, com diferentes competências e mercados de atuação — da assessoria de imprensa ao conteúdo, eventos e comunicação corporativa.";

/**
 * One Home metadata contract for both public identity and client review.
 * Presentation keeps descriptive/social metadata, but carries no canonical,
 * og:url or public-site JSON-LD assertion and is explicitly noindex.
 *
 * `staging` is independent of `presentationMode` — it forces the robots
 * directive to "noindex, nofollow" regardless of which indexability branch
 * below would otherwise apply (see indexability.ts). Canonical/og:url
 * generation is unaffected: a staging deployment's canonical still points
 * at the real production URL, exactly as today.
 */
export function buildHomeSeo(presentationMode: boolean, staging = false) {
  const page = presentationMode
    ? buildPageMeta({
        title: HOME_TITLE,
        description: HOME_DESCRIPTION,
        indexability: "REVIEW_NOINDEX",
        staging,
      })
    : buildPageMeta({
        title: HOME_TITLE,
        description: HOME_DESCRIPTION,
        indexability: "PUBLIC_INDEXABLE",
        canonicalPath: "/",
        staging,
      });

  return {
    meta: [
      ...page.meta,
      { name: "twitter:title", content: HOME_TITLE },
      { name: "twitter:description", content: HOME_DESCRIPTION },
      ...(presentationMode
        ? []
        : [{ "script:ld+json": websiteJsonLd() }, { "script:ld+json": organizationJsonLd() }]),
    ],
    links: page.links,
  };
}
