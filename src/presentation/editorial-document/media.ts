import type { EditorialDocument, EditorialMediaReference } from "../../content/domain/document.ts";
import { isDocumentWebUrl } from "../../content/domain/document-urls.ts";

export type RenderableEditorialMedia = {
  src: string;
  intrinsicDimensions: { width: number; height: number } | null;
};
/** Synchronous, deterministic dependency. No network or storage implementation here. */
export type EditorialMediaResolver = (
  reference: Readonly<EditorialMediaReference>,
) => RenderableEditorialMedia | null;
export type RendererDiagnostic = {
  code:
    | "IMAGE_ALT_MISSING"
    | "IMAGE_ALT_EMPTY"
    | "LINKED_IMAGE_ALT_EMPTY"
    | "MEDIA_UNAVAILABLE"
    | "MEDIA_DESCRIPTOR_INVALID";
  severity: "warning" | "error";
  path: string;
  message: string;
};
export type BodyImageResolution = {
  media: RenderableEditorialMedia | null;
  diagnostics: RendererDiagnostic[];
};

/** Explicit legacy review passthrough, never a public-media migration strategy. */
export const originalSourceReviewResolver: EditorialMediaResolver = (reference) => ({
  src: reference.originalUrl,
  intrinsicDimensions: reference.sourceDimensions,
});

export function resolveBodyImage(
  reference: EditorialMediaReference,
  resolver: EditorialMediaResolver,
  path: string,
): BodyImageResolution {
  const diagnostics: RendererDiagnostic[] = [];
  const issue = (
    code: RendererDiagnostic["code"],
    message: string,
    severity: RendererDiagnostic["severity"] = "error",
  ) => diagnostics.push({ code, severity, path, message });
  if (reference.alt === null || (reference.alt !== "" && !reference.alt.trim())) {
    issue(
      "IMAGE_ALT_MISSING",
      "Missing meaningful source alt; image withheld for accessibility review",
    );
    return { media: null, diagnostics };
  }
  if (reference.alt === "") {
    if (reference.link) {
      issue(
        "LINKED_IMAGE_ALT_EMPTY",
        "Linked image has no accessible link name; image/link withheld",
      );
      return { media: null, diagnostics };
    }
    issue(
      "IMAGE_ALT_EMPTY",
      "Source explicitly supplies empty alt; decorative intent still needs editorial review",
      "warning",
    );
  }
  let result: RenderableEditorialMedia | null;
  try {
    result = resolver(reference);
  } catch {
    issue("MEDIA_UNAVAILABLE", "Media resolver failed; image withheld");
    return { media: null, diagnostics };
  }
  if (result === null) {
    issue("MEDIA_UNAVAILABLE", "Media is unresolved; image withheld");
    return { media: null, diagnostics };
  }
  // Resolver output is another boundary. Pick fields explicitly, never spread into DOM.
  if (
    !result ||
    typeof result !== "object" ||
    typeof result.src !== "string" ||
    !isDocumentWebUrl(result.src) ||
    (result.intrinsicDimensions !== null &&
      (!result.intrinsicDimensions ||
        !Number.isSafeInteger(result.intrinsicDimensions.width) ||
        result.intrinsicDimensions.width <= 0 ||
        !Number.isSafeInteger(result.intrinsicDimensions.height) ||
        result.intrinsicDimensions.height <= 0))
  ) {
    issue("MEDIA_DESCRIPTOR_INVALID", "Invalid media URL or intrinsic dimensions; image withheld");
    return { media: null, diagnostics };
  }
  return {
    media: {
      src: result.src,
      intrinsicDimensions:
        result.intrinsicDimensions === null
          ? null
          : {
              width: result.intrinsicDimensions.width,
              height: result.intrinsicDimensions.height,
            },
    },
    diagnostics,
  };
}

/** Review findings only: never authorization/publication. Use the same pure resolver as rendering. */
export function inspectEditorialRendering(
  document: EditorialDocument,
  resolver: EditorialMediaResolver,
): RendererDiagnostic[] {
  return document.blocks.flatMap((block, index) =>
    block.type === "image"
      ? resolveBodyImage(block.media, resolver, `blocks.${index}.media`).diagnostics
      : [],
  );
}
