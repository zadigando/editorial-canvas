import { createElement as h } from "react";
import type { Article } from "../../content/domain/archive.ts";
import type { ArticleCoverImage } from "../../content/domain/archive.ts";
import { resolveBodyImage } from "../editorial-document/media.ts";
import {
  EditorialDocumentRenderer,
  type EditorialDocumentRendererProps,
} from "../editorial-document/EditorialDocumentRenderer.ts";

/** Reusable article presentation. No draft, preview, auth or publication logic.
 * Both saved preview and future public delivery use the canonical renderer here. */
export function ArticleContent({
  title,
  summary,
  byline,
  cover,
  ...body
}: EditorialDocumentRendererProps & {
  title: string;
  summary: string;
  byline: Article["byline"] | null;
  cover?: ArticleCoverImage | null;
}) {
  const resolvedCover = cover
    ? resolveBodyImage(
        {
          role: "body",
          source: "native",
          mediaId: cover.mediaId,
          alt: cover.alt,
          caption: [],
          sourceDimensions: cover.sourceDimensions,
        },
        body.mediaResolver,
        "article.cover",
      )
    : null;
  return h(
    "article",
    { className: "mx-auto max-w-[760px] break-words py-8 md:py-12" },
    h(
      "header",
      { className: "mb-10 border-b border-rule pb-8" },
      h("h1", { className: "font-display text-3xl leading-tight md:text-5xl" }, title),
      summary
        ? h("p", { className: "mt-5 text-lg leading-relaxed text-muted-foreground" }, summary)
        : null,
      byline && byline.kind !== "none" ? h("p", { className: "mt-5 text-sm" }, byline.name) : null,
    ),
    cover
      ? h(
          "figure",
          { className: "mb-10 border-b border-rule pb-8" },
          resolvedCover?.media
            ? h("img", {
                src: resolvedCover.media.src,
                alt: cover.alt,
                width: cover.sourceDimensions.width,
                height: cover.sourceDimensions.height,
                className: "h-auto w-full object-cover",
                decoding: "async",
              })
            : body.renderUnavailableMedia({
                path: "article.cover",
                diagnostics: resolvedCover?.diagnostics ?? [],
              }),
        )
      : null,
    h(EditorialDocumentRenderer, body),
  );
}
