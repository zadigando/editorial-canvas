import type { EventCoverImage } from "./domain/archive.ts";
import type { EditorialDocument } from "./domain/document.ts";
import { bodyMediaReviewTarget, type NativeMediaUsage } from "./article-media.ts";

export const EVENT_COVER_TARGET = "event.cover";

export function eventNativeMediaUsages(input: {
  cover?: EventCoverImage | undefined;
  document: EditorialDocument;
}): NativeMediaUsage[] {
  return [
    ...(input.cover
      ? [
          {
            target: EVENT_COVER_TARGET,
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

export function eventMediaReviewTargets(input: {
  cover?: EventCoverImage | undefined;
  document: EditorialDocument;
}) {
  return [
    ...(input.cover ? [EVENT_COVER_TARGET] : []),
    ...input.document.blocks.flatMap((block, index) =>
      block.type === "image" ? [bodyMediaReviewTarget(index)] : [],
    ),
  ];
}
