import { useEffect, useRef, useState } from "react";
import type { MediaAsset, VideoAsset } from "@/cms/types";
import { motionConfig, prefersReducedMotion } from "@/config/motion";
import { cn } from "@/lib/utils";

/**
 * HERO MEDIA — o campo de mídia da capa. Os 4 modos previstos na camada
 * de dados seguem valendo ("art" é o ativo hoje, nenhum vídeo oficial
 * entregue ainda), mas o campo em si deixou de ser um cartão com moldura:
 * é um retângulo preto que ocupa a altura inteira do bloco onde é
 * colocado. Quando existir filmagem real (pessoas, processo editorial,
 * redação em movimento), ela preenche exatamente esse mesmo espaço via
 * object-cover — nenhuma mudança estrutural será necessária.
 */
export type HeroMediaMode = "art" | "image" | "ambient" | "narrative";

export type HeroMediaProps = {
  mode?: HeroMediaMode;
  image?: MediaAsset;
  video?: VideoAsset;
  /** Rótulo curto que liga `primary` (na capa) a `secondary`, ex. "antes de". */
  bridge?: string;
  /** Palavra introduzida pelo campo de mídia no modo "art", ex. "Agência". */
  secondary?: string;
  className?: string;
  /**
   * Assinatura de entrada da Capa (ver HeroCover): true depois que o
   * painel de cobertura termina de varrer. Controla só a resolução
   * secundária de "antes de" / "Agência" / marca laranja — nunca a
   * varredura em si, que é responsabilidade do HeroCover (o painel de
   * cobertura vive lá, sobreposto a este componente). Default `true`
   * para este componente continuar seguro se algum dia for usado fora
   * dessa sequência.
   */
  entranceReady?: boolean;
  /** Idem — evita o atraso de transition-delay sob prefers-reduced-motion. */
  reducedMotion?: boolean;
};

/**
 * Composição do modo "art" — o campo sem vídeo/imagem oficial ainda não é
 * um placeholder pálido: é um campo preto com a mesma autoridade
 * compositiva que uma filmagem real teria. "Agência" mora aqui — é o
 * próprio campo de mídia que a introduz, em tensão com "Redação" na
 * capa. O laranja aparece só como marca/interrupção pequena. Nenhum
 * número de edição, volume ou data é exibido: nada aqui é inventado.
 *
 * "antes de" / "Agência" / a marca laranja resolvem com um atraso
 * (heroEntrance.secondaryDelay) para chegar como consequência do campo
 * preto assentar na posição final — não simultaneamente à varredura.
 */
function ArtComposition({
  bridge,
  secondary,
  entranceReady,
  reducedMotion,
}: {
  bridge: string;
  secondary: string;
  entranceReady: boolean;
  reducedMotion: boolean;
}) {
  const secondaryDelayStyle = reducedMotion
    ? undefined
    : { transitionDelay: `${motionConfig.heroEntrance.secondaryDelay}ms` };

  return (
    <div className="relative flex h-full w-full flex-col justify-start overflow-hidden bg-black px-6 py-8 md:px-10 md:py-12 lg:justify-end">
      {/* Envoltório dedicado à abertura ligada ao scroll (ver HeroCover):
          o deslocamento da marca fica NELE, não no <span> — um <span>
          absolutamente posicionado dentro de um pai que ganhasse
          transform passaria a resolver left/top contra ESSE pai (regra
          do CSS: transform cria novo bloco de contenção para
          descendentes absolutos), somando o offset em dobro. Aqui é o
          contrário: a posição absoluta mora no envoltório (mesma
          referência de sempre, o campo preto), e o <span> vira um bloco
          comum lá dentro — só ele carrega a revelação de entrada
          (hero-secondary-reveal), intacta. data-hero-scroll é onde o
          listener único do HeroCover encontra este nó. */}
      <div
        data-hero-scroll="agencia-marker"
        aria-hidden
        className="absolute left-6 top-8 md:left-10 md:top-12"
      >
        <span
          aria-hidden
          className={cn(
            "block h-8 w-px bg-brand lg:hero-secondary-reveal",
            entranceReady && "lg:hero-secondary-reveal-in",
          )}
          style={secondaryDelayStyle}
        />
      </div>
      {/* Mesmo motivo: o deslocamento do scroll fica num envoltório novo,
          nunca no elemento que já tem a transição de entrada
          (hero-secondary-reveal, transition: transform 300ms) — misturar
          os dois faria o deslocamento de scroll herdar aquele easing,
          exatamente o "spring"/atraso que a especificação proíbe. */}
      <div data-hero-scroll="agencia-text">
        <div
          className={cn(
            "lg:hero-secondary-reveal",
            entranceReady && "lg:hero-secondary-reveal-in",
          )}
          style={secondaryDelayStyle}
        >
          <p className="meta text-brand">{bridge}</p>
          <p className="display-lg mt-2 font-bold leading-[0.95] text-white">{secondary}</p>
        </div>
      </div>
    </div>
  );
}

export function HeroMedia({
  mode = "art",
  image,
  video,
  bridge = "antes de",
  secondary = "Agência",
  className,
  entranceReady = true,
  reducedMotion = false,
}: HeroMediaProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [reduced, setReduced] = useState(false);

  useEffect(() => setReduced(prefersReducedMotion()), []);

  useEffect(() => {
    const node = videoRef.current;
    if (!node) return;
    if (mode === "ambient" && !reduced) void node.play().catch(() => undefined);
  }, [mode, reduced]);

  return (
    <div className={cn("relative h-full w-full overflow-hidden bg-black", className)}>
      {mode === "image" && image ? (
        <img
          src={image.src}
          alt={image.alt}
          width={image.width}
          height={image.height}
          className="h-full w-full object-cover"
        />
      ) : null}

      {(mode === "ambient" || mode === "narrative") && video ? (
        <video
          ref={videoRef}
          src={video.src}
          poster={video.poster?.src}
          className="h-full w-full object-cover"
          muted={mode === "ambient"}
          loop={mode === "ambient"}
          playsInline
          controls={mode === "narrative"}
          preload="metadata"
          aria-label={video.description ?? "Vídeo de abertura"}
        >
          {video.captionsSrc ? (
            <track kind="captions" src={video.captionsSrc} srcLang="pt-BR" default />
          ) : null}
        </video>
      ) : null}

      {mode === "art" ||
      (mode === "image" && !image) ||
      ((mode === "ambient" || mode === "narrative") && !video) ? (
        <ArtComposition
          bridge={bridge}
          secondary={secondary}
          entranceReady={entranceReady}
          reducedMotion={reducedMotion}
        />
      ) : null}
    </div>
  );
}
