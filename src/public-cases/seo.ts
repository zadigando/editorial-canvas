import { buildPageMeta } from "../seo/meta.ts";
import { breadcrumbJsonLd } from "../seo/structured-data.ts";
import { nativeMediaUrl } from "../lib/media.ts";
import type { PublicCase } from "./contracts.ts";

type Environment = { staging: boolean; presentation: boolean; development?: boolean };

/** Eventos-style content-aware indexability: the archive becomes indexable
 * only once it is a substantive public area with at least one real,
 * currently-published Case — never merely because the route exists.
 * Staging/presentation/development isolation takes priority over that
 * content-aware rule either way. `hasQuery` (scoped search follow-up): a
 * search-result URL is always PUBLIC_NOINDEX — see public-editorial/seo.ts's
 * publicArchiveHead for the full rationale, identical here. */
export function caseArchiveHead(
  environment: Environment,
  hasPublicCases: boolean,
  hasQuery = false,
) {
  const indexable =
    hasPublicCases && !environment.presentation && !environment.development && !hasQuery;
  return buildPageMeta({
    title: "Cases — MM Editorial",
    description: "Repertório de projetos e relações editoriais da MM Editorial.",
    ...(indexable
      ? { indexability: "PUBLIC_INDEXABLE" as const, canonicalPath: "/cases" }
      : { indexability: "PUBLIC_NOINDEX" as const }),
    staging: environment.staging,
  });
}

export function caseHead(item: PublicCase, environment: Environment) {
  const head = buildPageMeta({
    title: `${item.title} — Case | MM Editorial`,
    description: item.summary ?? "Case publicado pela MM Editorial.",
    canonicalPath: item.path,
    indexability: environment.presentation ? "PUBLIC_NOINDEX" : "PUBLIC_INDEXABLE",
    staging: environment.staging,
    ogType: "article",
  });
  // Real, stable hierarchy — Home -> Cases -> this Case — only ever built
  // for the one state that's actually allowed to claim public canonical
  // identity, same discipline as Slice 1's Article JSON-LD gating.
  const withBreadcrumb = environment.presentation
    ? head
    : {
        ...head,
        // TanStack supports script:ld+json at runtime, but its route-head
        // MetaHTMLAttributes type does not model that documented entry (see
        // public-editorial/seo.ts's identical cast for the Article case).
        meta: [
          ...(head.meta ?? []),
          {
            "script:ld+json": breadcrumbJsonLd([
              { name: "MM Editorial", path: "/" },
              { name: "Cases", path: "/cases" },
              { name: item.title, path: item.path },
            ]),
          },
        ] as unknown as typeof head.meta,
      };
  if (!item.cover || !item.servingOrigin) return withBreadcrumb;
  const image = nativeMediaUrl(item.servingOrigin, item.cover.mediaId);
  return {
    ...withBreadcrumb,
    meta: [
      ...(withBreadcrumb.meta ?? []),
      { property: "og:image", content: image },
      { property: "og:image:width", content: String(item.cover.sourceDimensions.width) },
      { property: "og:image:height", content: String(item.cover.sourceDimensions.height) },
      { property: "og:image:alt", content: item.cover.alt },
      { name: "twitter:image", content: image },
      { name: "twitter:image:alt", content: item.cover.alt },
    ],
  };
}
