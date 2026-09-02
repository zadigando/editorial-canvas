/**
 * Configuração de motion.
 * Intensidade MODERADA: composição acima de animação.
 * Sem scroll hijacking, cursor customizado, parallax generalizado ou loops.
 */

export const motionConfig = {
  revealThreshold: 0.16,
  revealRootMargin: "0px 0px -8% 0px",
  durations: { fast: 300, base: 600, slow: 900 },
  easing: "cubic-bezier(0.16, 1, 0.3, 1)",
  /** Deslocamento máximo do quadro de vídeo do hero ao rolar (px). */
  heroFrameShift: 48,
  /**
   * Assinatura de entrada da Capa — evento único ao montar a página,
   * não ligado a scroll (por isso não usa heroFrameShift, reservado a
   * um deslocamento do quadro DURANTE a rolagem, um comportamento
   * diferente e ainda não implementado). sweepDuration/secondaryDuration
   * espelham durations.base/fast; os delays existem só para o
   * escalonamento (varredura → resolução secundária) via
   * transition-delay, como o Reveal genérico já faz com sua prop
   * `delay`.
   */
  heroEntrance: {
    sweepDelay: 150,
    sweepDuration: 600,
    secondaryDelay: 550,
    secondaryDuration: 300,
  },
  /**
   * Trilho vivo do rótulo "01 / Edição contínua" — sistema ambiente de
   * baixíssima frequência, não um marquee. Um único segmento laranja
   * atravessa o trilho e some na maior parte do ciclo. Os valores reais
   * vivem como @keyframes em styles.css (mesma disciplina do resto do
   * arquivo: CSS não importa motion.ts em tempo de execução, só mantém
   * os mesmos números por convenção) — listados aqui para referência.
   * startDelay conta a partir de `entered` (não do mount): dá tempo da
   * varredura (heroEntrance) e da resolução de "Agência" terminarem
   * antes da primeira passagem.
   */
  heroRail: {
    startDelay: 1200,
    cycleDuration: 13000,
    travelWindow: 3000,
  },
  /**
   * Abertura sutil ligada ao scroll — o único evento acionado pelo
   * visitante na Capa (distinto da entrada, evento único ao montar, e
   * do trilho, ambiente e autônomo). Não é parallax: mapeia os
   * primeiros `maxScrollPx` de rolagem do documento para um progresso
   * 0–1, aplicado direto via transform em wrappers dedicados — sem
   * easing próprio, sem inércia, para parar exatamente quando o scroll
   * para. Só desktop (>=1024px) e só fora de prefers-reduced-motion.
   * Diferente do resto deste arquivo, estas constantes SÃO importadas
   * e usadas em tempo de execução pelo HeroCover — não há CSS aqui
   * para hardcodear em paralelo.
   */
  heroScrollRelease: {
    maxScrollPx: 300,
    redacaoShiftPx: -10,
    agenciaShiftPx: 9,
  },
} as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
