import type { ArticleCoverImage } from "./domain/archive.ts";
import type { ArticleRevisionContent } from "./domain/article-revision.ts";
import type { EditorialDocument } from "./domain/document.ts";

export type NativeMediaUsage = {
  target: string;
  mediaId: string;
  alt: string | null;
  sourceDimensions: { width: number; height: number } | null;
};

export const bodyMediaReviewTarget = (index: number) => `body.blocks.${index}.media`;

/** The single canonical target-generation boundary for current native media.
 * Body targets are intentionally positional in Slice 4B; moving a block
 * changes its target and requires reconfirmation. */
export function articleNativeMediaUsages(input: {
  cover?: ArticleCoverImage | undefined;
  document: EditorialDocument;
}): NativeMediaUsage[] {
  const body = input.document.blocks.flatMap((block, index) =>
    block.type === "image" && "mediaId" in block.media
      ? [
          {
            target: bodyMediaReviewTarget(index),
            mediaId: block.media.mediaId,
            alt: block.media.alt,
            sourceDimensions: block.media.sourceDimensions,
          },
        ]
      : [],
  );
  return [
    ...(input.cover
      ? [
          {
            target: "article.cover",
            mediaId: input.cover.mediaId,
            alt: input.cover.alt,
            sourceDimensions: input.cover.sourceDimensions,
          },
        ]
      : []),
    ...body,
  ];
}

/** Complete review target set. Native evidence uses the matching subset from
 * articleNativeMediaUsages; legacy body media and Article.mediaIds keep their
 * established review-required behavior. */
export function articleMediaReviewTargetList(input: {
  cover?: ArticleCoverImage | undefined;
  document: EditorialDocument;
  mediaIds?: readonly string[] | undefined;
}): string[] {
  return [
    ...(input.cover ? ["article.cover"] : []),
    ...input.document.blocks.flatMap((block, index) =>
      block.type === "image" ? [bodyMediaReviewTarget(index)] : [],
    ),
    ...(input.mediaIds ?? []).map((id) => `article.mediaIds:${id}`),
  ];
}

export function nativeUsagesForRevision(value: ArticleRevisionContent): NativeMediaUsage[] {
  return articleNativeMediaUsages({ cover: value.article.cover, document: value.body.document });
}
