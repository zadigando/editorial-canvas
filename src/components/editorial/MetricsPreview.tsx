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
 *
 * Tipografia deliberadamente reforçada em paralelo com MetricsStrip (ver o
 * comentário lá): QA de apresentação apontou que a prévia lia como muito
 * menor/mais fraca que o peso real que o componente final vai assumir.
 * "Dado em validação" (18 caracteres, bem mais longo que um valor real de
 * 1-3 dígitos) passa a usar `display-md` — a mesma escala tipográfica
 * responsiva já estabelecida no projeto para blocos de destaque
 * (`clamp(1.5rem,3vw,2.5rem)`, com `text-wrap: balance`), não o clamp
 * ainda maior do próprio `MetricCounter`: aquele é dimensionado para 1-4
 * dígitos, e reaproveitá-lo aqui para uma frase inteira faria o texto
 * transbordar a coluna. Ocupa um espaço/peso visual real, comparável ao
 * de um número de destaque, mas continua claramente texto, nunca um
 * valor. O rótulo da seção e os rótulos de categoria sobem de
 * `text-[0.6875rem]` para `text-xs`/`text-sm` — um passo real acima, não
 * um ajuste cosmético.
 */
export function MetricsPreview({ label }: { label: string }) {
  return (
    <div className="bg-brand py-10 md:py-14">
      <div className="shell">
        <Reveal>
          <p className="mb-6 font-meta text-xs uppercase tracking-[0.14em] text-[color:var(--brand-on-accent)] opacity-70 md:mb-8">
            {label}
          </p>
          <ul className="editorial-grid">
            {METRIC_PREVIEW_CATEGORIES.map((category) => (
              <li key={category} className="col-span-2 md:col-span-2 lg:col-span-3">
                <p className="display-md text-[color:var(--brand-on-accent)] opacity-80">
                  {METRIC_PREVIEW_PENDING_LABEL}
                </p>
                <p className="mt-3 font-meta text-sm uppercase tracking-[0.08em] text-[color:var(--brand-on-accent)] opacity-80">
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
