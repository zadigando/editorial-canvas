import { Reveal } from "./Reveal";
import { METRIC_PREVIEW_CATEGORIES, METRIC_PREVIEW_PENDING_LABEL } from "./metrics-preview";

/**
 * MM EM NÚMEROS — prévia de intenção, não dado. Mostra categorias reais do
 * briefing da cliente com "Dado em validação" no lugar do número: nunca um
 * "0", nunca um shimmer de "carregando" (isto é conteúdo/design, não um
 * estado de loading). Some por completo em produção final — o chamador
 * decide isso (ver shouldShowMetricsPreview, em ./metrics-preview.ts),
 * nunca este componente.
 *
 * Reaproveita a mesma superfície laranja preenchida de MetricsStrip
 * (ver seu próprio comentário sobre "mais laranja, não site laranja") para
 * que a prévia já ocupe exatamente o lugar/peso visual que os números
 * reais vão assumir depois — continuidade, não um componente à parte.
 */
export function MetricsPreview({ label }: { label: string }) {
  return (
    <div className="bg-brand py-10 md:py-14">
      <div className="shell">
        <Reveal>
          <p className="mb-6 font-meta text-[0.6875rem] uppercase tracking-[0.14em] text-[color:var(--brand-on-accent)] opacity-70 md:mb-8">
            {label}
          </p>
          <ul className="editorial-grid">
            {METRIC_PREVIEW_CATEGORIES.map((category) => (
              <li key={category} className="col-span-2 md:col-span-2 lg:col-span-3">
                <p className="font-meta text-sm uppercase tracking-[0.08em] text-[color:var(--brand-on-accent)] opacity-80">
                  {METRIC_PREVIEW_PENDING_LABEL}
                </p>
                <p className="mt-3 font-meta text-[0.6875rem] uppercase tracking-[0.14em] text-[color:var(--brand-on-accent)] opacity-80">
                  {category}
                </p>
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </div>
  );
}
