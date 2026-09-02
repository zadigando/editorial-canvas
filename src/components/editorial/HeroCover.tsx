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

  // BUG DE CARGA FRIA (corrigido aqui): a inversão editorial ambiente
  // costumava ligar sua própria animação (8000ms de atraso interno,
  // ver styles.css) assim que `entered` virava true — ou seja, a
  // contagem daquele atraso começava perto do MOMENTO EM QUE O REACT
  // MONTA, não de um evento real confirmando que a entrada já foi
  // PINTADA na tela. CSS transition/animation contam tempo de relógio
  // desde que a propriedade mudou, não frames renderizados: se a
  // thread principal ficasse ocupada (hidratação, JS pesado, fontes,
  // um dev server frio) por tempo suficiente ANTES do navegador
  // conseguir pintar algo, o primeiro paint de verdade podia cair já
  // no meio (ou depois) do próprio atraso de 8s — mostrando a Capa já
  // parcialmente ou totalmente invertida como primeiro quadro visível,
  // sem nunca ter mostrado o Estado A resolvido antes. Confirmado
  // determinística e repetidamente: bloquear a thread principal por
  // ≥8500ms logo depois da classe "-active" ligar já resulta em
  // clip-path/opacity fora do repouso na primeira leitura possível —
  // exatamente o "salto para preto/estado errado" relatado, e por que
  // interação parecia importar (qualquer coisa que force um paint mais
  // cedo passava a esconder o problema por acidente, não por conserto).
  //
  // Correção: a inversão só pode começar a contar seu próprio atraso
  // DEPOIS que a varredura de entrada de verdade terminou de rodar — um
  // evento real (transitionend na propriedade clip-path do envoltório
  // cortado, ver sweepClipRef abaixo), nunca tempo decorrido desde a
  // montagem. Como hero-sweep-clip já é uma CSS transition (não
  // @keyframes), transitionend é o sincronizador confiável que a
  // própria entrada já expõe — sem inventar um novo temporizador.
  // Mais um requestAnimationFrame depois do evento garante pelo menos
  // um paint estável do Estado A resolvido antes de sequer considerar
  // ligar a classe "-active". Sob prefers-reduced-motion a transição
  // em si roda em 0.001ms (override global) mas a inversão nunca ativa
  // de qualquer forma (guarda reducedMotion abaixo) — não depende deste
  // mecanismo para nada.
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

  // Gate compartilhado da inversão editorial ambiente (ver styles.css,
  // hero-inversion-left/-right/-ghost): só adiciona a classe "-active"
  // (que liga a animação — um único passe, iteration-count: 1, nunca
  // reinicia) depois que a VARREDURA DE ENTRADA REALMENTE terminou de
  // pintar (entranceSettled, não `entered`) E fora de
  // prefers-reduced-motion, nunca as duas coisas em separado (evita o
  // passe único "piscar" quase instantâneo sob motion reduzido, já que
  // o override global de styles.css comprime toda duration/transition
  // para ~0, não a remove — sob motion reduzido a classe "-active"
  // nunca é adicionada, então nem chega a existir animação para
  // comprimir).
  const inversionActive = entranceSettled && !reducedMotion;

  return (
    <header
      className="relative overflow-hidden bg-background"
      aria-label={`Capítulo ${index} — ${primary} ${bridge} ${secondary}`}
    >
      <div className="shell pt-6 md:pt-6">
        <div className="flex items-center gap-6 lg:max-w-[58%]">
          <p className="meta shrink-0">
            <span className="text-brand-accent">{index}</span>
            {kicker ? <span className="ml-4 text-muted-foreground">{kicker}</span> : null}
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
              <p className="mt-6 max-w-sm text-sm leading-relaxed text-muted-foreground">{lede}</p>
            ) : null}
          </div>

          {/* Cópia-fantasma do Estado B — irmã direta do Reveal, FORA do
              envoltório com clip-path abaixo de propósito (ver
              hero-inversion-ghost em styles.css para a razão exata:
              clip-path corta o transbordo desta cópia se ela morar
              dentro de um ancestral cortado; opacity, não). Mesma
              posição/translate-x-72% do fantasma branco original do
              Estado A, mesmo texto, cor preta (padrão, sem classe) —
              só o gate de visibilidade muda (opacity via
              hero-inversion-ghost, nunca clip-path).

              O parágrafo de apoio invisível abaixo não é decoração: sem
              ele, lg:justify-center centraliza este h1 sozinho dentro
              da própria caixa, enquanto o bloco original centraliza
              h1+lede JUNTOS (a mesma centralização vertical do Reveal
              "empurra" o grupo inteiro, não cada filho por si) —
              confirmado por getBoundingClientRect: sem este espaçador,
              este h1 caía ~35px abaixo do original, mesma largura de
              coluna, gerando um "fantasma duplo" visível na costura.
              invisible (não hidden) preserva a altura no layout sem
              pintar nada. */}
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-0 z-20 hidden px-[var(--grid-margin)] py-10 lg:flex lg:flex-col lg:justify-center lg:py-0 lg:pr-0 lg:hero-inversion-ghost",
              inversionActive && "lg:hero-inversion-ghost-active",
            )}
          >
            <h1 aria-hidden className="display-xl lg:translate-x-[72%]">
              <span className="block">{primary}</span>
            </h1>
            {lede ? (
              <p className="invisible mt-6 max-w-sm text-sm leading-relaxed">{lede}</p>
            ) : null}
          </div>

          {/* ESTADO B (metade esquerda) — inversão editorial ambiente.
              Nasce completo/estático (nenhuma transição própria): a
              única coisa que anima é hero-inversion-left, o limite de
              revelação (ver styles.css para o porquê das duas janelas
              de tempo e o motivo do "linear"). Só o fundo preto + a
              cópia branca já cortada exatamente na costura (mesma caixa
              do Estado A) — a cópia-fantasma que precisa transbordar
              para a coluna direita mora fora daqui, ver acima. inset-0
              dentro deste MESMO Reveal (já 58% de largura, já lg:pr-0)
              garante que esta camada ocupe exatamente a mesma caixa que
              o Estado A acima — repete os mesmos px/py do Reveal porque
              inset-0 preenche a caixa de padding do Reveal, não a de
              conteúdo; sem repetir o padding aqui, "Redação"/o lede
              desta camada ficariam desalinhados dos originais. */}
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-0 z-20 hidden bg-black px-[var(--grid-margin)] py-10 lg:flex lg:flex-col lg:justify-center lg:py-0 lg:pr-0 lg:hero-inversion-left",
              inversionActive && "lg:hero-inversion-left-active",
            )}
          >
            <div className="overflow-hidden">
              <h1 className="display-xl text-white lg:translate-x-[72%]">
                <span className="block">{primary}</span>
              </h1>
            </div>
            {lede ? (
              <p className="mt-6 max-w-sm text-sm leading-relaxed text-white/65">{lede}</p>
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

          {/* ESTADO B (metade direita) — espelho da camada acima:
              fundo branco, "Agência" escura, "antes de" mantido laranja
              mas na variante hero-secondary-reveal
              text-brand-accent (a mesma marca, calibrada para AA sobre
              fundo claro — text-brand é documentado como não seguro
              para texto pequeno sobre fundo claro em styles.css; não é
              uma "nova cor" de marca, é a variante que o próprio
              sistema de tokens já reserva para exatamente este caso).
              A marca vertical laranja (o "agencia-marker" em
              HeroMedia) fica de fora das duas camadas de propósito —
              nunca inverte, então continua única, com z-index acima
              das duas (ver HeroMedia). */}
          <div
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-0 z-20 hidden overflow-hidden bg-background px-6 py-8 md:px-10 md:py-12 lg:flex lg:flex-col lg:justify-end lg:hero-inversion-right",
              inversionActive && "lg:hero-inversion-right-active",
            )}
          >
            <p className="meta text-brand-accent">{bridge}</p>
            <p className="display-lg mt-2 font-bold leading-[0.95] text-black">{secondary}</p>
          </div>
        </Reveal>
      </div>
    </header>
  );
}
