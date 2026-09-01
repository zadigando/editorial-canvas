import { Reveal } from "./Reveal";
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
 * Composição de capa de publicação: cabeçalho de edição, título em display,
 * standfirst em colunas e a moldura de mídia (Fio Editorial) ao lado.
 */
export function HeroCover({
  index = "01",
  kicker,
  title,
  lede,
  standfirst = [],
  media,
}: HeroCoverProps) {
  return (
    <header className="shell pb-16 pt-28 md:pb-24 md:pt-36">
      <div className="flex items-baseline gap-4 border-t border-rule pt-3">
        <span className="meta text-brand-accent">{index}</span>
        {kicker ? <span className="meta">{kicker}</span> : null}
        <span aria-hidden className="ml-auto h-px flex-1 self-center bg-rule" />
      </div>

      <div className="editorial-grid mt-10 md:mt-14">
        <Reveal className="col-span-4 md:col-span-6 lg:col-span-7">
          <h1 className="display-xl">{title}</h1>
          {lede ? (
            <p className="lede mt-8 max-w-2xl text-muted-foreground">{lede}</p>
          ) : null}
        </Reveal>

        <Reveal className="col-span-4 md:col-span-6 lg:col-span-5" delay={120}>
          <HeroMedia {...media} />
          {standfirst.length ? (
            <div className="mt-6 grid gap-4 border-t border-rule pt-4 sm:grid-cols-2">
              {standfirst.map((line) => (
                <p key={line} className="body-text text-muted-foreground">
                  {line}
                </p>
              ))}
            </div>
          ) : null}
        </Reveal>
      </div>
    </header>
  );
}
