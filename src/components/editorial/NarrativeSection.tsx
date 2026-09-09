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
          {lead ? (
            <p className={cn("lede text-foreground", title && "mt-6")}>{lead}</p>
          ) : null}
          {children ? <div className={cn(title || lead ? "mt-8" : "")}>{children}</div> : null}
        </Reveal>

        {aside ? (
          <Reveal className={cn(asideWidth[width])} delay={100}>
            {aside}
          </Reveal>
        ) : null}
      </div>
    </section>
  );
}
