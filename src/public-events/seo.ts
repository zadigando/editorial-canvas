import { buildPageMeta } from "../seo/meta.ts";
import { nativeMediaUrl } from "../admin/media.ts";
import type { PublicEvent } from "./contracts.ts";

type Environment = { staging: boolean; presentation: boolean; development?: boolean };

/** Eventos becomes indexable only once it is a substantive public area with
 * at least one real, currently-published Event — never merely because the
 * route exists. Staging/presentation isolation takes priority over that
 * content-aware rule either way (see docs/PRESENTATION_BUILD.md). */
export function eventArchiveHead(environment: Environment, hasPublishedEvents: boolean) {
  const indexable = hasPublishedEvents && !environment.presentation && !environment.development;
  return buildPageMeta({
    title: "Eventos — MM Editorial",
    description: "Eventos acompanhados e produzidos pela MM Editorial ao lado de seus clientes.",
    ...(indexable
      ? { indexability: "PUBLIC_INDEXABLE" as const, canonicalPath: "/eventos" }
      : { indexability: "PUBLIC_NOINDEX" as const }),
    staging: environment.staging,
  });
}

export function eventHead(item: PublicEvent, environment: Environment) {
  const head = buildPageMeta({
    title: `${item.title} — Eventos | MM Editorial`,
    description: item.summary ?? "Evento acompanhado pela MM Editorial.",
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
