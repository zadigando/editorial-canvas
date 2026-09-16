import type { ArticleCoverImage } from "../content/domain/archive.ts";
import type { EditorialDocument } from "../content/domain/document.ts";
import { articleNativeMediaUsages } from "../content/article-media.ts";
import type { MediaReviewView } from "./contracts.ts";

export type NativeUploadResult = {
  mediaId: string;
  mimeType: "image/jpeg" | "image/png" | "image/webp";
  byteSize: number;
  width: number;
  height: number;
};

/** nativeMediaUrl() now lives in ../lib/media.ts (shared, not Admin-only —
 * public Case/Event pages need it too, without pulling in this module's
 * Admin-only upload/review logic). Re-exported here so existing Admin
 * imports keep working without churn. */
export { nativeMediaUrl } from "../lib/media.ts";

export function uploadNativeImage(
  file: File,
  onProgress?: (percentage: number | null) => void,
): Promise<NativeUploadResult> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", "/api/admin-media-upload");
    request.setRequestHeader("Content-Type", file.type);
    request.responseType = "json";
    request.upload.onprogress = (event) =>
      onProgress?.(event.lengthComputable ? Math.round((event.loaded / event.total) * 100) : null);
    request.onerror = () =>
      reject(new Error("Não foi possível enviar a imagem. Verifique sua conexão."));
    request.onload = () => {
      if (request.status === 200 || request.status === 201) {
        resolve(request.response as NativeUploadResult);
        return;
      }
      const code = (request.response as { error?: string } | null)?.error;
      reject(
        new Error(
          code === "too-large"
            ? "A imagem ultrapassa o limite de 10 MB."
            : code === "unsupported-type" || code === "invalid-image"
              ? "Use uma imagem JPEG, PNG ou WebP válida."
              : code === "authentication" || request.status === 401
                ? "Sua sessão não está disponível para enviar imagens. Entre novamente pelo acesso protegido."
                : "Não foi possível armazenar a imagem. Tente novamente em instantes.",
        ),
      );
    };
    request.send(file);
  });
}

export type MediaReviewChoice = Pick<
  MediaReviewView,
  "target" | "mediaId" | "rightsConfirmed" | "accessibilityConfirmed"
> & { alt: string | null };

/** Reconciles editor state against the canonical current target list. A
 * positional move cannot inherit confirmation because the target changes;
 * a different mediaId invalidates both decisions; a changed alt invalidates
 * accessibility while retaining rights for the same target/media identity. */
export function reconcileMediaReview(
  document: EditorialDocument,
  cover: ArticleCoverImage | null,
  previous: readonly MediaReviewChoice[],
  seed?: MediaReviewChoice,
  coverTarget = "article.cover",
): MediaReviewChoice[] {
  const before = new Map(previous.map((item) => [item.target, item]));
  return articleNativeMediaUsages({ cover: cover ?? undefined, document }).map((usage) => {
    const target = usage.target === "article.cover" ? coverTarget : usage.target;
    const candidate = seed?.target === target ? seed : before.get(target);
    const sameMedia = candidate?.mediaId === usage.mediaId;
    return {
      target,
      mediaId: usage.mediaId,
      alt: usage.alt,
      rightsConfirmed: !!candidate?.rightsConfirmed && sameMedia,
      accessibilityConfirmed:
        !!candidate?.accessibilityConfirmed && sameMedia && candidate.alt === usage.alt,
    };
  });
}
