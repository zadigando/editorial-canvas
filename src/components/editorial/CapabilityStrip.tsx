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
 * de cards ao estilo SaaS/agência genérica — é uma linha tipográfica
 * forte e confiante que qualquer visitante lê em segundos, antes mesmo
 * de "Em circulação". A voz aqui é deliberadamente a grotesca comercial
 * (Inter, o corpo do site) em vez da serifada editorial (Playfair) —
 * contraste de registro, não fonte nova: nenhuma família tipográfica
 * adicional é carregada para isso.
 *
 * Interação é puramente decorativa (o termo sob o cursor ganha a cor de
 * marca) — nenhum termo finge ser um link para lugar nenhum, e a faixa
 * funciona perfeitamente parada, sem depender de movimento algum.
 */
export function CapabilityStrip({ id, lead, items }: CapabilityStripProps) {
  return (
    <section id={id} className="shell pb-4 pt-10 md:pb-6 md:pt-14">
      <Reveal>
        <p className="meta max-w-xl text-muted-foreground">{lead}</p>
        <ul className="mt-6 flex flex-wrap items-baseline gap-x-1 gap-y-1 md:mt-8">
          {items.map((item, i) => (
            <li
              key={item}
              className="group flex items-baseline text-xl font-semibold tracking-[-0.01em] text-foreground sm:text-2xl md:text-3xl"
            >
              <span className="transition-colors duration-300 group-hover:text-brand-accent">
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
    </section>
  );
}
