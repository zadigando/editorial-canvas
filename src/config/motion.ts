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
} as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
