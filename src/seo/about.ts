import { buildPageMeta } from "./meta.ts";
import { organizationJsonLd } from "./structured-data.ts";

export const ABOUT_TITLE = "Quem somos — MM Editorial";
export const ABOUT_DESCRIPTION =
  "MM Editorial: jornalismo aplicado à comunicação corporativa. Estratégia, imprensa e marca, com os sócios acompanhando cada projeto de perto.";

type AboutSeoEnvironment = {
  development: boolean;
  presentation: boolean;
  staging: boolean;
};

/**
 * Metadata contract for the institutional page across every supported
 * environment. Development and client presentation are review surfaces;
 * staging keeps its existing noindex/nofollow policy. None of those three
 * environments may assert the final site's canonical identity. Only a real
 * final-production build emits canonical/og:url and Organization JSON-LD.
 */
export function buildAboutSeo(environment: AboutSeoEnvironment) {
  const review = environment.development || environment.presentation;
  const withholdPublicIdentity = review || environment.staging;
  const common = {
    title: ABOUT_TITLE,
    description: ABOUT_DESCRIPTION,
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
        canonicalPath: "/quem-somos",
      });

  return {
    meta: [
      ...page.meta,
      { name: "twitter:title", content: ABOUT_TITLE },
      { name: "twitter:description", content: ABOUT_DESCRIPTION },
      ...(withholdPublicIdentity ? [] : [{ "script:ld+json": organizationJsonLd() }]),
    ],
    links: page.links,
  };
}
