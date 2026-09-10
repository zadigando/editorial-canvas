import { buildPageMeta } from "../seo/meta.ts";
import type { PublicOrganization } from "./contracts.ts";

type Environment = { staging: boolean; presentation: boolean; development?: boolean };

export function organizationArchiveHead(environment: Environment) {
  const common = {
    title: "Clientes — MM Editorial",
    description: "Arquivo de relações e clientes da MM Editorial.",
    staging: environment.staging,
  };
  return environment.presentation || environment.development
    ? buildPageMeta({ ...common, indexability: "PUBLIC_NOINDEX" })
    : buildPageMeta({ ...common, indexability: "PUBLIC_INDEXABLE", canonicalPath: "/clientes" });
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
