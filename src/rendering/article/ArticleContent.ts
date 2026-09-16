import { createElement as h } from "react";
import type { Article } from "../../content/domain/archive.ts";
import type { ArticleCoverImage } from "../../content/domain/archive.ts";
import { formatDate } from "../../lib/format.ts";
import { cn } from "../../lib/utils.ts";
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
  publishedAt,
  cover,
  compactTitle,
  ...body
}: EditorialDocumentRendererProps & {
  title: string;
  summary: string;
  byline: Article["byline"] | null;
  publishedAt?: string;
  cover?: ArticleCoverImage | null;
  /** Blog (editorial) detail titles read smaller than Release detail titles —
   * client feedback (Marcel), Release explicitly kept at the original scale. */
  compactTitle?: boolean;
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
    { className: "break-words py-10 md:py-16" },
    h(
      "header",
      { className: "max-w-[980px] border-b border-rule pb-10 md:pb-14" },
      h(
        "h1",
        {
          className: `font-display font-medium leading-[0.98] tracking-[-0.04em] text-balance ${
            compactTitle ? "text-[clamp(2.25rem,5vw,4.75rem)]" : "text-[clamp(2.5rem,7vw,6.5rem)]"
          }`,
        },
        title,
      ),
      summary
        ? h("p", { className: "lede mt-7 max-w-3xl text-muted-foreground md:mt-9" }, summary)
        : null,
      publishedAt || (byline && byline.kind !== "none")
        ? h(
            "div",
            {
              className:
                "mt-8 flex flex-wrap items-baseline gap-x-6 gap-y-2 border-t border-rule pt-4 text-sm md:mt-10",
            },
            publishedAt && formatDate(publishedAt)
              ? h("time", { dateTime: publishedAt, className: "meta" }, formatDate(publishedAt))
              : null,
            byline && byline.kind !== "none"
              ? h("p", { className: "font-medium" }, `Por ${byline.name}`)
              : null,
          )
        : null,
    ),
    cover
      ? h(
          "figure",
          {
            className: cn(
              "my-10 border-b border-rule pb-10 md:my-14 md:pb-14",
              compactTitle && "mx-auto max-w-[880px]",
            ),
          },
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
    h(
      "div",
      { className: cover ? "mx-auto max-w-[760px]" : "max-w-[760px] pt-10 md:pt-14" },
      h(EditorialDocumentRenderer, body),
    ),
  );
}
