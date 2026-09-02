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
   * Inversão editorial positivo/negativo — evento ambiente ÚNICO por
   * montagem da Capa, não um loop. Depois que a Capa fica completamente
   * parada, um limite único varre a composição inteira da esquerda para
   * a direita, revelando a mesma composição com o par preto/branco
   * invertido (nunca um novo layout, só paleta), segura, reverte, e a
   * Capa permanece em Estado A dali em diante — sem reinício, sem
   * temporizador periódico. Laranja nunca inverte.
   *
   * Os valores reais (percentuais dos @keyframes, iteration-count: 1 +
   * fill-mode: forwards em vez de infinite) vivem em styles.css, mesma
   * disciplina do resto deste arquivo — startDelay conta a partir de
   * `entered` e só se aplica a este único passe. sequenceDuration é só
   * o comprimento da animação CSS (não um período que se repete);
   * reveal/reverseDuration são os dois limites em movimento (idênticos);
   * holdB é quanto tempo o Estado B fica firme antes de reverter. A
   * sequência inteira, do ponto de vista visual, termina bem antes do
   * fim de sequenceDuration (ver styles.css) — o restante é só folga
   * não retunada nesta passagem, sem efeito funcional.
   */
  heroInversion: {
    startDelay: 8000,
    sequenceDuration: 24000,
    revealDuration: 800,
    holdBDuration: 6000,
    reverseDuration: 800,
  },
} as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
