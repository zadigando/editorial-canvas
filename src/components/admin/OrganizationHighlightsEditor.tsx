import { useRef, useState } from "react";
import { ImageUp } from "lucide-react";
import type { OrganizationHighlight } from "../../content/domain/archive";
import { nativeMediaUrl, uploadNativeImage } from "../../admin/media";
import { AdminButton, MediaReviewChecks } from "./common";

export type OrganizationHighlightReview = {
  mediaId: string;
  rightsConfirmed: boolean;
  accessibilityConfirmed: boolean;
};

const unconfirmedReview = (mediaId: string): OrganizationHighlightReview => ({
  mediaId,
  rightsConfirmed: false,
  accessibilityConfirmed: false,
});

/** "Destaques do trabalho": an optional, ordered list of external-work
 * cards (title + author-managed thumbnail + external link). Each item's
 * thumbnail reuses the same native-image upload flow as OrganizationLogoEditor
 * — never fetched/scraped from the destination URL. Public order matches
 * this list's order exactly (see public-organizations/OrganizationPage.tsx).
 *
 * The thumbnail can be replaced in place without recreating the card: the
 * existing image itself is the trigger (no second permanent button), and a
 * replacement only ever applies after a fresh accessibility/usage-rights
 * confirmation for the NEW image — the old image's confirmation never
 * carries over (new mediaId = new review, same invariant
 * OrganizationLogoEditor already enforces for the logo). */
