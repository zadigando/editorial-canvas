import { useEffect, useRef, useState } from "react";
import type { MediaAsset, VideoAsset } from "@/cms/types";
import { ThreadFrame } from "./EditorialThread";
import { prefersReducedMotion } from "@/config/motion";
import { cn } from "@/lib/utils";

/**
 * HERO MEDIA — os 4 modos previstos na camada de dados.
 * "art" é o modo ativo hoje (nenhum vídeo oficial entregue ainda):
 * uma composição tipográfica dentro da moldura do Fio Editorial.
 * Trocar de modo depois NÃO exige mudar a estrutura do hero.
 */
export type HeroMediaMode = "art" | "image" | "ambient" | "narrative";

export type HeroMediaProps = {
  mode?: HeroMediaMode;
  image?: MediaAsset;
  video?: VideoAsset;
  /** As três linhas da composição tipográfica do modo "art": grito, sussurro, grito. */
  artLines?: [string, string, string];
  className?: string;
};

/**
 * Composição do modo "art" — usada enquanto nenhum vídeo/imagem oficial
 * existe. Não é um preenchimento genérico: é a assinatura tipográfica da
 * MM, com contraste radical de escala (grito/sussurro/grito) em vez de
 * uma lista uniforme. A linha vertical laranja é o único traço do Fio
 * Editorial aqui — eixo estrutural da composição, não decoração solta.
 * Nenhum número de edição/volume/data é exibido: nada aqui é inventado.
 */
function ArtComposition({ lines }: { lines: [string, string, string] }) {
  const [loud1, quiet, loud2] = lines;

  return (
    <div className="relative flex h-full w-full flex-col justify-between overflow-hidden bg-surface px-5 py-6 md:px-8 md:py-10">
      <span aria-hidden className="absolute left-1/3 top-0 h-full w-px bg-brand" />

      <p className="meta relative">Publicação viva</p>

      <div className="relative my-4 flex-1 md:my-6">
        <p className="display-lg font-bold leading-[0.95]">{loud1}</p>
        <p className="meta relative mt-3 pl-[34%] text-brand-accent md:mt-4">{quiet}</p>
        <p className="display-lg mt-3 font-bold leading-[0.95] text-right md:mt-4">{loud2}</p>
      </div>

      <div className="relative flex items-baseline justify-between">
        <span className="meta">Comunicação corporativa</span>
        <span className="meta">São Paulo</span>
      </div>
    </div>
  );
}

export function HeroMedia({
  mode = "art",
  image,
  video,
  artLines = ["Redação", "antes de", "agência"],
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
    <ThreadFrame
      className={cn("h-[300px] w-full md:h-[380px] lg:h-[440px] xl:h-[480px]", className)}
    >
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
        <ArtComposition lines={artLines} />
      ) : null}
    </ThreadFrame>
  );
}
