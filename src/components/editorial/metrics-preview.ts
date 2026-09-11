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
