import type { CaseCoverImage } from "./domain/archive.ts";
import type { EditorialDocument } from "./domain/document.ts";
import { bodyMediaReviewTarget, type NativeMediaUsage } from "./article-media.ts";

export const CASE_COVER_TARGET = "case.cover";

export function caseNativeMediaUsages(input: {
  cover?: CaseCoverImage | undefined;
  document: EditorialDocument;
}): NativeMediaUsage[] {
  return [
    ...(input.cover
      ? [
          {
            target: CASE_COVER_TARGET,
            mediaId: input.cover.mediaId,
            alt: input.cover.alt,
            sourceDimensions: input.cover.sourceDimensions,
          },
        ]
      : []),
    ...input.document.blocks.flatMap((block, index) =>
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
    ),
  ];
}

export function caseMediaReviewTargets(input: {
  cover?: CaseCoverImage | undefined;
  document: EditorialDocument;
}) {
  return [
    ...(input.cover ? [CASE_COVER_TARGET] : []),
    ...input.document.blocks.flatMap((block, index) =>
      block.type === "image" ? [bodyMediaReviewTarget(index)] : [],
    ),
  ];
}
