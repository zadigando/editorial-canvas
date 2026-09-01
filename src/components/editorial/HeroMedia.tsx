import { useEffect, useRef, useState } from "react";
import type { MediaAsset, VideoAsset } from "@/cms/types";
import { prefersReducedMotion } from "@/config/motion";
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
};

/**
 * Composição do modo "art" — o campo sem vídeo/imagem oficial ainda não é
 * um placeholder pálido: é um campo preto com a mesma autoridade
 * compositiva que uma filmagem real teria. "Agência" mora aqui — é o
 * próprio campo de mídia que a introduz, em tensão com "Redação" na
 * capa. O laranja aparece só como marca/interrupção pequena. Nenhum
 * número de edição, volume ou data é exibido: nada aqui é inventado.
 */
function ArtComposition({ bridge, secondary }: { bridge: string; secondary: string }) {
  return (
    <div className="relative flex h-full w-full flex-col justify-end overflow-hidden bg-black px-6 py-8 md:px-10 md:py-12">
      <span aria-hidden className="absolute left-6 top-8 h-8 w-px bg-brand md:left-10 md:top-12" />
      <p className="meta text-brand">{bridge}</p>
      <p className="display-lg mt-2 font-bold leading-[0.95] text-white">{secondary}</p>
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
        <ArtComposition bridge={bridge} secondary={secondary} />
      ) : null}
    </div>
  );
}
