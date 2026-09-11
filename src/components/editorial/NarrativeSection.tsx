import type { ReactNode } from "react";
import { Reveal } from "./Reveal";
import { cn } from "@/lib/utils";

/**
 * NARRATIVE SECTION — bloco narrativo da Home.
 * Não é um bloco de texto centralizado: cada capítulo ocupa uma posição
 * diferente da grade de 12 colunas, mantendo o fio contínuo entre eles.
 */
export type NarrativeWidth = "column" | "wide" | "split" | "aside" | "full";

type NarrativeSectionProps = {
  index?: string;
  label: string;
  /** Título do capítulo — discreto, jamais heading gigante institucional. */
  title?: string;
  lead?: string;
  children?: ReactNode;
  aside?: ReactNode;
  width?: NarrativeWidth;
  className?: string;
  id?: string;
  /**
   * Lado visual do `aside` em relação ao corpo (lead/children), a partir
   * de `lg`. Padrão `"end"` — comportamento inalterado de sempre (ordem
   * visual marcação → corpo → aside, a única que este componente já
   * suportava). `"start"` usa `order` (não `col-start`, para não
   * recalcular a matemática de grade por `width`): o `aside` recebe
   * `lg:order-first`, tornando-se o primeiro item visual da grade a
   * partir de `lg` — a marcação de capítulo (que não tem `order` próprio,
   * portanto fica em `order: 0`, o padrão) deixa de ser visualmente a
   * primeira coluna nesse caso, produzindo a ordem visual
   * aside → marcação → corpo (confirmado em navegador; ver os
   * screenshots do capítulo 02/04 no relatório desta evolução). Abaixo de
   * `lg`, nada disso se aplica: a ordem do DOM prevalece sempre (marcação
   * → corpo → aside) — inverter em telas pequenas criaria uma coluna
   * vazia ou uma imagem antes do texto que a justifica, o que a própria
   * tarefa que introduziu esta prop pede para evitar.
   */
  asideSide?: "start" | "end";
};

const bodyWidth: Record<NarrativeWidth, string> = {
  column: "col-span-4 md:col-span-4 lg:col-span-5 lg:col-start-4",
  wide: "col-span-4 md:col-span-6 lg:col-span-8 lg:col-start-3",
  split: "col-span-4 md:col-span-3 lg:col-span-5",
  aside: "col-span-4 md:col-span-4 lg:col-span-6 lg:col-start-2",
  full: "col-span-4 md:col-span-6 lg:col-span-12",
};

const asideWidth: Record<NarrativeWidth, string> = {
  column: "col-span-4 md:col-span-2 lg:col-span-3",
  wide: "col-span-4 md:col-span-6 lg:col-span-10 lg:col-start-3",
  split: "col-span-4 md:col-span-3 lg:col-span-6 lg:col-start-7",
  aside: "col-span-4 md:col-span-2 lg:col-span-4",
  full: "col-span-4 md:col-span-6 lg:col-span-12",
};

export function NarrativeSection({
  index,
  label,
  title,
  lead,
  children,
  aside,
  width = "column",
  className,
  id,
  asideSide = "end",
}: NarrativeSectionProps) {
  return (
    <section id={id} className={cn("shell py-16 md:py-24", className)}>
      <div className="editorial-grid">
        <div className="col-span-4 md:col-span-2 lg:col-span-2">
          <div className="sticky top-24 flex items-baseline gap-3 border-t border-rule pt-3">
            {index ? (
              <span className="chapter-marker chapter-number shrink-0 text-brand-accent">
                {index}
              </span>
            ) : null}
            <span className={index ? "chapter-marker" : "meta-lg"}>{label}</span>
          </div>
        </div>

        <Reveal className={cn(bodyWidth[width], "lg:col-start-auto")}>
          {title ? <h2 className="display-md">{title}</h2> : null}
          {lead ? <p className={cn("lede text-foreground", title && "mt-6")}>{lead}</p> : null}
          {children ? <div className={cn(title || lead ? "mt-8" : "")}>{children}</div> : null}
        </Reveal>

        {aside ? (
          <Reveal
            className={cn(asideWidth[width], asideSide === "start" && "lg:order-first")}
            delay={100}
          >
            {aside}
          </Reveal>
        ) : null}
      </div>
    </section>
  );
}
