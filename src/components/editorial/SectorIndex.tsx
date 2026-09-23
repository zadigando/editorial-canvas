import { ThreadRule } from "./EditorialThread";
import { Reveal } from "./Reveal";

type SectorIndexProps = {
  id?: string;
  /** Rótulo do fio editorial (sem número de capítulo). */
  label: string;
  heading: string;
  support: string;
  sectors: readonly string[];
};

/**
 * ÍNDICE DE SETORES — a amplitude da trajetória da MM como composição
 * tipográfica, não como cartões, ícones ou etiquetas: os setores correm em
 * texto corrido na serifada de display (mesma `display-lg` do título de
 * Quem Somos), como um sumário impresso, cada um precedido por um pequeno
 * índice monoespaçado em laranja (`text-brand-accent`, o laranja com
 * contraste AA — acento, nunca preenchimento).
 *
 * Deliberadamente distinto da faixa laranja de frentes (CapabilityStrip:
 * grotesca sobre laranja, separadores "|", links) — aqui é serifada sobre
 * fundo claro, sem links e sem hover: nenhum significado depende de hover.
 *
 * Acessibilidade: lista semântica (`<ol role="list">` — o role explícito
 * preserva a semântica de lista no Safari mesmo com `list-style: none`);
 * os números são decorativos (`aria-hidden`), então o leitor de tela ouve
 * só os 13 nomes. Cada nome é um bloco indivisível (`whitespace-nowrap`):
 * a quebra de linha acontece sempre ENTRE setores, nunca no meio de um
 * rótulo — o mais longo ("Sustentabilidade") cabe inteiro no piso de
 * `display-lg` (2rem) na menor largura de celular. Movimento: só o
 * `Reveal` já existente, que respeita `prefers-reduced-motion`.
 */
export function SectorIndex({ id, label, heading, support, sectors }: SectorIndexProps) {
  const headingId = id ? `${id}-titulo` : undefined;
  return (
    <section id={id} aria-labelledby={headingId} className="shell pt-10 pb-8 md:pt-14 md:pb-12">
      <ThreadRule label={label} />
      <div className="mt-8 editorial-grid md:mt-10">
        <Reveal className="col-span-4 md:col-span-6 lg:col-span-6">
          <h2 id={headingId} className="display-md">
            {heading}
          </h2>
        </Reveal>
        <Reveal
          delay={60}
          className="col-span-4 md:col-span-6 lg:col-span-5 lg:col-start-8 lg:self-end"
        >
          <p className="body-text max-w-lg text-muted-foreground">{support}</p>
        </Reveal>
      </div>
      <Reveal delay={120}>
        <ol
          role="list"
          className="mt-10 flex flex-wrap items-baseline gap-x-5 gap-y-3 border-t border-rule pt-8 md:mt-14 md:gap-x-8 md:gap-y-4 md:pt-10 lg:gap-x-10"
        >
          {sectors.map((sector, index) => (
            <li key={sector} className="flex items-start gap-1.5 md:gap-2">
              <span
                aria-hidden
                className="font-meta mt-[0.35em] text-[0.6875rem] tracking-[0.08em] text-brand-accent md:text-xs"
              >
                {String(index + 1).padStart(2, "0")}
              </span>
              <span className="display-lg whitespace-nowrap">{sector}</span>
            </li>
          ))}
        </ol>
      </Reveal>
    </section>
  );
}
