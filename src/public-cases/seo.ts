import { buildPageMeta } from "../seo/meta.ts";
import { nativeMediaUrl } from "../admin/media.ts";
import type { PublicCase } from "./contracts.ts";

type Environment = { staging: boolean; presentation: boolean; development?: boolean };

export function caseArchiveHead(environment: Environment) {
  return buildPageMeta({
    title: "Cases — MM Editorial",
    description: "Repertório de projetos e relações editoriais da MM Editorial.",
    canonicalPath: "/cases",
    indexability:
      environment.presentation || environment.development ? "PUBLIC_NOINDEX" : "PUBLIC_INDEXABLE",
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
