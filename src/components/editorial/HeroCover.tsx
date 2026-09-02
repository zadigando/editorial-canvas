import { Reveal } from "./Reveal";
import { HeroMedia, type HeroMediaProps } from "./HeroMedia";

type HeroCoverProps = {
  index?: string;
  kicker?: string;
  /** A palavra dominante da capa — hoje "Redação". */
  primary: string;
  /** Rótulo pequeno que liga `primary` a `secondary` — hoje "antes de". */
  bridge?: string;
  /** A palavra introduzida pelo campo de mídia — hoje "Agência". */
  secondary: string;
  lede?: string;
  media?: HeroMediaProps;
};

/**
 * CAPA — capítulo 01.
 *
 * A composição inteira É a relação Redação/Agência — não um slogan
 * dentro de um cartão. No desktop, "Redação" domina um campo branco e
 * cruza, deliberadamente, a costura para dentro de um campo preto de
 * largura generosa (o campo de mídia), de onde "Agência" é introduzida,
 * menor, em tensão. Preto deixa de ser detalhe e vira massa
 * compositiva; laranja fica reservado à costura, ao rótulo e à régua de
 * saída da capa.
 *
 * No mobile a lógica não é a mesma composição empilhada: o campo de
 * mídia vira uma interrupção horizontal de borda a borda entre a
 * declaração e o texto de apoio, não uma coluna lateral.
 */
export function HeroCover({
  index = "01",
  kicker,
  primary,
  bridge = "antes de",
  secondary,
  lede,
  media,
}: HeroCoverProps) {
  return (
    <header
      className="relative overflow-hidden bg-background"
      aria-label={`Capítulo ${index} — ${primary} ${bridge} ${secondary}`}
    >
      <div className="shell pt-28 md:pt-32">
        <p className="meta">
          <span className="text-brand-accent">{index}</span>
          {kicker ? <span className="ml-4 text-muted-foreground">{kicker}</span> : null}
        </p>
      </div>

      <div className="relative mt-8 flex flex-col md:mt-12 lg:h-[80vh] lg:min-h-[560px] lg:flex-row">
        <Reveal className="relative z-10 flex flex-col justify-center px-[var(--grid-margin)] py-10 lg:w-[58%] lg:py-0 lg:pr-0">
          {/* Duas cópias sobrepostas, não mix-blend-mode (inconsistente
              entre motores de renderização): a cópia branca, sem corte,
              fica embaixo — só aparece onde estiver sobre o campo preto.
              A cópia preta real (acessível) fica em cima, cortada
              exatamente na borda do campo branco pelo próprio
              overflow-hidden do envoltório — garante leitura sólida dos
              dois lados da costura, travessia deliberada, não recorte.
              Empilhadas via CSS grid (mesma célula, não absolute+inset):
              absolute+inset dependia de dois cálculos de caixa
              diferentes (posicionamento absoluto vs. fluxo normal) que
              podiam desalinhar por sub-pixel em certas larguras,
              deixando um fantasma da cópia branca visível por baixo da
              preta — o grid garante a mesma caixa para as duas sempre.
              A cópia branca só existe a partir de lg (onde há travessia
              de verdade); abaixo disso, a cópia preta sozinha já cobre
              tudo — evita qualquer fantasma de texto sobreposto no
              mobile, onde não há transform nenhum.

              lg:pr-0 é proposital, não um esquecimento: qualquer padding
              à direita aqui empurra a borda de corte do overflow-hidden
              (que define a caixa das duas cópias, incluindo a preta)
              para AQUÉM da costura visual real — a borda direita
              verdadeira deste Reveal, onde o campo preto começa.
              Sobrava uma faixa ainda sobre o fundo branco em que a
              cópia preta já tinha sido cortada e só a branca (sem
              corte) aparecia: branco sobre branco, "apagando" um
              pedaço da palavra. O lede abaixo já é contido por
              max-w-sm, bem aquém dessa borda — não perde respiro
              nenhum com o padding removido daqui. */}
          <div className="grid">
            <h1
              aria-hidden
              className="display-xl col-start-1 row-start-1 hidden text-white lg:block lg:translate-x-[72%]"
            >
              <span className="block">{primary}</span>
            </h1>
            <div className="col-start-1 row-start-1 overflow-hidden">
              <h1 className="display-xl lg:translate-x-[72%]">
                <span className="block">{primary}</span>
              </h1>
            </div>
          </div>
          {lede ? (
            <p className="mt-6 max-w-sm text-sm leading-relaxed text-muted-foreground">{lede}</p>
          ) : null}
        </Reveal>

        <span aria-hidden className="block h-[2px] w-full bg-brand lg:hidden" />
        <span aria-hidden className="hidden lg:block lg:w-px lg:bg-brand" />

        <Reveal
          delay={120}
          className="relative h-[300px] w-full md:h-[380px] lg:h-auto lg:w-[42%]"
        >
          <HeroMedia {...media} bridge={bridge} secondary={secondary} />
        </Reveal>
      </div>
    </header>
  );
}
