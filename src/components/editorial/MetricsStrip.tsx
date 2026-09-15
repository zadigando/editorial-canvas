import { useEffect, useRef, useState } from "react";
import type { SiteMetric } from "@/cms/types";
import { prefersReducedMotion } from "@/config/motion";
import { useInView } from "@/hooks/use-in-view";
import { Reveal } from "./Reveal";

type MetricsStripProps = {
  label: string;
  items: SiteMetric[];
};

/**
 * MM EM NÚMEROS — prova quantificada. Ausente por completo sem métricas
 * aprovadas: nunca um "0" ou texto de espaço reservado publicamente
 * visível (ver mock/metrics.ts). A contagem sobe uma única vez, ao
 * entrar na viewport (useInView — o mesmo hook do Fio Editorial); sob
 * `prefers-reduced-motion` o valor final aparece direto, sem animação.
 *
 * Superfície laranja preenchida deliberada — um dos poucos momentos
 * assim no site inteiro (ver styles.css/brand.ts: uso pequeno,
 * localizado, nunca uma seção inteira "pintada"). "Mais laranja", não
 * "site laranja".
 *
 * Rótulo da seção e rótulo de cada métrica sobem de `text-[0.6875rem]`
 * para `text-xs`/`text-sm` — atualizado em paralelo com MetricsPreview.tsx
 * (ver o comentário lá) para que a prévia de apresentação e este
 * componente real representem exatamente a mesma hierarquia tipográfica;
 * o próprio valor numérico (`MetricCounter`, abaixo) não muda — já era o
 * elemento de maior destaque.
 */
export function MetricsStrip({ label, items }: MetricsStripProps) {
  if (items.length === 0) return null;

  return (
    <div className="bg-brand py-10 md:py-14">
      <div className="shell">
        <Reveal>
          <p className="mb-6 font-meta text-xs uppercase tracking-[0.14em] text-[color:var(--brand-on-accent)] opacity-70 md:mb-8">
            {label}
          </p>
          <ul className="editorial-grid">
            {items.map((item) => (
              <li
                key={item.id}
                className={
                  items.length === 1
                    ? "col-span-4 md:col-span-6 lg:col-span-12"
                    : "col-span-2 md:col-span-2 lg:col-span-3"
                }
              >
                <MetricCounter item={item} />
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </div>
  );
}

function MetricCounter({ item }: { item: SiteMetric }) {
  const { ref, inView } = useInView<HTMLDivElement>();
  const [display, setDisplay] = useState(0);
  const startedRef = useRef(false);

  useEffect(() => {
    if (!inView || startedRef.current) return;
    startedRef.current = true;

    if (prefersReducedMotion()) {
      setDisplay(item.value);
      return;
    }

    const duration = 1200;
    const start = performance.now();
    let frame = 0;
    function tick(now: number) {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(item.value * eased));
      if (progress < 1) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [inView, item.value]);

  return (
    <div ref={ref}>
      <p className="text-[clamp(2.5rem,6vw,4.5rem)] font-bold leading-none tracking-[-0.03em] text-[color:var(--brand-on-accent)]">
        {display}
        {item.suffix ?? ""}
      </p>
      <p className="mt-3 font-meta text-sm uppercase tracking-[0.08em] text-[color:var(--brand-on-accent)] opacity-80">
        {item.label}
      </p>
    </div>
  );
}
