import { buildPageMeta } from "./meta.ts";
import { organizationJsonLd, websiteJsonLd } from "./structured-data.ts";

export const HOME_TITLE = "MM Editorial — Publicação viva de histórias corporativas";
export const HOME_DESCRIPTION =
  "Comunicação corporativa com raiz jornalística: estratégia, imprensa e marca. Pequena em estrutura, grande nas histórias que ajuda a contar.";

/**
 * One Home metadata contract for both public identity and client review.
 * Presentation keeps descriptive/social metadata, but carries no canonical,
 * og:url or public-site JSON-LD assertion and is explicitly noindex.
 */
export function buildHomeSeo(presentationMode: boolean) {
  const page = presentationMode
    ? buildPageMeta({
        title: HOME_TITLE,
        description: HOME_DESCRIPTION,
        indexability: "REVIEW_NOINDEX",
      })
    : buildPageMeta({
        title: HOME_TITLE,
        description: HOME_DESCRIPTION,
        indexability: "PUBLIC_INDEXABLE",
        canonicalPath: "/",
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