export function OrganizationHighlightsEditor({
  highlights,
  highlightsReview,
  servingOrigin,
  disabled,
  onChange,
}: {
  highlights: OrganizationHighlight[];
  /** Parallel to `highlights` (same order/length) — see
   * organizationHighlightsReviewWrites for how this is persisted. */
  highlightsReview: OrganizationHighlightReview[];
  servingOrigin: string;
  disabled: boolean;
  onChange: (next: OrganizationHighlight[], nextReview: OrganizationHighlightReview[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  // null => the file chosen next is a brand-new highlight ("Adicionar
  // destaque"); a number => it replaces that highlight's thumbnail only.
  // One shared hidden <input>, like the add-only flow already had — a
  // second file input would be a second, parallel upload mechanism for the
  // exact same action, which is exactly what reusing uploadNativeImage here
  // is meant to avoid.
  const replaceTarget = useRef<number | null>(null);
  const inFlight = useRef(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<{
    index: number;
    mediaId: string;
    width: number;
    height: number;
  } | null>(null);
  const [pendingRights, setPendingRights] = useState(false);
  const [pendingAccessibility, setPendingAccessibility] = useState(false);

  function update(index: number, patch: Partial<OrganizationHighlight>) {
    if (disabled) return;
    onChange(
      highlights.map((item, i) => (i === index ? { ...item, ...patch } : item)),
      highlightsReview,
    );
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
      highlightsReview,
    );
  }

  function remove(index: number) {
    if (disabled) return;
    // A pending replace panel is addressed by index; removing any item can
    // shift which highlight a later index now refers to, so any open panel
    // is closed rather than risk it silently re-attaching to the wrong one.
    setPending(null);
    onChange(
      highlights.filter((_, i) => i !== index),
      highlightsReview.filter((_, i) => i !== index),
    );
  }

  function move(index: number, direction: -1 | 1) {
    if (disabled) return;
    const target = index + direction;
    if (target < 0 || target >= highlights.length) return;
    const nextHighlights = [...highlights];
    const [item] = nextHighlights.splice(index, 1);
    if (!item) return;
    nextHighlights.splice(target, 0, item);
    const nextReview = [...highlightsReview];
    const [review] = nextReview.splice(index, 1);
    if (review) nextReview.splice(target, 0, review);
    // Same index-drift reasoning as remove() — close any open panel rather
    // than let it silently re-attach to whichever highlight now sits at
    // that position. The review itself travels WITH its highlight (same
    // splice), since nothing about the image or its review actually
    // changed — only where the card sits in the list.
    setPending(null);
    onChange(nextHighlights, nextReview);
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
          onClick={() => {
            replaceTarget.current = null;
            input.current?.click();
          }}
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
          const index = replaceTarget.current;
          event.target.value = "";
          replaceTarget.current = null;
          if (!file || disabled || inFlight.current) return;
          inFlight.current = true;
          setUploading(true);
          setError("");
          try {
            const result = await uploadNativeImage(file, setProgress);
            if (index === null) {
              onChange(
                [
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
                ],
                [...highlightsReview, unconfirmedReview(result.mediaId)],
              );
            } else {
              setPending({
                index,
                mediaId: result.mediaId,
                width: result.width,
                height: result.height,
              });
              setPendingRights(false);
              setPendingAccessibility(false);
            }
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
          Enviando imagem{progress === null ? "…" : `… ${progress}%`}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {highlights.length ? (
        <ol className="mt-5 space-y-5">
          {highlights.map((item, index) => {
            const isPending = pending?.index === index;
            const title = item.title.trim();
            return (
              <li
                key={`${item.thumbnail.mediaId}:${index}`}
                className="grid gap-4 border-t border-rule pt-4 sm:grid-cols-[120px_1fr]"
              >
                <button
                  type="button"
                  disabled={disabled || uploading}
                  aria-label={title ? `Substituir imagem de "${title}"` : "Substituir imagem"}
                  onClick={() => {
                    replaceTarget.current = index;
                    input.current?.click();
                  }}
                  className="group relative block h-24 w-full overflow-hidden border border-rule focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:cursor-not-allowed"
                >
                  <img
                    src={nativeMediaUrl(servingOrigin, item.thumbnail.mediaId)}
                    alt=""
                    width={item.thumbnail.sourceDimensions.width}
                    height={item.thumbnail.sourceDimensions.height}
                    className="h-full w-full object-cover"
                  />
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-0 flex cursor-pointer items-center justify-center bg-background/0 opacity-0 transition-opacity group-hover:bg-background/70 group-hover:opacity-100 group-focus-visible:bg-background/70 group-focus-visible:opacity-100"
                  >
                    <ImageUp className="size-5 text-foreground" />
                  </span>
                </button>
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
                {isPending && pending ? (
                  <div className="space-y-4 border border-rule p-4 sm:col-span-2">
                    <p className="text-sm font-semibold">Nova imagem para este destaque</p>
                    <div className="grid gap-4 sm:grid-cols-[120px_1fr]">
                      <img
                        src={nativeMediaUrl(servingOrigin, pending.mediaId)}
                        alt=""
                        width={pending.width}
                        height={pending.height}
                        className="h-24 w-full border border-rule object-cover"
                      />
                      <div className="space-y-3">
                        <p className="text-sm text-muted-foreground">
                          A descrição acessível desta imagem será o título do destaque:{" "}
                          <span className="font-semibold text-foreground">
                            {title || "(sem título definido)"}
                          </span>
                        </p>
                        <MediaReviewChecks
                          rights={pendingRights}
                          accessibility={pendingAccessibility}
                          disabled={disabled}
                          setRights={setPendingRights}
                          setAccessibility={setPendingAccessibility}
                        />
                        <div className="flex gap-3">
                          <AdminButton
                            type="button"
                            primary
                            disabled={disabled || !pendingRights || !pendingAccessibility}
                            onClick={() => {
                              if (disabled) return;
                              onChange(
                                highlights.map((h, i) =>
                                  i === index
                                    ? {
                                        ...h,
                                        thumbnail: {
                                          mediaId: pending.mediaId,
                                          alt: h.title.trim(),
                                          sourceDimensions: {
                                            width: pending.width,
                                            height: pending.height,
                                          },
                                        },
                                      }
                                    : h,
                                ),
                                highlightsReview.map((review, i) =>
                                  i === index
                                    ? {
                                        mediaId: pending.mediaId,
                                        rightsConfirmed: true,
                                        accessibilityConfirmed: true,
                                      }
                                    : review,
                                ),
                              );
                              setPending(null);
                            }}
                          >
                            Usar esta imagem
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
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="mt-5 text-sm text-muted-foreground">Nenhum destaque adicionado.</p>
      )}
    </section>
  );
}
