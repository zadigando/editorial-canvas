import { Reveal } from "./Reveal";

type CapabilityStripProps = {
  id?: string;
  lead: string;
  items: string[];
};

/**
 * FAIXA DE CAPACIDADE — "o que a MM faz", logo após a Capa.
 *
 * Não é um sétimo capítulo numerado nem uma grade de cards ao estilo
 * SaaS/agência genérica — é uma faixa compacta e confiante que qualquer
 * visitante lê em segundos, antes mesmo de "Em circulação".
 *
 * Esta é a segunda versão do componente. A primeira era um campo preto
 * cheio, ecoando o campo de mídia da Capa — visualmente correta em
 * isolamento, mas ao reinspecionar a sequência completa (Capa → esta
 * faixa → Em circulação) em navegador, duas massas pretas quase
 * consecutivas liam como uma faixa preta "colada" na página, não como um
 * segundo momento deliberado — o próprio risco que a decisão original já
 * havia identificado como hipótese a testar, não como veredito.
 *
 * A versão atual troca o campo cheio por regras pretas grossas (borda
 * superior/inferior de 2px, o mesmo dispositivo de "régua editorial" já
 * usado no Fio Editorial, só mais espessa aqui) envolvendo fundo claro —
 * a faixa ganha presença por tipografia/regra, não por massa de cor.
 * Isso mantém a sequência de abertura predominantemente branco/preto/
 * foto (só o próprio campo de mídia da Capa interrompe o branco), em vez
 * de empilhar um segundo retângulo escuro logo depois do primeiro.
 *
 * O laranja aparece de duas formas deliberadas, nenhuma delas fundo de
 * página: (1) uma etiqueta pequena com preenchimento sólido antes do
 * rótulo — o mesmo padrão "preenchimento pequeno/selo" que o CTA do
 * cabeçalho e o painel de Contato já usam, dá presença de marca em
 * repouso sem virar cor de fundo; (2) no hover/foco de um termo, um chip
 * de preenchimento laranja sólido (não só troca de cor de texto) —
 * reação bem mais forte que a versão anterior, o "estado ativo laranja
 * mais forte" pedido explicitamente. Os termos não são links (a página
 * de matéria ainda não existe nesta publicação) — `cursor-default`
 * evita a leitura de "isto navega para algum lugar".
 *
 * O rótulo ("O que a MM faz...") passou de 0.6875rem/cinza para
 * text-sm/md:text-base em --foreground (preto cheio) — os sócios
 * pediram explicitamente mais presença de letra/marcador de seção.
 * Continua monoespaçado/maiúsculo (mesmo registro "anotado" de
 * `.meta-lg`, nenhuma família nova) e continua nitidamente secundário
 * aos termos de serviço (18–24px, bold, grotesca) — maior e mais escuro,
 * não outro headline.
 */
export function CapabilityStrip({ id, lead, items }: CapabilityStripProps) {
  return (
    <section id={id} className="mt-8 border-y-2 border-foreground md:mt-10">
      <div className="shell py-6 md:py-8">
        <Reveal>
          <div className="flex items-baseline gap-3">
            <span
              aria-hidden
              className="inline-flex shrink-0 items-center bg-brand px-2.5 py-1 text-xs font-bold text-[color:var(--brand-on-accent)]"
            >
              →
            </span>
            <p className="font-meta text-sm uppercase tracking-[0.1em] text-foreground md:text-base">
              {lead}
            </p>
          </div>
          <ul className="mt-5 flex flex-wrap items-baseline gap-x-0 gap-y-2 md:mt-6">
            {items.map((item, i) => (
              <li key={item} className="flex items-baseline">
                <span className="cursor-default px-1.5 py-0.5 text-lg font-semibold tracking-[-0.01em] text-foreground transition-colors duration-200 hover:bg-brand hover:text-[color:var(--brand-on-accent)] sm:text-xl md:text-2xl">
                  {item}
                </span>
                {i < items.length - 1 ? (
                  <span aria-hidden className="mx-2 text-rule md:mx-3">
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
