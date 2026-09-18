import { useRef, useState } from "react";
import type { OrganizationHighlight } from "../../content/domain/archive";
import { nativeMediaUrl, uploadNativeImage } from "../../admin/media";
import { AdminButton } from "./common";

/** "Destaques do trabalho": an optional, ordered list of external-work
 * cards (title + author-managed thumbnail + external link). Each item's
 * thumbnail reuses the same native-image upload flow as OrganizationLogoEditor
 * — never fetched/scraped from the destination URL. Public order matches
 * this list's order exactly (see public-organizations/OrganizationPage.tsx). */
export function OrganizationHighlightsEditor({
  highlights,
  servingOrigin,
  disabled,
  onChange,
}: {
  highlights: OrganizationHighlight[];
  servingOrigin: string;
  disabled: boolean;
  onChange: (next: OrganizationHighlight[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");

  function update(index: number, patch: Partial<OrganizationHighlight>) {
    if (disabled) return;
    onChange(highlights.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  // The visible title is the link's accessible name on the public card (see
  // OrganizationPage.tsx, where the thumbnail is decorative alt=""), so there
  // is no separate author-facing accessibility-description field — the
  // native-image contract's required thumbnail.alt is simply kept in sync
  // with the trimmed title here (and re-derived server-side regardless).
  function updateTitle(index: number, title: string) {
    if (disabled) return;
    onChange(
      highlights.map((item, i) =>
        i === index
          ? { ...item, title, thumbnail: { ...item.thumbnail, alt: title.trim() } }
          : item,
      ),
    );
  }

  function remove(index: number) {
    if (disabled) return;
    onChange(highlights.filter((_, i) => i !== index));
  }

  function move(index: number, direction: -1 | 1) {
    if (disabled) return;
    const target = index + direction;
    if (target < 0 || target >= highlights.length) return;
    const next = [...highlights];
    const [item] = next.splice(index, 1);
    if (!item) return;
    next.splice(target, 0, item);
    onChange(next);
  }

  return (
    <section className="border-y border-rule py-5" aria-labelledby="organization-highlights-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="organization-highlights-title" className="text-sm font-semibold">
            Destaques do trabalho
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Opcional. Cartões com miniatura e título que linkam para fora (YouTube, Instagram,
            Drive, PDFs, matérias etc.) — nunca um player ou embed nesta página.
          </p>
        </div>
        <AdminButton
          type="button"
          disabled={disabled || uploading}
          onClick={() => input.current?.click()}
        >
          Adicionar destaque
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
            onChange([
              ...highlights,
              {
                title: "",
                thumbnail: {
                  mediaId: result.mediaId,
                  alt: "",
                  sourceDimensions: { width: result.width, height: result.height },
                },
                url: "",
              },
            ]);
          } catch (cause) {
            setError(
              cause instanceof Error ? cause.message : "Não foi possível enviar a miniatura.",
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
          Enviando miniatura{progress === null ? "…" : `… ${progress}%`}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {highlights.length ? (
        <ol className="mt-5 space-y-5">
          {highlights.map((item, index) => (
            <li
              key={`${item.thumbnail.mediaId}:${index}`}
              className="grid gap-4 border-t border-rule pt-4 sm:grid-cols-[120px_1fr]"
            >
              <img
                src={nativeMediaUrl(servingOrigin, item.thumbnail.mediaId)}
                alt=""
                width={item.thumbnail.sourceDimensions.width}
                height={item.thumbnail.sourceDimensions.height}
                className="h-24 w-full border border-rule object-cover"
              />
              <div className="space-y-3">
                <label className="block text-sm">
                  Título
                  <input
                    value={item.title}
                    disabled={disabled}
                    maxLength={200}
                    onChange={(event) => updateTitle(index, event.target.value)}
                    className="mt-1 min-h-11 w-full border border-rule px-3 font-normal"
                  />
                </label>
                <label className="block text-sm">
                  Link externo
                  <input
                    value={item.url}
                    disabled={disabled}
                    type="url"
                    placeholder="https://…"
                    onChange={(event) => update(index, { url: event.target.value })}
                    className="mt-1 min-h-11 w-full border border-rule px-3 font-normal"
                  />
                </label>
                <div className="flex flex-wrap gap-3">
                  <AdminButton
                    type="button"
                    disabled={disabled || index === 0}
                    onClick={() => move(index, -1)}
                  >
                    Mover para cima
                  </AdminButton>
                  <AdminButton
                    type="button"
                    disabled={disabled || index === highlights.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    Mover para baixo
                  </AdminButton>
                  <AdminButton
                    type="button"
                    variant="ghost"
                    disabled={disabled}
                    onClick={() => remove(index)}
                  >
                    Remover
                  </AdminButton>
                </div>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-5 text-sm text-muted-foreground">Nenhum destaque adicionado.</p>
      )}
    </section>
  );
}
