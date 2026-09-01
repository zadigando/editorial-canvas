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
  /** Palavras da composição tipográfica do modo "art". */
  artLines?: string[];
  className?: string;
};

function ArtComposition({ lines }: { lines: string[] }) {
  return (
    <div className="relative flex h-full w-full flex-col justify-between overflow-hidden bg-surface px-5 py-6 md:px-8 md:py-10">
      <span aria-hidden className="absolute left-1/3 top-0 h-full w-px bg-brand" />
      <span aria-hidden className="absolute left-0 top-1/2 h-px w-full bg-rule" />
      <div className="relative flex items-baseline justify-between">
        <span className="meta">Publicação viva</span>
        <span className="meta">Vol. 01</span>
      </div>
      <ul className="relative my-4 flex-1 space-y-0 overflow-hidden md:my-6">
        {lines.map((line, i) => (
          <li
            key={line}
            className={cn(
              "display-md font-bold leading-[1.02]",
              i % 2 === 1 && "pl-[12%] text-muted-foreground",
            )}
          >
            {line}
          </li>
        ))}
      </ul>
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
  artLines = ["Histórias", "que se sustentam", "no tempo"],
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
    <ThreadFrame className={cn("aspect-[4/5] w-full md:aspect-[16/10]", className)}>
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
