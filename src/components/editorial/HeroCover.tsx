import { useEffect, useRef, useState } from "react";
import { Reveal } from "./Reveal";
import { HeroMedia, type HeroMediaProps } from "./HeroMedia";
import { motionConfig, prefersReducedMotion } from "@/config/motion";
import { cn } from "@/lib/utils";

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
  // Assinatura de entrada da Capa: evento único ao montar, não ligado a
  // scroll (o Reveal acima continua cuidando do fade genérico). SSR não
  // sabe a preferência de movimento do cliente, então o primeiro render
  // é sempre o estado "antes" (campo preto ainda coberto, texto ainda
  // sem corte) — sem risco de layout shift, já que clip-path/opacity
  // não afetam layout. Um efeito no cliente resolve para o estado
  // final: com a varredura visível quando movimento é permitido, ou
  // direto, sem transição, sob prefers-reduced-motion.
  const [entered, setEntered] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const reduced = prefersReducedMotion();
    setReducedMotion(reduced);
    if (reduced) {
      setEntered(true);
      return;
    }
    const frame = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  const sweepDelayStyle = reducedMotion
    ? undefined
    : { transitionDelay: `${motionConfig.heroEntrance.sweepDelay}ms` };

  // A inversão ambiente começa a contar seu atraso apenas depois que a
  // transição de entrada realmente terminou. Isso mantém a entrada e o
  // ambiente como sistemas separados; a confiabilidade visual do passe
  // posterior é resolvida pela arquitetura transform/overflow abaixo.
  const sweepClipRef = useRef<HTMLDivElement | null>(null);
  const [entranceSettled, setEntranceSettled] = useState(false);

  useEffect(() => {
    if (!entered || reducedMotion) return;
    const node = sweepClipRef.current;
    if (!node) return;

    let settleFrame = 0;

    function handleTransitionEnd(event: TransitionEvent) {
      if (event.target !== node || event.propertyName !== "clip-path") return;
      settleFrame = requestAnimationFrame(() => setEntranceSettled(true));
    }

    node.addEventListener("transitionend", handleTransitionEnd);
    return () => {
      node.removeEventListener("transitionend", handleTransitionEnd);
      cancelAnimationFrame(settleFrame);
    };
  }, [entered, reducedMotion]);

  // Um único gate liga as duas transforms sincronizadas da janela. Em
  // movimento reduzido a classe nunca existe: o Hero permanece em A.
  const inversionActive = entranceSettled && !reducedMotion;

  return (
    <header
      className="relative overflow-hidden bg-background"
      aria-label={`Capítulo ${index} — ${primary} ${bridge} ${secondary}`}
    >
      <div className="shell pt-6 md:pt-6">
        <div className="flex items-center gap-6 lg:max-w-[58%]">
          <p className="meta-lg shrink-0">
            <span className="text-brand-accent">{index}</span>
            {kicker ? (
              <span className="ml-4 text-muted-foreground">{kicker}</span>
            ) : null}
          </p>
          {/* Régua estática — o trilho vivo (segmento laranja
              autônomo) foi removido: não melhorou de forma perceptível
              a sensação de vivacidade da Capa por si só, e foi
              substituído pela inversão editorial abaixo. A régua em si
              (sem animação) permanece porque ajuda a composição do
              cabeçalho — só a partir de lg, como antes. */}
          <span aria-hidden className="hidden h-px flex-1 bg-rule lg:block" />
        </div>
      </div>

      <div className="relative mt-6 flex flex-col md:mt-8 lg:h-[80vh] lg:min-h-[560px] lg:flex-row">
        <Reveal className="relative z-10 flex flex-col justify-center px-[var(--grid-margin)] py-10 lg:w-[58%] lg:py-0 lg:pr-0">
          {/* Duas cópias sobrepostas, não mix-blend-mode (inconsistente
              entre motores de renderização): a cópia branca, sem corte,
              fica embaixo — só aparece onde estiver sobre o campo preto.
              A cópia preta real (acessível) fica em cima, cortada
              exatamente na borda do campo branco por clip-path (não mais
              overflow-hidden — precisa poder ANIMAR essa borda de corte
              na entrada, ver hero-sweep-clip abaixo) — garante leitura
              sólida dos dois lados da costura, travessia deliberada, não
              recorte. Empilhadas via CSS grid (mesma célula, não
              absolute+inset): absolute+inset dependia de dois cálculos
              de caixa diferentes (posicionamento absoluto vs. fluxo
              normal) que podiam desalinhar por sub-pixel em certas
              larguras, deixando um fantasma da cópia branca visível por
              baixo da preta — o grid garante a mesma caixa para as duas
              sempre. A cópia branca só existe a partir de lg (onde há
              travessia de verdade); abaixo disso, a cópia preta sozinha
              já cobre tudo — evita qualquer fantasma de texto sobreposto
              no mobile, onde não há transform nem varredura.

              lg:pr-0 é proposital, não um esquecimento: qualquer padding
              à direita aqui empurra a borda de corte para AQUÉM da
              costura visual real — a borda direita verdadeira deste
              Reveal, onde o campo preto começa. Sobrava uma faixa ainda
              sobre o fundo branco em que a cópia preta já tinha sido
              cortada e só a branca (sem corte) aparecia: branco sobre
              branco, "apagando" um pedaço da palavra. O lede abaixo já é
              contido por max-w-sm, bem aquém dessa borda — não perde
              respiro nenhum com o padding removido daqui.

              hero-sweep-clip (lg only): no estado de repouso
              (hero-sweep-clip-in), clip-path: inset(0 0% 0 0) — idêntico
              ao overflow-hidden de antes, corta exatamente na borda
              direita do envoltório. No estado inicial (hero-sweep-clip),
              inset(0 -72.414% 0 0) — um corte NEGATIVO, que estende a
              área visível 72,414% além da própria borda do envoltório
              (= 42/58 × 100, a razão exata entre a largura da coluna de
              mídia e a largura desta coluna), revelando a palavra
              INTEIRA em preto antes de qualquer cobertura preta existir.
              A mesma duração/curva/atraso do painel de cobertura do
              campo de mídia (ver HeroCover, o <div> irmão de <HeroMedia>)
              garante que as duas bordas de corte avancem em sincronismo
              exato, pixel a pixel, do início ao fim da transição — não
              só nas pontas. */}
          <div>
            <div className="grid">
              <h1
                aria-hidden
                className="display-xl col-start-1 row-start-1 hidden text-white lg:block lg:translate-x-[72%]"
              >
                <span className="block">{primary}</span>
              </h1>
              <div
                ref={sweepClipRef}
                className={cn(
                  "col-start-1 row-start-1 lg:hero-sweep-clip",
                  entered && "lg:hero-sweep-clip-in",
                )}
                style={sweepDelayStyle}
              >
                <h1 className="display-xl lg:translate-x-[72%]">
                  <span className="block">{primary}</span>
                </h1>
              </div>
            </div>
            {lede ? (
              <p className="mt-6 max-w-sm text-sm leading-relaxed text-muted-foreground">
                {lede}
              </p>
            ) : null}
          </div>
        </Reveal>

        <span aria-hidden className="block h-[2px] w-full bg-brand lg:hidden" />
        <span aria-hidden className="hidden lg:block lg:w-px lg:bg-brand" />

        <Reveal
          delay={120}
          className="relative h-[240px] w-full md:h-[280px] lg:h-auto lg:w-[42%]"
        >
          <HeroMedia
            {...media}
            bridge={bridge}
            secondary={secondary}
            entranceReady={entered}
            reducedMotion={reducedMotion}
          />
          {/* Painel de cobertura da varredura — some (clip-path) da
              direita para a esquerda até a posição final, em perfeito
              sincronismo com o corte do texto acima (mesma duração,
              curva e atraso): garante que a fronteira "aqui já é preto"
              e a fronteira "aqui o texto já foi cortado" caiam sempre no
              mesmo pixel, em qualquer instante da transição — nunca uma
              cópia branca do texto aparecendo sobre um fundo que ainda
              não virou preto. Só a partir de lg (onde a varredura de
              fato existe); mobile preserva sua própria composição. */}
          <div
            aria-hidden
            className={cn(
              "pointer-events-none absolute inset-0 hidden bg-background lg:block lg:hero-sweep-cover",
              entered && "lg:hero-sweep-cover-in",
            )}
            style={sweepDelayStyle}
          />
        </Reveal>

        {/* ESTADO B completo, registrado sobre a mesma fileira do Estado
            A. O invólucro tem geometria fixa e funciona apenas como uma
            janela overflow-hidden: ele entra da esquerda enquanto este
            filho se move na direção oposta pela mesma distância. As duas
            transforms se cancelam visualmente, portanto tipografia,
            fundos e costura permanecem imóveis; só a borda da janela
            atravessa a composição. Nenhum clip-path ou gate de opacity
            participa da inversão ambiente. */}
        <div
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0 z-20 hidden overflow-hidden lg:block lg:hero-inversion-window",
            inversionActive && "lg:hero-inversion-window-active",
          )}
        >
          <div
            className={cn(
              "flex h-full w-full lg:hero-inversion-content",
              inversionActive && "lg:hero-inversion-content-active",
            )}
          >
            <div className="relative flex h-full w-[58%] flex-col justify-center bg-black px-[var(--grid-margin)] py-10 lg:py-0 lg:pr-0">
              <div className="relative z-10">
                <div className="grid">
                  <h1 className="display-xl col-start-1 row-start-1 text-black lg:translate-x-[72%]">
                    <span className="block">{primary}</span>
                  </h1>
                  <div className="col-start-1 row-start-1 overflow-hidden">
                    <h1 className="display-xl text-white lg:translate-x-[72%]">
                      <span className="block">{primary}</span>
                    </h1>
                  </div>
                </div>
                {lede ? (
                  <p className="mt-6 max-w-sm text-sm leading-relaxed text-white/65">
                    {lede}
                  </p>
                ) : null}
              </div>
            </div>

            <span aria-hidden className="block w-px bg-brand" />

            <div className="relative flex h-full w-[42%] flex-col justify-end overflow-hidden bg-background px-6 py-8 md:px-10 md:py-12">
              <div
                aria-hidden
                className="absolute left-6 top-8 md:left-10 md:top-12"
              >
                <span aria-hidden className="block h-8 w-px bg-brand" />
              </div>
              <div>
                <p className="meta text-brand-accent">{bridge}</p>
                <p className="display-lg mt-2 font-bold leading-[0.95] text-black">
                  {secondary}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
