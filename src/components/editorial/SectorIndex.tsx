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
 * RESPONSIVE HOTFIX (wrapping estável) — um `flex flex-wrap` de largura
 * natural deixava a quebra de linha inteiramente a cargo de quanto largura
 * sobrava, que varia por breakpoint e por rasterização de fonte da
 * plataforma: o mesmo índice de 13 setores podia virar 3/3/3/4 numa tela,
 * 4/4/5 noutra, 4/3/4/2 na do cliente — sem nenhuma delas ser "escolhida",
 * só o resultado de quanto coube. Abaixo de `sm` cada setor ocupa a
 * própria linha (`grid-cols-1`, a única opção segura numa tela estreita);
 * de `sm` a `lg` uma grade de duas colunas IGUAIS já cabe com folga em
 * qualquer combinação de vizinhos (verificado com os pares mais largos,
 * incluindo o que contém "Sustentabilidade").
 *
 * A partir de `lg` a lista volta a ser `flex flex-wrap`, mas com quebras
 * FORÇADAS em pontos fixos — nunca dependentes de quanto sobrou de
 * largura — usando um item invisível de `basis-full` depois de índices
 * específicos: `NORMAL_DESKTOP_BREAK_AFTER` (depois de 2, 5, 8 — visível só
 * entre `lg` e `2xl`) reproduz a composição 3/3/3/4 que já lia bem em
 * laptop/desktop comum; `LARGE_DESKTOP_BREAK_AFTER` (depois de 3, 7 —
 * visível a partir de `2xl`) reproduz 4/4/5 num monitor grande.
 *
 * REVISÃO (screenshots reais, monitor grande do dono do site) — duas
 * rodadas anteriores erraram na direção oposta: primeiro uma quebra
 * 3/3/2/3/2 (nunca órfã, mas com bem menos itens por linha do que o
 * layout aprovado); depois, mesmo já com 3/3/3/4 e 4/4/5 corretos, os
 * itens continuavam de largura NATURAL e agrupados à esquerda
 * (`justify-content` implícito = `flex-start`), sobrando um vão em branco
 * grande do lado direito de cada linha — visível de forma óbvia no
 * screenshot real. `lg:justify-between` resolve isso sem recriar cards
 * nem colunas de largura igual: dentro de CADA linha independente (o
 * comportamento de `justify-content` com `flex-wrap` já opera por linha,
 * não pela lista inteira), o primeiro item ancora a borda esquerda, o
 * último alcança a direita, e o espaço sobrando se distribui nos vãos
 * internos — a composição típografica ocupa a largura inteira, sem virar
 * uma grade. `SECTOR_FONT_SIZE` (abaixo) também subiu de volta para perto
 * do teto original de `display-lg` (era reduzido demais numa rodada
 * anterior) — o par "fonte quase no tamanho original" + `justify-between`
 * é o que preenche a seção sem depender de wrapping imprevisível. As duas
 * composições foram reverificadas com a largura real renderizada de cada
 * rótulo, escalada matematicamente para `SECTOR_FONT_SIZE` em cada
 * breakpoint — a linha mais cheia de cada composição ainda sobra >35px de
 * folga no ponto mais apertado do seu próprio intervalo (1024px para a
 * composição normal; 1536px, já com o gutter menor de `2xl:gap-x-6`, para
 * a grande). Não são ajustes finos para um monitor específico.
 *
 * Acessibilidade: lista semântica (`<ol role="list">` — o role explícito
 * preserva a semântica de lista no Safari mesmo com `list-style: none`);
 * os números são decorativos (`aria-hidden`), então o leitor de tela ouve
 * só os 13 nomes. Os itens de quebra forçada também são `aria-hidden` e
 * vazios — somem da árvore de acessibilidade, não contam como um 14º item.
 * Cada nome é um bloco indivisível (`whitespace-nowrap`): a quebra de
 * linha acontece sempre ENTRE setores, nunca no meio de um rótulo.
 * Movimento: só o `Reveal` já existente, que respeita
 * `prefers-reduced-motion`.
 */

/**
 * Tamanho de fonte LOCAL a este componente — nunca uma mudança na utility
 * global `display-lg` (`styles.css`), que continua servindo Quem Somos e
 * outros consumidores sem alteração. Mesma família/peso/altura de
 * linha/tracking de `display-lg` (a classe continua aplicada, só o
 * `font-size` é sobrescrito via `style` inline — a única forma de vencer o
 * cascade de forma previsível sem duplicar toda a utility). Responsivo via
 * `clamp()`, nunca um pixel fixo: piso 2rem, teto 3.9rem — pedido de
 * Marcel era só uma redução LEVE do teto original de `display-lg` (4.5rem);
 * uma rodada anterior reduziu demais (teto 3.25rem), lendo pequeno demais
 * na revisão em monitor real. 3.9rem fica perto do original, ainda grande
 * e expressivo, com folga suficiente (combinado a `lg:justify-between`,
 * ver comentário do componente) para os agrupamentos de 4-5 itens por
 * linha no desktop.
 */
const SECTOR_FONT_SIZE = "clamp(2rem, 4.8vw, 3.9rem)";

/**
 * Índices (0-based, na ordem de `sectors`) depois dos quais a listagem
 * força uma quebra de linha — ver comentário do componente.
 */
const NORMAL_DESKTOP_BREAK_AFTER = new Set([2, 5, 8]); // lg…2xl: 3/3/3/4
const LARGE_DESKTOP_BREAK_AFTER = new Set([3, 7]); // 2xl+: 4/4/5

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
          className="mt-10 grid grid-cols-1 items-baseline gap-x-5 gap-y-3 border-t border-rule pt-8 sm:grid-cols-2 sm:gap-x-8 sm:gap-y-4 md:mt-14 md:pt-10 lg:flex lg:flex-wrap lg:justify-between lg:gap-x-10 2xl:gap-x-6"
        >
          {sectors.flatMap((sector, index) => {
            const nodes = [
              <li key={sector} className="flex items-start gap-1.5 md:gap-2">
                <span
                  aria-hidden
                  className="font-meta mt-[0.35em] text-[0.6875rem] tracking-[0.08em] text-brand-accent md:text-xs"
                >
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span
                  className="display-lg whitespace-nowrap"
                  style={{ fontSize: SECTOR_FONT_SIZE }}
                >
                  {sector}
                </span>
              </li>,
            ];
            if (NORMAL_DESKTOP_BREAK_AFTER.has(index)) {
              nodes.push(
                <li
                  key={`${sector}-quebra-normal`}
                  aria-hidden
                  className="hidden basis-full lg:block 2xl:hidden"
                />,
              );
            }
            if (LARGE_DESKTOP_BREAK_AFTER.has(index)) {
              nodes.push(
                <li
                  key={`${sector}-quebra-grande`}
                  aria-hidden
                  className="hidden basis-full 2xl:block"
                />,
              );
            }
            return nodes;
          })}
        </ol>
      </Reveal>
    </section>
  );
}
