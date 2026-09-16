import { buildPageMeta } from "../seo/meta.ts";
import { nativeMediaUrl } from "../lib/media.ts";
import type { PublicCase } from "./contracts.ts";

type Environment = { staging: boolean; presentation: boolean; development?: boolean };

/** Eventos-style content-aware indexability: the archive becomes indexable
 * only once it is a substantive public area with at least one real,
 * currently-published Case — never merely because the route exists.
 * Staging/presentation/development isolation takes priority over that
 * content-aware rule either way. */
export function caseArchiveHead(environment: Environment, hasPublicCases: boolean) {
  const indexable = hasPublicCases && !environment.presentation && !environment.development;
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
  if (!item.cover || !item.servingOrigin) return head;
  const image = nativeMediaUrl(item.servingOrigin, item.cover.mediaId);
  return {
    ...head,
    meta: [
      ...(head.meta ?? []),
      { property: "og:image", content: image },
      { property: "og:image:width", content: String(item.cover.sourceDimensions.width) },
      { property: "og:image:height", content: String(item.cover.sourceDimensions.height) },
      { property: "og:image:alt", content: item.cover.alt },
      { name: "twitter:image", content: image },
      { name: "twitter:image:alt", content: item.cover.alt },
    ],
  };
}
