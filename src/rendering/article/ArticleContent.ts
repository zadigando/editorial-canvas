import { createElement as h } from "react";
import type { Article } from "../../content/domain/archive.ts";
import type { ArticleCoverImage } from "../../content/domain/archive.ts";
import { formatDate, publicArticleDate } from "../../lib/format.ts";
import { resolveBodyImage } from "../editorial-document/media.ts";
import {
  EditorialDocumentRenderer,
  type EditorialDocumentRendererProps,
} from "../editorial-document/EditorialDocumentRenderer.ts";

/**
 * A cover this tall relative to its width would otherwise dominate the page
 * vertically at the article's normal full-width presentation (real
 * production example: a 2953×3859 photo, ratio 1.307, rendered ~1150px
 * tall at the figure's 880px width). 1.3 is the smallest ratio a full
 * corpus audit found any genuinely dominating case at — it also matches the
 * standard 3:4 portrait-photography convention, so it isn't an arbitrary
 * per-post number. Purely a function of the cover's own intrinsic
 * dimensions (already always available — every cover carries
 * `sourceDimensions`), so this is generic presentation logic, not
 * WordPress-specific: it applies identically to any Release's cover,
 * imported or natively authored (production already has native portrait
 * covers, e.g. 6336×9504, that benefit from this exact same fix).
 */
export const STRONGLY_PORTRAIT_RATIO = 1.3;
export function isStronglyPortraitCover(dimensions: { width: number; height: number }): boolean {
  return dimensions.height / dimensions.width >= STRONGLY_PORTRAIT_RATIO;
}

/** Reusable article presentation. No draft, preview, auth or publication logic.
 * Both saved preview and future public delivery use the canonical renderer here. */
export function ArticleContent({
  title,
  summary,
  byline,
  publishedAt,
  editorialDate,
  cover,
  ...body
}: EditorialDocumentRendererProps & {
  title: string;
  summary: string;
  byline: Article["byline"] | null;
  /** Technical CMS timestamp (first publish) — kept as its own prop for
   * callers that only have it (e.g. admin preview never sets it at all
   * today, since drafts have none). See editorialDate below for the
   * canonical public display/chronology date. */
  publishedAt?: string;
  /** Canonical editorial date (YYYY-MM-DD) from the public contract, when
   * present. Combined with publishedAt below into the single displayed
   * date — never both shown. */
  editorialDate?: string | null;
  cover?: ArticleCoverImage | null;
}) {
  const displayDate = publishedAt
    ? publicArticleDate({ publishedAt, ...(editorialDate !== undefined ? { editorialDate } : {}) })
    : undefined;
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
      { className: "mx-auto max-w-[980px] border-b border-rule pb-10 md:pb-14" },
      h(
        "h1",
        {
          className:
            "font-display font-medium leading-[0.98] tracking-[-0.04em] text-balance text-[clamp(2.25rem,5vw,4.75rem)]",
        },
        title,
      ),
      summary
        ? h("p", { className: "lede mt-7 max-w-3xl text-muted-foreground md:mt-9" }, summary)
        : null,
      displayDate || (byline && byline.kind !== "none")
        ? h(
            "div",
            {
              className:
                "mt-8 flex flex-wrap items-baseline gap-x-6 gap-y-2 border-t border-rule pt-4 text-sm md:mt-10",
            },
            displayDate && formatDate(displayDate)
              ? h("time", { dateTime: displayDate, className: "meta" }, formatDate(displayDate))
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
            className: "mx-auto my-10 max-w-[880px] border-b border-rule pb-10 md:my-14 md:pb-14",
          },
          resolvedCover?.media
            ? h("img", {
                src: resolvedCover.media.src,
                alt: cover.alt,
                width: cover.sourceDimensions.width,
                height: cover.sourceDimensions.height,
                // Landscape/near-square covers keep the original full-width
                // presentation untouched. A strongly portrait cover instead
                // scales down to fit within a viewport-relative max height —
                // width/height both stay "auto" (never independently fixed),
                // so the browser can only ever shrink the whole image
                // proportionally: no crop is possible, the full photo is
                // always shown, and it centers within the (wider) figure.
                className: isStronglyPortraitCover(cover.sourceDimensions)
                  ? "mx-auto block h-auto max-h-[70vh] w-auto max-w-full"
                  : "h-auto w-full object-cover",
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
