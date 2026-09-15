import { cn } from "@/lib/utils";

type EditorialImagePlaceholderProps = {
  /** Rótulo principal — varia por posição (ex.: "Retrato institucional"). */
  label: string;
  /** Segunda linha, opcional — reforça que o valor ainda está pendente. */
  note?: string;
  /**
   * `"fill"` abre mão de uma proporção própria (`h-full w-full`) e deixa o
   * container pai definir a caixa — para encaixar em um espaço já
   * dimensionado (ex.: o painel da Capa), em vez de forçar sua própria
   * `aspect-ratio` ali dentro.
   */
  aspect?: "portrait" | "landscape" | "square" | "fill";
  /**
   * Tom do acento (régua/cantos) — `"brand"` (laranja, padrão, idêntico ao
   * comportamento anterior) ou `"terracotta"` (rodada de feedback ABAV:
   * tom de apoio pedido por Marta, usado deliberadamente nos placeholders
   * da Home para que a combinação seja avaliável — ver styles.css). Nunca
   * muda o rótulo/nota, só o acento decorativo — ver nota de contraste
   * logo abaixo, no `<p>` do rótulo.
   */
  tone?: "brand" | "terracotta";
  className?: string;
};

const aspectClass = {
  portrait: "aspect-[4/5]",
  landscape: "aspect-[8/5]",
  square: "aspect-square",
  fill: "h-full w-full",
} as const;

const toneClass = {
  brand: { rule: "bg-brand", corner: "border-brand-accent" },
  terracotta: { rule: "bg-terracotta", corner: "border-terracotta" },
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
  tone = "brand",
  className,
}: EditorialImagePlaceholderProps) {
  const accent = toneClass[tone];
  return (
    <div
      className={cn("relative w-full border border-rule bg-muted", aspectClass[aspect], className)}
    >
      <span aria-hidden className={cn("absolute inset-x-0 top-0 h-[3px]", accent.rule)} />
      <span
        aria-hidden
        className={cn("absolute top-3 left-3 h-4 w-4 border-t-2 border-l-2", accent.corner)}
      />
      <span
        aria-hidden
        className={cn("absolute top-3 right-3 h-4 w-4 border-t-2 border-r-2", accent.corner)}
      />
      <span
        aria-hidden
        className={cn("absolute bottom-3 left-3 h-4 w-4 border-b-2 border-l-2", accent.corner)}
      />
      <span
        aria-hidden
        className={cn("absolute bottom-3 right-3 h-4 w-4 border-b-2 border-r-2", accent.corner)}
      />
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center">
        {/* Rótulo real (não decorativo) sempre usa --brand-accent, nunca
            --brand-terracotta: a nota de PALETA OFICIAL em styles.css
            documenta que o terracota tem só ~3.6:1 de contraste como texto
            pequeno sobre fundo claro (abaixo de AA) — exatamente o caso
            deste `<p>` sobre bg-muted. O terracota do tom "terracotta"
            continua visível na régua/cantos decorativos acima (aria-hidden,
            sem exigência de contraste de texto); o rótulo em si reutiliza o
            mesmo laranja escurecido com AA garantido já usado pelo tom
            "brand" — evita criar um segundo tom de terracota só para texto. */}
        <p className="meta text-brand-accent">{label}</p>
        {note ? <p className="meta">{note}</p> : null}
      </div>
    </div>
  );
}
