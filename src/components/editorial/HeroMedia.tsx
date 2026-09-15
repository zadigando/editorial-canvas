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
 *
 * DORMENTE desde a rodada de feedback ABAV: HeroCover não usa mais este
 * componente (a Abertura agora recebe um `media: ReactNode` livre — hoje
 * um EditorialImagePlaceholder, ver routes/index.tsx). O modo "art" existia
 * para introduzir a palavra `secondary` ("Agência") dentro do campo preto —
 * um conceito que não existe mais na nova manchete de abertura. Mantido
 * intocado, não deletado: volta a ser útil quando existir vídeo/imagem
 * real de abertura (modos "image"/"ambient"/"narrative" seguem prontos
 * para isso), sem exigir nenhuma mudança estrutural.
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
      {/* Marca vertical laranja — só a partir de lg. Abaixo disso a
          divisão do campo de mídia é HORIZONTAL (ver a régua de 2px que
          já existe logo acima deste componente, em HeroCover), não
          vertical: sem essa restrição, a marca renderizava em todas as
          larguras e, sozinha, sem a barra horizontal ao lado para dar
          contexto, lia como um cursor de texto piscando — um bug, não
          uma escolha. A cópia registrada do Estado B repete esta marca
          na mesma posição e cor; visualmente o laranja nunca inverte. */}
      <div aria-hidden className="absolute left-6 top-8 z-30 hidden md:left-10 md:top-12 lg:block">
        <span
          aria-hidden
          className={cn(
            "block h-8 w-px bg-brand lg:hero-secondary-reveal",
            entranceReady && "lg:hero-secondary-reveal-in",
          )}
          style={secondaryDelayStyle}
        />
      </div>
      <div>
        <div
          className={cn("lg:hero-secondary-reveal", entranceReady && "lg:hero-secondary-reveal-in")}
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
