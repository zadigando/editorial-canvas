import { Reveal } from "./Reveal";
import { ThreadRule } from "./EditorialThread";
import { HeroMedia, type HeroMediaProps } from "./HeroMedia";

type HeroCoverProps = {
  index?: string;
  kicker?: string;
  title: string;
  lede?: string;
  standfirst?: string[];
  media?: HeroMediaProps;
};

/**
 * CAPA — capítulo 01.
 *
 * A abertura não é "manchete à esquerda, mídia à direita": a declaração
 * (quem é a MM) ocupa a largura inteira em cima, depois a mídia — maior,
 * dominante, sangrando a margem direita do shell — se opõe a uma coluna
 * pequena de metadado editorial (standfirst). É o único gesto de quebra
 * de grade da capa; o resto da publicação segue a régua normal.
 *
 * Hierarquia: 1) declaração da MM · 2) mídia/composição art · 3) metadado
 * de apoio (standfirst) — nessa ordem no mobile, invertida visualmente
 * (mas não na leitura) no desktop via `order`.
 */
export function HeroCover({
  index = "01",
  kicker,
  title,
  lede,
  standfirst = [],
  media,
}: HeroCoverProps) {
  // Frase com mais de uma sentença quebra em blocos próprios — cadência de
  // duas batidas controlada, não um wrap acidental de largura de tela.
  const titleLines = title.split(/(?<=[.!?])\s+/).filter(Boolean);

  return (
    <header className="pb-16 pt-28 md:pb-24 md:pt-36">
      <div className="shell">
        <ThreadRule index={index} {...(kicker ? { label: kicker } : {})} />
      </div>

      <Reveal className="shell mt-10 md:mt-14">
        <h1 className="display-xl max-w-4xl">
          {titleLines.map((line) => (
            <span key={line} className="block">
              {line}
            </span>
          ))}
        </h1>
        {lede ? <p className="lede mt-8 max-w-2xl text-muted-foreground">{lede}</p> : null}
      </Reveal>

      <div className="shell mt-14 md:mt-20">
        <div className="editorial-grid items-start">
          <Reveal
            delay={160}
            className="order-2 col-span-4 md:col-span-6 lg:order-none lg:col-start-1 lg:col-end-5"
          >
            {standfirst.length ? (
              <div className="space-y-6 border-t border-rule pt-4">
                {standfirst.map((line) => (
                  <p key={line} className="body-text text-muted-foreground">
                    {line}
                  </p>
                ))}
              </div>
            ) : null}
          </Reveal>

          <Reveal
            delay={100}
            className="order-1 col-span-4 md:col-span-6 lg:order-none lg:col-start-6 lg:col-end-13 lg:mr-[calc(var(--grid-margin)*-1)]"
          >
            <HeroMedia {...media} />
          </Reveal>
        </div>
      </div>
    </header>
  );
}
