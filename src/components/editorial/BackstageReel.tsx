import { Play } from "lucide-react";
import { useState } from "react";
import type { BackstageMoment } from "@/cms/types";
import { ThreadFrame } from "./EditorialThread";
import { Reveal } from "./Reveal";

type BackstageReelProps = {
  label: string;
  items: BackstageMoment[];
};

/**
 * BASTIDORES/AÇÕES — trilho horizontal de material documental (ações,
 * feiras, making-of). Não numerado, como CapabilityStrip/LogoMarquee —
 * um módulo sujeito à mesma disciplina de "some por completo sem
 * conteúdo aprovado", nunca um cartão de espaço reservado.
 *
 * Reaproveita ThreadFrame (a mesma moldura com cantos marcados usada
 * pela evidência de Profundidade) em vez de inventar uma nova
 * linguagem de galeria. Vídeo nunca autoplay: pôster + controle
 * explícito de play, consistente com a doutrina de motion do site e
 * com a preferência do cliente por um site que funcione bem parado.
 */
export function BackstageReel({ label, items }: BackstageReelProps) {
  if (items.length === 0) return null;

  return (
    <section className="shell py-10 md:py-14">
      <Reveal>
        <p className="meta mb-6 text-muted-foreground md:mb-8">{label}</p>
        <div className="snap-x snap-mandatory overflow-x-auto pb-2">
          <ul className="flex gap-6 md:gap-8">
            {items.map((item) => (
              <li key={item.id} className="w-[78vw] shrink-0 snap-start sm:w-[22rem] md:w-[26rem]">
                <BackstageCard item={item} />
              </li>
            ))}
          </ul>
        </div>
      </Reveal>
    </section>
  );
}

function BackstageCard({ item }: { item: BackstageMoment }) {
  const [playing, setPlaying] = useState(false);
  const poster = item.video?.poster ?? item.media;

  return (
    <ThreadFrame className="overflow-hidden bg-surface">
      <figure>
        <div className="relative aspect-[4/5]">
          {item.kind === "video" && item.video ? (
            playing ? (
              <video
                src={item.video.src}
                poster={poster.src}
                className="h-full w-full object-cover"
                controls
                autoPlay
                playsInline
                aria-label={item.video.description ?? item.caption ?? "Vídeo de bastidor"}
              >
                {item.video.captionsSrc ? (
                  <track kind="captions" src={item.video.captionsSrc} srcLang="pt-BR" default />
                ) : null}
              </video>
            ) : (
              <button
                type="button"
                onClick={() => setPlaying(true)}
                className="group relative block h-full w-full"
                aria-label={`Reproduzir vídeo — ${item.caption ?? "bastidor MM Editorial"}`}
              >
                <img
                  src={poster.src}
                  alt={poster.alt}
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
                <span
                  aria-hidden
                  className="absolute inset-0 flex items-center justify-center bg-black/15 transition-colors group-hover:bg-black/30"
                >
                  <span className="flex size-14 items-center justify-center bg-brand text-[color:var(--brand-on-accent)]">
                    <Play className="size-5 translate-x-0.5" aria-hidden fill="currentColor" />
                  </span>
                </span>
              </button>
            )
          ) : (
            <img
              src={item.media.src}
              alt={item.media.alt}
              width={item.media.width}
              height={item.media.height}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          )}
        </div>
        {item.eventLabel || item.caption ? (
          <figcaption className="border-t border-rule p-4 md:p-5">
            {item.eventLabel ? <p className="meta text-brand-accent">{item.eventLabel}</p> : null}
            {item.caption ? (
              <p className="body-text mt-1 text-muted-foreground">{item.caption}</p>
            ) : null}
          </figcaption>
        ) : null}
      </figure>
    </ThreadFrame>
  );
}
