import { buildPageMeta } from "../seo/meta.ts";
import { breadcrumbJsonLd } from "../seo/structured-data.ts";
import type { PublicOrganization } from "./contracts.ts";

type Environment = { staging: boolean; presentation: boolean; development?: boolean };

/** Eventos-style content-aware indexability: the archive becomes indexable
 * only once it is a substantive public area with at least one real,
 * currently-published Organization — never merely because the route
 * exists. Staging/presentation/development isolation takes priority over
 * that content-aware rule either way. `hasQuery` (scoped search
 * follow-up): a search-result URL is always PUBLIC_NOINDEX — see
 * public-editorial/seo.ts's publicArchiveHead for the full rationale,
 * identical here. */
export function organizationArchiveHead(
  environment: Environment,
  hasPublicOrganizations: boolean,
  hasQuery = false,
) {
  const indexable =
    hasPublicOrganizations && !environment.presentation && !environment.development && !hasQuery;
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
  if (environment.presentation) {
    return buildPageMeta({ ...common, indexability: "PUBLIC_NOINDEX" });
  }
  const page = buildPageMeta({
    ...common,
    indexability: "PUBLIC_INDEXABLE",
    canonicalPath: organization.path,
  });
  // Real, stable hierarchy — Home -> Clientes -> this Organization — only
  // ever built for the one state that's actually allowed to claim public
  // canonical identity, same discipline as Slice 1's Article JSON-LD gating.
  const breadcrumb = breadcrumbJsonLd([
    { name: "MM Editorial", path: "/" },
    { name: "Clientes", path: "/clientes" },
    { name: organization.name, path: organization.path },
  ]);
  return {
    ...page,
    // TanStack supports script:ld+json at runtime, but its route-head
    // MetaHTMLAttributes type does not model that documented entry (see
    // public-editorial/seo.ts's identical cast for the Article case).
    meta: [...page.meta, { "script:ld+json": breadcrumb }] as unknown as typeof page.meta,
  };
}
