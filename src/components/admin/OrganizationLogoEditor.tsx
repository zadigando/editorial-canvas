import { useRef, useState } from "react";
import type { OrganizationLogoImage } from "../../content/domain/archive";
import { nativeMediaUrl, uploadNativeImage } from "../../admin/media";
import { AdminButton } from "./common";

type Review = { mediaId: string; rightsConfirmed: boolean; accessibilityConfirmed: boolean };

export function OrganizationLogoEditor({
  logo,
  review,
  servingOrigin,
  disabled,
  onChange,
}: {
  logo: OrganizationLogoImage | null;
  review: Review | null;
  servingOrigin: string;
  disabled: boolean;
  onChange: (logo: OrganizationLogoImage | null, review: Review | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const [pending, setPending] = useState<OrganizationLogoImage | null>(null);
  const [alt, setAlt] = useState("");
  const [rights, setRights] = useState(false);
  const [accessibility, setAccessibility] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");

  const updateReview = (next: Partial<Review>) => {
    if (!logo || disabled) return;
    onChange(logo, {
      mediaId: logo.mediaId,
      rightsConfirmed: review?.rightsConfirmed ?? false,
      accessibilityConfirmed: review?.accessibilityConfirmed ?? false,
      ...next,
    });
  };

  return (
    <section className="border-y border-rule py-5" aria-labelledby="organization-logo-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="organization-logo-title" className="text-sm font-semibold">
            Logotipo
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            JPEG, PNG ou WebP. Sem recorte automático.
          </p>
        </div>
        <AdminButton
          type="button"
          disabled={disabled || uploading}
          onClick={() => input.current?.click()}
        >
          {logo ? "Substituir logotipo" : "Enviar logotipo"}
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
          if (!file || disabled || inFlight.current) return;
          inFlight.current = true;
          setUploading(true);
          setError("");
          try {
            const result = await uploadNativeImage(file, setProgress);
            setPending({
              mediaId: result.mediaId,
              alt: "",
              sourceDimensions: { width: result.width, height: result.height },
            });
            setAlt("");
            setRights(false);
            setAccessibility(false);
          } catch (cause) {
            setError(
              cause instanceof Error ? cause.message : "Não foi possível enviar o logotipo.",
            );
          } finally {
            inFlight.current = false;
            setUploading(false);
            setProgress(null);
          }
        }}
      />
      {uploading ? (
        <p role="status" className="mt-4 text-sm">
          Enviando logotipo{progress === null ? "…" : `… ${progress}%`}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {pending ? (
        <div className="mt-5 grid gap-5 md:grid-cols-[220px_1fr]">
          <img
            src={nativeMediaUrl(servingOrigin, pending.mediaId)}
            alt=""
            width={pending.sourceDimensions.width}
            height={pending.sourceDimensions.height}
            className="max-h-32 w-auto max-w-full object-contain"
          />
          <div className="space-y-4">
            <label className="block text-sm">
              Descrição acessível
              <textarea
                value={alt}
                disabled={disabled}
                onChange={(event) => {
                  setAlt(event.target.value);
                  setAccessibility(false);
                }}
                className="mt-2 min-h-20 w-full border border-rule p-3"
              />
            </label>
            <ReviewChecks
              rights={rights}
              accessibility={accessibility}
              disabled={disabled}
              setRights={setRights}
              setAccessibility={setAccessibility}
            />
            <div className="flex gap-3">
              <AdminButton
                type="button"
                primary
                disabled={disabled || !alt.trim() || !rights || !accessibility}
                onClick={() => {
                  if (disabled) return;
                  const next = { ...pending, alt: alt.trim() };
                  onChange(next, {
                    mediaId: next.mediaId,
                    rightsConfirmed: true,
                    accessibilityConfirmed: true,
                  });
                  setPending(null);
                }}
              >
                Usar logotipo
              </AdminButton>
              <AdminButton
                type="button"
                disabled={disabled}
                onClick={() => !disabled && setPending(null)}
              >
                Cancelar
              </AdminButton>
            </div>
          </div>
        </div>
      ) : null}
      {logo && !pending ? (
        <div className="mt-5 grid gap-5 md:grid-cols-[220px_1fr]">
          <img
            src={nativeMediaUrl(servingOrigin, logo.mediaId)}
            alt={logo.alt}
            width={logo.sourceDimensions.width}
            height={logo.sourceDimensions.height}
            className="max-h-32 w-auto max-w-full object-contain"
          />
          <div className="space-y-4">
            <label className="block text-sm">
              Descrição acessível
              <textarea
                value={logo.alt}
                disabled={disabled}
                onChange={(event) => {
                  if (disabled) return;
                  const next = { ...logo, alt: event.target.value };
                  onChange(next, {
                    mediaId: next.mediaId,
                    rightsConfirmed: review?.rightsConfirmed ?? false,
                    accessibilityConfirmed: false,
                  });
                }}
                className="mt-2 min-h-20 w-full border border-rule p-3"
              />
            </label>
            <ReviewChecks
              rights={review?.rightsConfirmed ?? false}
              accessibility={review?.accessibilityConfirmed ?? false}
              disabled={disabled}
              setRights={(value) => updateReview({ rightsConfirmed: value })}
              setAccessibility={(value) => updateReview({ accessibilityConfirmed: value })}
            />
            <AdminButton
              type="button"
              variant="ghost"
              disabled={disabled}
              onClick={() => !disabled && onChange(null, null)}
            >
              Remover logotipo
            </AdminButton>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function ReviewChecks({
  rights,
  accessibility,
  disabled,
  setRights,
  setAccessibility,
}: {
  rights: boolean;
  accessibility: boolean;
  disabled: boolean;
  setRights: (value: boolean) => void;
  setAccessibility: (value: boolean) => void;
}) {
  return (
    <div className="space-y-3 text-sm">
      <label className="flex gap-3">
        <input
          type="checkbox"
          checked={accessibility}
          disabled={disabled}
          onChange={(event) => setAccessibility(event.target.checked)}
        />
        Revisei a descrição acessível do logotipo.
      </label>
      <label className="flex gap-3">
        <input
          type="checkbox"
          checked={rights}
          disabled={disabled}
          onChange={(event) => setRights(event.target.checked)}
        />
        A MM Editorial tem direito de usar este arquivo.
      </label>
    </div>
  );
}
