import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { MediaAsset } from "@/cms/types";
import { cn } from "@/lib/utils";

/**
 * Item genérico do trilho — qualquer lista de "nome + logo" pode
 * alimentar este componente (veículos de imprensa, marcas históricas
 * etc.), sem acoplar o mecanismo de marquee a um domínio específico.
 */
export type LogoMarqueeItem = {
  id: string;
  name: string;
  logo: MediaAsset;
  /** Opcional — quando presente, a logo linka para o caminho real
   * (ex.: um cliente atual persistido). Ausente para marcas puramente
   * históricas, que permanecem apenas visuais, sem link. */
  path?: string;
  /** Opcional — quando true, aplica um filtro CSS `invert` só a este
   * item (ver `LogoItem` abaixo). Existe para artes brancas sobre
   * transparência (pensadas para fundo escuro) que, como fornecidas,
   * ficam invisíveis no fundo claro do marquee — nunca edita/recria o
   * arquivo original, só a apresentação deste item específico. */
  invert?: boolean;
  /** Opcional — quando true, renderiza este item visivelmente maior que
   * os demais (ver `LogoItem` abaixo). Pensado para clientes atuais/
   * principais — a decisão de QUAIS marcas isso é nunca mora aqui (o
   * componente continua genérico, sem nomes/arquivos hardcoded), e sim
   * em quem monta `LogoMarqueeItem[]` (ver routes/index.tsx). */
  emphasize?: boolean;
};

type LogoMarqueeProps = {
  label: string;
  items: LogoMarqueeItem[];
};

/**
 * Review feedback (Marta): "acho que poderia passar mais rápido os nomes
 * das empresas atendidas. Está demorando para passar." Raised from 20 to
 * 28 px/s (+40%) — still a continuous, editorial pace, not a ticker;
 * distance-based duration (below) keeps this px/s value the true, constant
 * movement speed regardless of how wide a single cycle measures.
 */
const MARQUEE_SPEED_PX_PER_SECOND = 28;

/**
 * TRILHO DE LOGOS — mecanismo genérico de "nome + logos em movimento
 * contínuo", reaproveitado por qualquer lista que precise dele (hoje:
 * veículos de imprensa em MediaMentionMarquee, marcas históricas em
 * HistoricalBrandMarquee — ver index.tsx). Nada específico de domínio
 * mora aqui; cada chamador resolve seus próprios dados para
 * `LogoMarqueeItem[]` e decide seu próprio texto/framing.
 *
 * Ausente por completo enquanto `items` estiver vazio — nenhum item
 * fabricado, nenhum mural de logos placeholder.
 *
 * Movimento lento e contínuo, pausa no hover/foco — nunca decorativo ao
 * ponto de distrair. Cada ciclo inclui o espaço após a última logo;
 * repetimos ciclos suficientes para cobrir a viewport mais um ciclo
 * inteiro. Só a primeira lista é acessível.
 *
 * Reduced-motion follow-up (Marcel): decisão explícita de manter este
 * marquee específico animando normalmente mesmo sob
 * `prefers-reduced-motion: reduce` — o contra-reset que garante isso vive
 * inteiramente em CSS (.marquee-track.marquee-ready, styles.css), sem
 * depender de JavaScript para detectar a preferência. O comportamento
 * genérico de `prefers-reduced-motion` para o resto do site (Reveal,
 * transições, etc.) permanece intacto.
 */
export function LogoMarquee({ label, items }: LogoMarqueeProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const cycleRef = useRef<HTMLUListElement>(null);
  const [loop, setLoop] = useState({ distance: 0, copies: 3 });

  useEffect(() => {
    const viewport = viewportRef.current;
    const cycle = cycleRef.current;
    if (!viewport || !cycle) return;

    const measure = () => {
      const distance = cycle.getBoundingClientRect().width;
      if (distance <= 0) return;
      const copies = Math.ceil(viewport.clientWidth / distance);
      setLoop((previous) =>
        previous.distance === distance && previous.copies === copies
          ? previous
          : { distance, copies },
      );
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(cycle);
    return () => observer.disconnect();
  }, [items]);

  if (items.length === 0) return null;

  // MARQUEE_SPEED_PX_PER_SECOND (28px/s) preserva o ritmo constante mesmo
  // quando a largura do ciclo muda.
  const loopStyle = {
    "--marquee-distance": `${loop.distance}px`,
    "--marquee-duration": `${loop.distance / MARQUEE_SPEED_PX_PER_SECOND}s`,
  } as CSSProperties;

  return (
    <div className="shell py-8 md:py-10">
      <p className="meta mb-6 text-muted-foreground">{label}</p>
      <div
        ref={viewportRef}
        className="marquee-viewport group overflow-hidden"
        role="group"
        aria-label={label}
        tabIndex={0}
      >
        <div
          className={cn("marquee-track", loop.distance > 0 && "marquee-ready")}
          style={loopStyle}
        >
          <ul ref={cycleRef} className="marquee-cycle">
            {items.map((item) => (
              <LogoItem key={item.id} item={item} />
            ))}
          </ul>
          {Array.from({ length: loop.copies }, (_, copy) => (
            <ul key={copy} className="marquee-cycle" aria-hidden="true">
              {items.map((item) => (
                <LogoItem key={item.id} item={item} decorativeDuplicate />
              ))}
            </ul>
          ))}
        </div>
      </div>
    </div>
  );
}

function LogoItem({
  item,
  decorativeDuplicate = false,
}: {
  item: LogoMarqueeItem;
  decorativeDuplicate?: boolean;
}) {
  const image = (
    <img
      src={item.logo.src}
      alt={decorativeDuplicate ? "" : item.name}
      width={item.logo.width}
      height={item.logo.height}
      loading="eager"
      // Polish round (Marcel): logos read small in the marquee — h-10/h-12
      // is a moderate bump from h-8/h-10, still w-auto (native aspect
      // ratio, never stretched), same spacing/marquee mechanics untouched.
      // Pre-deploy polish (Marcel): current/main clients (`emphasize`)
      // step up further to h-14/h-16 — height-only, same `w-auto
      // object-contain` as every other logo, so aspect ratio is always
      // preserved and no logo is ever stretched/clipped regardless of its
      // own proportions. Row height is unset on the marquee (grows with
      // its tallest child), so this is the only layout consequence.
      className={cn("w-auto object-contain", item.emphasize ? "h-14 md:h-16" : "h-10 md:h-12")}
    />
  );
  return (
    <li
      aria-hidden={decorativeDuplicate}
      className={cn(
        "shrink-0 grayscale transition-[filter] duration-300 hover:grayscale-0 focus-within:grayscale-0",
        // Item-scoped render treatment (never global) for a light-on-
        // transparent source asset — see `invert` on LogoMarqueeItem and
        // the mock entry that sets it. Composes with the grayscale
        // filter above via Tailwind's shared `filter` CSS variables (one
        // `filter` declaration, both effects), so hover/focus still
        // toggles grayscale exactly as for every other logo.
        item.invert && "invert",
      )}
    >
      {item.path && !decorativeDuplicate ? (
        <a href={item.path} aria-label={item.name}>
          {image}
        </a>
      ) : (
        image
      )}
    </li>
  );
}
