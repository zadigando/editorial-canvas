import { Reveal } from "./Reveal";

type CapabilityStripProps = {
  id?: string;
  lead: string;
  items: string[];
};

/**
 * FAIXA DE CAPACIDADE — "o que a MM faz", logo após a Capa.
 *
 * Não é um sétimo capítulo numerado (isso infla a estrutura de seis
 * capítulos aprovada só para caber uma lista de serviços) nem uma grade
 * de cards ao estilo SaaS/agência genérica — é uma faixa compacta e
 * confiante que qualquer visitante lê em segundos, antes mesmo de "Em
 * circulação".
 *
 * Campo preto cheio (não um cartão dentro da página branca) — ecoa
 * deliberadamente o campo de mídia da própria Capa, não é uma cor nova
 * inventada: o mesmo par preto/branco/laranja, um segundo momento de
 * massa compositiva logo depois do primeiro. Mesma construção de
 * "superfície cheia + .shell interno" que MetricsStrip já usa para o
 * laranja lá embaixo — o site ganha um ritmo branco → preto → branco →
 * … → laranja ao longo da rolagem, em vez de um único acento solto.
 *
 * `mt-*` é proposital e não cosmético: sem ele, este campo preto tocava
 * o campo de mídia preto da Capa (0px de intervalo, medido) e as duas
 * massas se liam como uma só — exatamente o risco de "massa escura
 * demais" a evitar. O respiro claro aqui é o que garante que a faixa
 * leia como um segundo momento deliberado, não uma continuação do Herói.
 *
 * A voz aqui é deliberadamente a grotesca comercial (Inter, o corpo do
 * site) em vez da serifada editorial (Playfair) — contraste de
 * registro, não fonte nova: nenhuma família tipográfica adicional é
 * carregada. Interação real, não só decorativa: hover/foco troca a cor
 * do termo para o laranja vívido (mais forte sobre preto que o laranja
 * escurecido usado em texto sobre fundo claro) e desenha um traço
 * laranja embaixo — reaproveita `.thread-hover-row`, o mesmo mecanismo
 * CSS puro já usado em listagens do site, não uma animação nova.
 * Nenhum termo finge ser um link para lugar nenhum; a faixa funciona
 * perfeitamente parada.
 */
export function CapabilityStrip({ id, lead, items }: CapabilityStripProps) {
  return (
    <section id={id} className="mt-12 border-b-2 border-brand bg-black md:mt-16">
      <div className="shell py-8 md:py-10">
        <Reveal>
          <p className="font-meta text-[0.6875rem] uppercase tracking-[0.14em] text-brand opacity-90">
            {lead}
          </p>
          <ul className="mt-5 flex flex-wrap items-baseline gap-x-1 gap-y-1 md:mt-6">
            {items.map((item, i) => (
              <li key={item} className="group thread-hover-row flex items-baseline pb-1">
                <span className="text-lg font-semibold tracking-[-0.01em] text-white transition-colors duration-300 group-hover:text-brand sm:text-xl md:text-2xl">
                  {item}
                </span>
                {i < items.length - 1 ? (
                  <span aria-hidden className="mx-3 text-brand md:mx-4">
                    ·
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
