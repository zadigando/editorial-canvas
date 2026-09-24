import {
  Briefcase,
  Car,
  Cpu,
  HeartPulse,
  Landmark,
  Leaf,
  MapPin,
  Sprout,
  TrainFront,
  Truck,
  Utensils,
  Boxes,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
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
 * ÍNDICE DE SETORES — rodada de revisão do cliente (Marta: "talvez uma
 * graça, algo mais diferente do que só os nomes?"; Mauro: pediu que cada
 * setor "vá aparecendo dinamicamente e com um símbolo", "mais gostoso de
 * ver"). A versão anterior era puramente tipográfica (sumário impresso em
 * `display-lg`, sem ícones/cartões) — no mobile isso virava uma parede de
 * 13 linhas de texto gigante, exatamente o problema relatado.
 *
 * Solução: uma grade editorial aberta (ícone + nome), nunca cartões — sem
 * caixas, sombras, cantos arredondados (`--radius` já é 0 no projeto todo)
 * ou fundo. Cada item é só um ícone pequeno (laranja `text-brand-accent`,
 * mesma disciplina de acento pontual do resto do site) e o nome do setor
 * numa serifada de display reduzida LOCALMENTE (nunca alterando a utility
 * global `display-lg`, que continua servindo Quem Somos), separados por um
 * fio fino (`border-rule`) — o mesmo vocabulário de fio/regra já usado no
 * `<ol>` (antes só no topo, agora também entre itens).
 *
 * Ícones: bibliteca já instalada no projeto (`lucide-react`, já usada no
 * Admin) — nenhuma dependência nova, nenhuma ilustração gerada por IA.
 * Um ícone semântico por setor (ver `SECTOR_ICONS` abaixo), mesma família,
 * mesmo `strokeWidth` (1.5 — mais leve que o padrão 2 da lib, para ler como
 * traço editorial fino, não como ícone de dashboard), mesmo tamanho. São
 * puramente decorativos (`aria-hidden`): o nome do setor já é a informação
 * completa, o ícone não deve duplicar rótulo nenhum para leitor de tela.
 *
 * Grade responsiva (pedido do cliente: "2 colunas no mobile, 3-4 no
 * desktop"): `grid-cols-2` da base até `md` (retrato/tablet estreito),
 * `md:grid-cols-3` de tablet a laptop comum, `2xl:grid-cols-4` só em
 * monitor grande — nunca 1 coluna só (os nomes, mesmo o mais longo,
 * "Sustentabilidade", cabem em duas colunas sem espremer, já que agora o
 * texto pode quebrar em duas linhas em vez de forçar `whitespace-nowrap`
 * como antes). Substitui inteiramente o mecanismo antigo de quebra forçada
 * por `basis-full`/`justify-between` — a grade nativa já distribui as
 * colunas sem precisar calcular pontos de quebra manualmente.
 *
 * Movimento (pedido do cliente: "ir aparecendo dinamicamente"): cada item é
 * seu próprio `<Reveal>` (mecanismo já existente no site, baseado em
 * IntersectionObserver + transição CSS, que já respeita
 * `prefers-reduced-motion` via styles.css) com um atraso escalonado curto
 * (`index * 40ms`, teto de ~480ms para os 13 itens) — um "gotejamento"
 * sutil ao entrar na viewport, nunca um sistema de animação novo.
 *
 * Acessibilidade: lista semântica preservada (`<ol role="list">` — mesmo
 * motivo de antes, `list-style: none` apaga a semântica implícita no
 * Safari). A numeração decorativa (1-13) da versão anterior foi removida:
 * o ícone já dá identidade visual a cada linha, manter os dois seria
 * redundante/ruidoso. A ordem em si continua significativa (ver o
 * comentário de `config/served-sectors.ts`), por isso o elemento continua
 * sendo `<ol>`, não `<ul>`.
 */

/**
 * Um ícone semântico simples por setor — mesma família/traço/peso para
 * todos (ver comentário do componente). Escolhido pelo equivalente mais
 * limpo já disponível em `lucide-react` quando o ícone sugerido
 * originalmente (ex.: trator, avião) não existe na biblioteca instalada.
 */
const SECTOR_ICONS: Record<string, LucideIcon> = {
  Automotivo: Car,
  Transporte: Truck,
  Logístico: Boxes,
  Ferroviário: TrainFront,
  Agrícola: Sprout,
  Tecnologia: Cpu,
  Financeiro: Landmark,
  Sustentabilidade: Leaf,
  Turismo: MapPin,
  Gastronomia: Utensils,
  Saúde: HeartPulse,
  Lifestyle: Sparkles,
  Serviços: Briefcase,
};

/**
 * Tamanho de fonte LOCAL a este componente — nunca uma mudança na utility
 * global `display-lg` (`styles.css`), que continua servindo Quem Somos e
 * outros consumidores sem alteração. Mesma família serifada (`font-display`
 * aplica só a família, sem o resto da utility), bem menor que o tratamento
 * anterior: proeminente o bastante para manter personalidade editorial,
 * mas claramente secundário ao `heading` da seção (`display-md`, acima).
 */
const SECTOR_LABEL_FONT_SIZE = "clamp(1.0625rem, 0.75rem + 1.4vw, 1.375rem)";

/** Atraso do gotejamento escalonado por item — sutil, nunca longo. */
const SECTOR_REVEAL_STEP_MS = 40;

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
      <ol
        role="list"
        className="mt-10 grid grid-cols-2 gap-x-6 border-t border-rule pt-1 md:mt-14 md:grid-cols-3 md:pt-2 2xl:grid-cols-4"
      >
        {sectors.map((sector, index) => {
          const Icon = SECTOR_ICONS[sector];
          return (
            <Reveal
              key={sector}
              as="li"
              delay={index * SECTOR_REVEAL_STEP_MS}
              className="flex min-w-0 items-center gap-3 border-b border-rule py-4 md:py-5"
            >
              {Icon ? (
                <Icon
                  aria-hidden
                  className="h-5 w-5 shrink-0 text-brand-accent"
                  strokeWidth={1.5}
                />
              ) : null}
              <span
                className="font-display leading-snug tracking-[-0.02em]"
                style={{ fontSize: SECTOR_LABEL_FONT_SIZE }}
              >
                {sector}
              </span>
            </Reveal>
          );
        })}
      </ol>
    </section>
  );
}
