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

  // Abertura sutil ligada ao scroll ("Counter-Drift") — o único evento
  // acionado pelo visitante na Capa, distinto da entrada (evento único
  // ao montar) e do trilho (ambiente, autônomo). "Redação" e o grupo
  // "antes de"/Agência" se afastam um pouco um do outro nos primeiros
  // heroScrollRelease.maxScrollPx de rolagem do documento — só
  // translateY, nunca horizontal (a matemática da costura nunca é
  // tocada). Um único listener passivo + rAF aplica direto via
  // ref/style em wrappers dedicados (ver HeroMedia para o porquê de
  // não reutilizar os elementos que já têm suas próprias transições) —
  // sem estado React por frame, sem easing próprio: o deslocamento
  // segue o scroll 1:1, então parar de rolar já para o movimento, e
  // voltar ao topo devolve a posição original exatamente.
  const headerRef = useRef<HTMLElement | null>(null);
  const redacaoWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    // Checagem síncrona própria, não a prop `reducedMotion` (estado
    // React): no primeiro commit, o efeito de entrada ainda não
    // terminou de resolver `setReducedMotion`, então este efeito
    // rodaria uma vez com o valor inicial (false) mesmo sob
    // prefers-reduced-motion — chegando a anexar o listener e aplicar
    // um translateY(0) inofensivo antes do cleanup no commit seguinte.
    // Visualmente nulo (progress=0 nesse instante), mas não é o
    // "listener nunca anexado" que a spec pede. Ler direto evita a
    // corrida inteiramente.
    if (prefersReducedMotion()) return;
    if (!window.matchMedia("(min-width: 1024px)").matches) return;

    const marker = headerRef.current?.querySelector<HTMLElement>(
      '[data-hero-scroll="agencia-marker"]',
    );
    const text = headerRef.current?.querySelector<HTMLElement>('[data-hero-scroll="agencia-text"]');
    const { maxScrollPx, redacaoShiftPx, agenciaShiftPx } = motionConfig.heroScrollRelease;

    let ticking = false;

    function apply() {
      const progress = Math.min(Math.max(window.scrollY / maxScrollPx, 0), 1);
      if (redacaoWrapRef.current) {
        redacaoWrapRef.current.style.transform = `translateY(${(redacaoShiftPx * progress).toFixed(2)}px)`;
      }
      const agenciaY = `translateY(${(agenciaShiftPx * progress).toFixed(2)}px)`;
      if (marker) marker.style.transform = agenciaY;
      if (text) text.style.transform = agenciaY;
      ticking = false;
    }

    function onScroll() {
      // Nada mais a fazer bem além do trecho endereçável — o progresso
      // já satura em 1 e a transformação fica congelada; evita
      // continuar agendando rAF indefinidamente página abaixo.
      if (window.scrollY > maxScrollPx + 100) return;
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(apply);
      }
    }

    window.addEventListener("scroll", onScroll, { passive: true });
    apply();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      ref={headerRef}
      className="relative overflow-hidden bg-background"
      aria-label={`Capítulo ${index} — ${primary} ${bridge} ${secondary}`}
    >
      <div className="shell pt-6 md:pt-6">
        <div className="flex items-center gap-6 lg:max-w-[58%]">
          <p className="meta shrink-0">
            <span className="text-brand-accent">{index}</span>
            {kicker ? <span className="ml-4 text-muted-foreground">{kicker}</span> : null}
          </p>
          {/* Trilho vivo — só a partir de lg (ver comentário em
              styles.css). O rótulo em si não se move; só o segmento
              laranja dentro do trilho, e raramente. */}
          <span
            aria-hidden
            className="relative hidden h-px flex-1 overflow-hidden bg-rule lg:block"
          >
            <span
              aria-hidden
              className={cn(
                "absolute inset-0 hero-rail-segment",
                entered && !reducedMotion && "hero-rail-segment-active",
              )}
            >
              <span aria-hidden className="block h-full w-7 bg-brand" />
            </span>
          </span>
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
          {/* Envoltório dedicado à abertura ligada ao scroll — nunca o
              Reveal em si, que já tem sua própria transição de
              transform (900ms) para o fade de entrada; aplicar o
              deslocamento de scroll ali herdaria aquele easing/atraso,
              exatamente o "spring" que a especificação probe. Sem
              classe de largura/posição própria: um único filho aqui
              dentro de um `flex flex-col justify-center` centraliza
              igual a dois filhos diretos, então a centralização
              vertical do Reveal não muda em nada. Sem descendente
              absolutamente posicionado dentro do grid, então o
              transform aplicado aqui nunca interfere na matemática do
              clip-path da costura (ela resolve contra a própria caixa
              de cada cópia, definida por layout — nunca por um
              transform de ancestral, que é só pintura). */}
          <div ref={redacaoWrapRef}>
            <div className="grid">
              <h1
                aria-hidden
                className="display-xl col-start-1 row-start-1 hidden text-white lg:block lg:translate-x-[72%]"
              >
                <span className="block">{primary}</span>
              </h1>
              <div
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
              <p className="mt-6 max-w-sm text-sm leading-relaxed text-muted-foreground">{lede}</p>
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
      </div>
    </header>
  );
}
