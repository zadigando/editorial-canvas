/**
 * Lógica pura da prévia de "MM em números" — sem JSX de propósito, para
 * que testes em node:test (que não transformam .tsx) possam importar e
 * exercitar isto diretamente, em vez de depender só de leitura de fonte.
 * MetricsPreview.tsx (mesma pasta) só renderiza o que está aqui.
 */

/**
 * Categorias da futura "MM em números" — rótulos apenas, nenhum valor.
 * Subconjunto restrito do briefing da cliente (Anos de experiência /
 * Clientes atendidos / Histórias publicadas / Setores / mercados):
 * "Eventos" fica de fora aqui de propósito — é uma vertical própria,
 * ainda não modelada, e listá-la como categoria de métrica sugeriria uma
 * contagem que esta prévia não pode prometer.
 */
export const METRIC_PREVIEW_CATEGORIES = [
  "Anos de experiência",
  "Clientes atendidos",
  "Histórias publicadas",
  "Setores atendidos",
] as const;

export const METRIC_PREVIEW_PENDING_LABEL = "Dado em validação";

/**
 * Decide show-real vs. show-preview vs. show-nothing. A condição
 * `showPreview` chega já resolvida pelo chamador (ver
 * showPresentationPreview em src/routes/index.tsx), que é onde todo o
 * resto deste projeto decide import.meta.env.DEV/VITE_PRESENTATION_MODE
 * — esta função nunca lê ambiente diretamente.
 */
export function shouldShowMetricsPreview(realMetricCount: number, showPreview: boolean): boolean {
  return realMetricCount === 0 && showPreview;
}

/**
 * Mapa métrica real → categoria de prévia que ela preenche, para o cenário
 * HÍBRIDO (rodada de feedback ABAV): quando pelo menos uma métrica real já
 * existe (hoje, "30+ anos de experiência"), a apresentação continua
 * mostrando as categorias AINDA pendentes como placeholder ao lado dela —
 * nunca duplicando a categoria que a métrica real já preenche. Correspondência
 * por `id` estável (não por comparação textual do `label`, que tem
 * capitalização/redação diferentes do rótulo de categoria) — estenda este
 * mapa junto com `mockSiteMetrics` à medida que mais métricas reais forem
 * aprovadas.
 */
const METRIC_ID_TO_PREVIEW_CATEGORY: Readonly<
  Record<string, (typeof METRIC_PREVIEW_CATEGORIES)[number]>
> = {
  "mm-experience-years": "Anos de experiência",
};

/**
 * Categorias de prévia ainda não preenchidas por nenhuma métrica real —
 * puro cálculo de dados (sem JSX), reaproveitado tanto pelo cenário híbrido
 * (real + prévias remanescentes, ver routes/index.tsx) quanto testável
 * isoladamente.
 */
export function remainingPreviewCategories(
  realMetrics: readonly { id: string }[],
): (typeof METRIC_PREVIEW_CATEGORIES)[number][] {
  // The client has now approved a complete four-metric set ("Quem somos +
  // MM em números" round), fully superseding the speculative preview quota
  // this scaffold was built for — once real metrics fill every category
  // slot, none of the old speculative categories remain pending, even
  // though the newest real metric (average contract length) doesn't map
  // 1:1 onto any single original category by name.
  if (realMetrics.length >= METRIC_PREVIEW_CATEGORIES.length) return [];
  const filled = new Set(
    realMetrics.map((metric) => METRIC_ID_TO_PREVIEW_CATEGORY[metric.id]).filter(Boolean),
  );
  return METRIC_PREVIEW_CATEGORIES.filter((category) => !filled.has(category));
}
