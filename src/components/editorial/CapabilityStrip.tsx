import { Link } from "@tanstack/react-router";
import { hashLinkProps } from "@/config/site";
import { Reveal } from "./Reveal";

export type CapabilityStripItem = {
  label: string;
  to: string;
  hash?: string;
};

type CapabilityStripProps = {
  id?: string;
  lead: string;
  items: CapabilityStripItem[];
};

/**
 * FAIXA DE CAPACIDADE — "o que a MM faz", logo após a Capa.
 *
 * Não é um sétimo capítulo numerado nem uma grade de cards ao estilo
 * SaaS/agência genérica — é uma faixa compacta e confiante que qualquer
 * visitante lê em segundos, antes mesmo de "Em circulação".
 *
 * Esta é a terceira versão do componente. A primeira era um campo preto
 * cheio; a segunda trocou isso por regras pretas grossas envolvendo um
 * fundo claro, com o laranja restrito a um selo pequeno e a um chip de
 * hover — a leitura de QA visual manual foi "correta, mas ainda sem
 * presença de marca suficiente logo após a Capa". Esta versão inverte a
 * decisão de propósito: o laranja de marca (`bg-brand`) passa a ser o
 * campo inteiro da faixa, não mais um acento pontual sobre fundo claro —
 * a mesma superfície sólida já estabelecida em MetricsStrip/MetricsPreview
 * (ver aqueles arquivos), reaproveitada aqui como o primeiro momento de
 * marca forte depois da Capa preta, criando ritmo (preto → laranja →
 * branco) antes de "Em circulação".
 *
 * Bordas/regras foram revisadas para fazer sentido sobre laranja, não
 * mantidas por inércia do tratamento anterior: a régua preta superior/
 * inferior de 2px foi removida — o próprio campo de cor já é a quebra de
 * seção (mesmo princípio de MetricsStrip, que também não tem borda), e
 * uma régua preta emoldurando um campo laranja pareceria um botão, não
 * uma faixa editorial. O separador "|" entre termos, antes cinza
 * (`text-rule`, que não foi desenhado para contraste sobre laranja),
 * passa a usar `--brand-on-accent` com opacidade reduzida — o mesmo
 * padrão "acento fixo com opacidade" que MetricsStrip já usa para texto
 * secundário sobre `bg-brand`.
 *
 * Todo texto sobre o campo laranja usa `--brand-on-accent` (preto fixo,
 * não `--foreground`/`--brand-accent`, que mudam de tom ou não têm
 * contraste garantido contra o laranja vívido, inclusive no tema escuro —
 * ver comentário de `--brand-on-accent` em styles.css). Preto sobre o
 * laranja vívido de `--brand-primary` mede ~8.5:1 de contraste (WCAG),
 * acima até do limiar AAA de 7:1 — a mesma dupla de tokens já validada em
 * MetricsStrip/MetricsPreview.
 *
 * O selo/seta antes do rótulo inverte para um quadrado preto com seta
 * laranja (`bg-[--brand-on-accent] text-brand`) — sobre um campo já
 * laranja, um selo também laranja desapareceria; a inversão preto/laranja
 * mantém a mesma ideia de "presença de marca em repouso" do desenho
 * anterior. O hover/foco de um termo segue a mesma inversão (chip preto,
 * texto laranja) em vez do antigo "chip laranja sobre fundo claro", pela
 * mesma razão.
 *
 * Cada termo agora é um link real (rota oficial de serviços /servicos +
 * âncora de sua seção) — a lista deixou de ser puramente decorativa desde
 * que a página institucional dedicada passou a existir. O mesmo tratamento
 * de foco/hover se aplica via `:focus-visible`, não só `:hover`, para que
 * a navegação por teclado tenha o mesmo sinal visual claro.
 */
export function CapabilityStrip({ id, lead, items }: CapabilityStripProps) {
  return (
    <section id={id} className="mt-8 bg-brand md:mt-10">
      <div className="shell py-7 md:py-9">
        <Reveal>
          <div className="flex items-baseline gap-3">
            <span
              aria-hidden
              className="inline-flex shrink-0 items-center bg-[color:var(--brand-on-accent)] px-2.5 py-1 text-xs font-bold text-brand"
            >
              →
            </span>
            <p className="font-meta text-sm uppercase tracking-[0.1em] text-[color:var(--brand-on-accent)] md:text-base">
              {lead}
            </p>
          </div>
          {/* Polish round (Marcel): flex-wrap sozinho produzia linhas
              desbalanceadas em desktop largo (ex.: 7+3) porque o wrap
              depende só da largura de cada rótulo. Em desktop (lg:),
              troca para um grid explícito de 5 colunas — os 10 itens
              (única lista real hoje) caem em exatamente duas linhas de
              5, sempre, independente da largura de cada rótulo. Abaixo de
              lg, permanece flex-wrap (colapso natural, nunca 5 colunas
              forçadas em telas estreitas). Ordem/rótulos/links/laranja
              intocados — só o mecanismo de quebra de linha muda.
              QA follow-up (Marcel): `grid-cols-5` fazia toda coluna ter a
              MESMA largura fixa (1/5 da faixa), forçando termos longos
              como "Assessoria de Imprensa"/"Comunicação Corporativa" a
              quebrar em duas linhas dentro da própria caixa. Trocado por
              `grid-cols-[repeat(5,max-content)]` — cada coluna assume a
              largura natural do seu próprio conteúdo (o maior item que
              cai nela), então nenhum rótulo é mais estreito do que
              precisa. `justify-between` distribui o espaço restante entre
              as 5 colunas em vez de um gap fixo, substituindo o antigo
              separador "|" por espaçamento — sem caixas de largura igual,
              sem "|", sem quebra de rótulo. */}
          <ul className="mt-5 flex flex-wrap items-baseline gap-x-0 gap-y-2 md:mt-6 lg:grid lg:grid-cols-[repeat(5,max-content)] lg:items-start lg:justify-between lg:gap-y-3">
            {items.map((item, i) => (
              <li key={item.label} className="flex items-baseline">
                <Link
                  to={item.to}
                  {...hashLinkProps(item.hash)}
                  className="px-1.5 py-0.5 text-lg font-semibold tracking-[-0.01em] text-[color:var(--brand-on-accent)] transition-colors duration-200 hover:bg-[color:var(--brand-on-accent)] hover:text-brand focus-visible:bg-[color:var(--brand-on-accent)] focus-visible:text-brand sm:text-xl md:text-2xl lg:whitespace-nowrap lg:text-base xl:text-lg"
                >
                  {item.label}
                </Link>
                {/* Separador "|" só faz sentido no fluxo contínuo abaixo
                    de lg — no grid de 5 colunas o espaçamento do
                    `justify-between` já separa os termos visualmente. */}
                {i < items.length - 1 ? (
                  <span
                    aria-hidden
                    className="mx-2 text-[color:var(--brand-on-accent)] opacity-40 md:mx-3 lg:hidden"
                  >
                    |
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}
