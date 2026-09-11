import { cn } from "@/lib/utils";

type EditorialImagePlaceholderProps = {
  /** Rótulo principal — varia por posição (ex.: "Retrato institucional"). */
  label: string;
  /** Segunda linha, opcional — reforça que o valor ainda está pendente. */
  note?: string;
  aspect?: "portrait" | "landscape" | "square";
  className?: string;
};

const aspectClass = {
  portrait: "aspect-[4/5]",
  landscape: "aspect-[8/5]",
  square: "aspect-square",
} as const;

/**
 * PLACEHOLDER EDITORIAL DE IMAGEM — comunica à cliente onde fotografia real
 * (retratos, equipe, bastidores) vai entrar, sem fingir ser foto: nada de
 * stock, nada de imagem gerada, nada de wireframe cru tipo "AQUI VAI UMA
 * IMAGEM". Campo neutro (--brand-surface) com uma régua laranja no topo
 * (mesmo dispositivo de "régua editorial" de CapabilityStrip/Fio Editorial)
 * e cantos de moldura em laranja — um acento deliberado, não decoração
 * genérica. `--radius: 0` já é global; nada aqui arredonda.
 *
 * Ausente em produção final por construção: nenhum gate de ambiente mora
 * aqui — cada chamador decide visibilidade (ver showPresentationPreview em
 * routes/index.tsx e routes/quem-somos.tsx), exatamente como o resto deste
 * diretório mantém decisões de ambiente fora de componentes genéricos.
 *
 * Acessibilidade: só os elementos puramente decorativos (régua, cantos)
 * levam aria-hidden; o rótulo e a nota são texto real, lido normalmente —
 * nada duplicado, nada escondido da árvore de acessibilidade.
 */
export function EditorialImagePlaceholder({
  label,
  note,
  aspect = "portrait",
  className,
}: EditorialImagePlaceholderProps) {
  return (
    <div
      className={cn("relative w-full border border-rule bg-muted", aspectClass[aspect], className)}
    >
      <span aria-hidden className="absolute inset-x-0 top-0 h-[3px] bg-brand" />
      <span
        aria-hidden
        className="absolute top-3 left-3 h-4 w-4 border-t-2 border-l-2 border-brand-accent"
      />
      <span
        aria-hidden
        className="absolute top-3 right-3 h-4 w-4 border-t-2 border-r-2 border-brand-accent"
      />
      <span
        aria-hidden
        className="absolute bottom-3 left-3 h-4 w-4 border-b-2 border-l-2 border-brand-accent"
      />
      <span
        aria-hidden
        className="absolute bottom-3 right-3 h-4 w-4 border-b-2 border-r-2 border-brand-accent"
      />
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center">
        <p className="meta text-brand-accent">{label}</p>
        {note ? <p className="meta">{note}</p> : null}
      </div>
    </div>
  );
}
