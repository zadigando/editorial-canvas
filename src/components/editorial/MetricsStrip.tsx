import { useEffect, useRef, useState, type ReactNode } from "react";
import type { SiteMetric } from "@/cms/types";
import { prefersReducedMotion } from "@/config/motion";
import { useInView } from "@/hooks/use-in-view";
import { Reveal } from "./Reveal";

/** Agrupamento de milhar em pt-BR ("10.000") para o valor final e cada
 * quadro intermediário da animação — nunca substituição de string manual. */
const ptBRNumberFormat = new Intl.NumberFormat("pt-BR");

type MetricsStripProps = {
  label: string;
  items: SiteMetric[];
  /**
   * Slots extras renderizados na mesma superfície/grid, depois das métricas
   * reais — hoje usado pelo cenário HÍBRIDO da rodada de feedback ABAV
   * (categorias de prévia "Dado em validação" ainda não preenchidas, ver
   * routes/index.tsx). Deliberadamente `ReactNode` opaco, não um tipo
   * específico de prévia: MetricsStrip nunca importa nada de
   * metrics-preview.ts — só o CHAMADOR (dentro do próprio branch
   * showPresentationPreview já comprovadamente eliminável em produção)
   * decide o conteúdo. Isso preserva a proteção de vazamento existente:
   * como este componente é sempre usado (nunca fica atrás de um branch
   * morto), qualquer import direto de "Dado em validação" aqui ficaria no
   * bundle de produção mesmo com a lista vazia em runtime — o vazio de
   * `extraSlots` é só um valor de runtime, não algo que o minificador possa
   * provar em tempo de build.
   */
  extraSlots?: readonly { id: string; content: ReactNode }[];
};

/**
 * MM EM NÚMEROS — prova quantificada. Ausente por completo sem métricas
 * aprovadas: nunca um "0" ou texto de espaço reservado publicamente
 * visível (ver mock/metrics.ts). A contagem sobe uma única vez, ao
 * entrar na viewport (useInView — o mesmo hook do Fio Editorial).
 *
 * Follow-up (relato da Marta: "no computador os números não estão
 * dinâmicos" — investigado com medição real de scroll, não presumido):
 * em motion normal, `MetricCounter` só começa a contar depois de um
 * atraso de `REVEAL_FADE_MS` (ver constante abaixo), não no mesmo
 * instante em que entra na viewport — ver o comentário da constante para
 * o motivo medido. `useInView` em si é intocado; a mudança vive inteira
 * dentro de `MetricCounter`.
 *
 * Reduced-motion follow-up (Marcel): decisão explícita de manter a
 * contagem rodando mesmo sob `prefers-reduced-motion: reduce` — mesma
 * exceção de produto já aplicada ao LogoMarquee. O resto do site
 * continua respeitando a preferência normalmente (Reveal, transições,
 * etc.) — esta exceção é só o contador numérico. O atraso de
 * `REVEAL_FADE_MS` NÃO se aplica sob reduced-motion — ver o comentário em
 * `MetricCounter` para o motivo.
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
export function MetricsStrip({ label, items, extraSlots = [] }: MetricsStripProps) {
  if (items.length === 0) return null;

  // Full-width single-metric treatment only applies when this is genuinely
  // the only slot on the surface — with extraSlots present (hybrid
  // presentation), the real metric shares the same four-column grid as the
  // pending placeholders instead of stretching across the row.
  const slotClassName =
    items.length + extraSlots.length === 1
      ? "col-span-4 md:col-span-6 lg:col-span-12"
      : "col-span-2 md:col-span-2 lg:col-span-3";

  return (
    <div className="bg-brand py-10 md:py-14">
      <div className="shell">
        <Reveal>
          <p className="mb-6 font-meta text-xs uppercase tracking-[0.14em] text-[color:var(--brand-on-accent)] opacity-70 md:mb-8">
            {label}
          </p>
          <ul className="editorial-grid">
            {items.map((item) => (
              <li key={item.id} className={slotClassName}>
                <MetricCounter item={item} />
              </li>
            ))}
            {extraSlots.map((slot) => (
              <li key={slot.id} className={slotClassName}>
                {slot.content}
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </div>
  );
}

/**
 * The parent `<Reveal>` (MetricsStrip, above) owns the block's own fade —
 * this counter has no opacity of its own, so while that fade runs it's
 * only as visible as the Reveal wrapper currently is. Measured against a
 * real scroll: by the time the wrapper reaches full opacity (~900ms, the
 * `reveal` utility's own transition duration in styles.css), an
 * un-delayed count-up is already ~87% of the way to its final value — the
 * fast, eased-out early part of the count (the part that actually reads
 * as "counting") happens while mostly translucent, and only the slow,
 * nearly-static tail of the ease-out curve is ever seen at full contrast.
 * Delaying the start by that same ~900ms means the whole count plays out
 * against an already fully-visible block instead.
 */
const REVEAL_FADE_MS = 900;

function MetricCounter({ item }: { item: SiteMetric }) {
  const { ref, inView } = useInView<HTMLDivElement>();
  const [display, setDisplay] = useState(0);
  const startedRef = useRef(false);

  useEffect(() => {
    if (!inView || startedRef.current) return;
    startedRef.current = true;

    const duration = 1800;
    let frame = 0;
    function startCounting() {
      const start = performance.now();
      function tick(now: number) {
        const progress = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        setDisplay(Math.round(item.value * eased));
        if (progress < 1) frame = requestAnimationFrame(tick);
      }
      frame = requestAnimationFrame(tick);
    }

    // Reduced motion: useInView sets `inView` true immediately (no
    // IntersectionObserver wait) and the parent Reveal's own transition is
    // globally zeroed by the site's `prefers-reduced-motion` CSS rule — so
    // the block is already fully visible the instant this effect runs.
    // Delaying here would show a blank/zero number against already-visible
    // content, so count immediately, same as before this fix.
    if (prefersReducedMotion()) {
      startCounting();
      return () => cancelAnimationFrame(frame);
    }

    const timeout = setTimeout(startCounting, REVEAL_FADE_MS);
    return () => {
      clearTimeout(timeout);
      cancelAnimationFrame(frame);
    };
  }, [inView, item.value]);

  return (
    <div ref={ref}>
      {/* The number is the only high-impact element — prefix/suffix are
          plain contextual words ("+ de", "anos"), never a second headline
          fighting it for attention. A baseline-aligned, non-wrapping flex
          row keeps "+ de", "10.000" and "anos" together on one line at
          every width — never breaking between the prefix and the number,
          nor between the number and its suffix. The clamp's floor (used
          only below ~667px — desktop's 6vw/4.5rem ceiling is untouched)
          is trimmed just enough that the widest value ("+ de 10.000")
          still fits its mobile column without wrapping or overflowing. */}
      <p className="flex items-baseline gap-x-2 text-[color:var(--brand-on-accent)]">
        {item.prefix ? (
          <span className="text-base font-medium tracking-[-0.01em] opacity-80 md:text-xl">
            {item.prefix}
          </span>
        ) : null}
        <span className="text-[clamp(1.875rem,6vw,4.5rem)] font-bold leading-none tracking-[-0.03em]">
          {ptBRNumberFormat.format(display)}
        </span>
        {item.suffix ? (
          <span className="text-base font-medium tracking-[-0.01em] opacity-80 md:text-xl">
            {item.suffix}
          </span>
        ) : null}
      </p>
      <p className="mt-3 font-meta text-sm uppercase tracking-[0.08em] text-[color:var(--brand-on-accent)] opacity-80">
        {item.label}
      </p>
    </div>
  );
}
