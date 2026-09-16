import { useRef, useState } from "react";
import type { ArticleCoverImage } from "../../content/domain/archive";
import type { MediaReviewChoice } from "../../admin/media";
import { nativeMediaUrl, uploadNativeImage } from "../../admin/media";
import { AdminButton } from "./common";

type Props = {
  cover: ArticleCoverImage | null;
  review: MediaReviewChoice | undefined;
  servingOrigin: string;
  disabled: boolean;
  onChange: (cover: ArticleCoverImage | null, seed?: MediaReviewChoice) => void;
  target?: string;
};

export function CoverEditor({
  cover,
  review,
  servingOrigin,
  disabled,
  onChange,
  target = "article.cover",
}: Props) {
  const input = useRef<HTMLInputElement>(null);
  const uploadInFlight = useRef(false);
  const [pending, setPending] = useState<ArticleCoverImage | null>(null);
  const [pendingAlt, setPendingAlt] = useState("");
  const [pendingRights, setPendingRights] = useState(false);
  const [pendingAccessibility, setPendingAccessibility] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");

  const seed = (
    value: ArticleCoverImage,
    rightsConfirmed: boolean,
    accessibilityConfirmed: boolean,
  ): MediaReviewChoice => ({
    target,
    mediaId: value.mediaId,
    alt: value.alt,
    rightsConfirmed,
    accessibilityConfirmed,
  });

  return (
    <section className="mt-8 border-y border-rule py-5" aria-labelledby="cover-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="cover-title" className="text-sm font-semibold">
            Imagem de capa
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Aparece no artigo e no compartilhamento social. Sem recorte automático.
          </p>
        </div>
        <AdminButton
          type="button"
          disabled={disabled || uploading}
          onClick={() => input.current?.click()}
        >
          {cover ? "Substituir capa" : "Enviar capa"}
        </AdminButton>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        disabled={disabled || uploading}
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file || disabled || uploadInFlight.current) return;
          uploadInFlight.current = true;
          setUploading(true);
          setError("");
          try {
            const result = await uploadNativeImage(file, setProgress);
            setPending({
              mediaId: result.mediaId,
              alt: "",
              sourceDimensions: { width: result.width, height: result.height },
            });
            setPendingAlt("");
            setPendingRights(false);
            setPendingAccessibility(false);
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : "Não foi possível enviar a capa.");
          } finally {
            uploadInFlight.current = false;
            setUploading(false);
            setProgress(null);
          }
        }}
      />
      {uploading && (
        <p role="status" className="mt-4 text-sm">
          Enviando capa{progress === null ? "…" : `… ${progress}%`}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error}
        </p>
      )}
      {pending && (
        <div className="mt-5 grid gap-5 md:grid-cols-[220px_1fr]">
          <img
            src={nativeMediaUrl(servingOrigin, pending.mediaId)}
            alt=""
            width={pending.sourceDimensions.width}
            height={pending.sourceDimensions.height}
            className="h-auto w-full border border-rule object-cover"
          />
          <div className="space-y-4">
            <label className="block text-sm">
              Descrição da capa
              <textarea
                value={pendingAlt}
                disabled={disabled}
                onChange={(event) => {
                  if (disabled) return;
                  setPendingAlt(event.target.value);
                  setPendingAccessibility(false);
                }}
                className="mt-2 min-h-20 w-full border border-rule p-3"
              />
            </label>
            <ReviewChecks
              rights={pendingRights}
              accessibility={pendingAccessibility}
              setRights={setPendingRights}
              setAccessibility={setPendingAccessibility}
              disabled={disabled}
            />
            <div className="flex flex-wrap gap-3">
              <AdminButton
                type="button"
                primary
                disabled={disabled || !pendingAlt.trim() || !pendingRights || !pendingAccessibility}
                onClick={() => {
                  if (disabled) return;
                  const value = { ...pending, alt: pendingAlt.trim() };
                  onChange(value, seed(value, true, true));
                  setPending(null);
                }}
              >
                Usar como capa
              </AdminButton>
              <AdminButton
                type="button"
                disabled={disabled}
                onClick={() => {
                  if (!disabled) setPending(null);
                }}
              >
                Cancelar
              </AdminButton>
            </div>
          </div>
        </div>
      )}
      {cover && !pending && (
        <div className="mt-5 grid gap-5 md:grid-cols-[220px_1fr]">
          <img
            src={nativeMediaUrl(servingOrigin, cover.mediaId)}
            alt={cover.alt}
            width={cover.sourceDimensions.width}
            height={cover.sourceDimensions.height}
            className="h-auto w-full border border-rule object-cover"
          />
          <div className="space-y-4">
            <label className="block text-sm">
              Descrição da capa
              <textarea
                value={cover.alt}
                disabled={disabled}
                onChange={(event) => {
                  if (disabled) return;
                  const value = { ...cover, alt: event.target.value };
                  onChange(value, seed(value, review?.rightsConfirmed ?? false, false));
                }}
                className="mt-2 min-h-20 w-full border border-rule p-3"
              />
            </label>
            <ReviewChecks
              rights={review?.rightsConfirmed ?? false}
              accessibility={review?.accessibilityConfirmed ?? false}
              setRights={(checked) => {
                if (!disabled)
                  onChange(cover, seed(cover, checked, review?.accessibilityConfirmed ?? false));
              }}
              setAccessibility={(checked) => {
                if (!disabled)
                  onChange(cover, seed(cover, review?.rightsConfirmed ?? false, checked));
              }}
              disabled={disabled}
            />
            <AdminButton
              type="button"
              variant="ghost"
              disabled={disabled}
              onClick={() => {
                if (!disabled) onChange(null);
              }}
            >
              Remover capa
            </AdminButton>
          </div>
        </div>
      )}
    </section>
  );
}

function ReviewChecks({
  rights,
  accessibility,
  setRights,
  setAccessibility,
  disabled,
}: {
  rights: boolean;
  accessibility: boolean;
  setRights: (checked: boolean) => void;
  setAccessibility: (checked: boolean) => void;
  disabled: boolean;
}) {
  return (
    <div className="space-y-3">
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          checked={accessibility}
          disabled={disabled}
          onChange={(e) => {
            if (!disabled) setAccessibility(e.target.checked);
          }}
        />
        Revisei a descrição acessível desta capa.
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          checked={rights}
          disabled={disabled}
          onChange={(e) => {
            if (!disabled) setRights(e.target.checked);
          }}
        />
        Confirmo que a MM Editorial tem direito de usar esta imagem.
      </label>
    </div>
  );
}
