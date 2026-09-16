import { buildPageMeta } from "./meta.ts";
import { organizationJsonLd } from "./structured-data.ts";

export const SERVICES_TITLE = "As frentes de comunicação da MM Editorial";
export const SERVICES_DESCRIPTION =
  "Conheça as frentes de comunicação da MM Editorial: assessoria de imprensa, comunicação corporativa, redes sociais, eventos, audiovisual, media training, SEO copywriting, desenvolvimento de sites, relações públicas e comunicação interna.";

type ServicesSeoEnvironment = {
  development: boolean;
  presentation: boolean;
  staging: boolean;
};

/**
 * Metadata contract for /servicos, mirroring buildAboutSeo's environment
 * semantics exactly: development and client presentation are review
 * surfaces, staging keeps its existing noindex/nofollow policy, and only a
 * real final-production build emits canonical/og:url and Organization
 * JSON-LD. /servicos is a real static institutional page (not CMS/data-
 * aware), so it always carries the same identity policy as /quem-somos.
 */
export function buildServicesSeo(environment: ServicesSeoEnvironment) {
  const review = environment.development || environment.presentation;
  const withholdPublicIdentity = review || environment.staging;
  const common = {
    title: SERVICES_TITLE,
    description: SERVICES_DESCRIPTION,
    staging: environment.staging,
  };
  const page = withholdPublicIdentity
    ? buildPageMeta({
        ...common,
        indexability: review ? "REVIEW_NOINDEX" : "PUBLIC_NOINDEX",
      })
    : buildPageMeta({
        ...common,
        indexability: "PUBLIC_INDEXABLE",
        canonicalPath: "/servicos",
      });

  return {
    meta: [
      ...page.meta,
      { name: "twitter:title", content: SERVICES_TITLE },
      { name: "twitter:description", content: SERVICES_DESCRIPTION },
      ...(withholdPublicIdentity ? [] : [{ "script:ld+json": organizationJsonLd() }]),
    ],
    links: page.links,
  };
}
