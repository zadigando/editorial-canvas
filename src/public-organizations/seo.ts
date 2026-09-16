import { buildPageMeta } from "../seo/meta.ts";
import type { PublicOrganization } from "./contracts.ts";

type Environment = { staging: boolean; presentation: boolean; development?: boolean };

/** Eventos-style content-aware indexability: the archive becomes indexable
 * only once it is a substantive public area with at least one real,
 * currently-published Organization — never merely because the route
 * exists. Staging/presentation/development isolation takes priority over
 * that content-aware rule either way. */
export function organizationArchiveHead(environment: Environment, hasPublicOrganizations: boolean) {
  const indexable = hasPublicOrganizations && !environment.presentation && !environment.development;
  return buildPageMeta({
    title: "Clientes — MM Editorial",
    description: "Arquivo de relações e clientes da MM Editorial.",
    ...(indexable
      ? { indexability: "PUBLIC_INDEXABLE" as const, canonicalPath: "/clientes" }
      : { indexability: "PUBLIC_NOINDEX" as const }),
    staging: environment.staging,
  });
}

export function organizationHead(organization: PublicOrganization, environment: Environment) {
  const common = {
    title: `${organization.name} — Clientes | MM Editorial`,
    description:
      organization.summary ??
      `${organization.name} faz parte do arquivo de relações da MM Editorial.`,
    staging: environment.staging,
  };
  return environment.presentation
    ? buildPageMeta({ ...common, indexability: "PUBLIC_NOINDEX" })
    : buildPageMeta({
        ...common,
        indexability: "PUBLIC_INDEXABLE",
        canonicalPath: organization.path,
      });
}
