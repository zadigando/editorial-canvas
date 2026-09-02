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
   * Inversão editorial positivo/negativo — sistema ambiente de
   * baixíssima frequência que substitui o trilho vivo (o segmento
   * laranja autônomo não justificou, sozinho, outro sistema de
   * movimento; o trilho em si permanece como regra estática, sem
   * animação). Depois que a Capa fica completamente parada, um limite
   * único varre a composição inteira da esquerda para a direita,
   * revelando a mesma composição com o par preto/branco invertido —
   * nunca um novo layout, só paleta. Laranja nunca inverte.
   *
   * Os valores reais (percentuais dos @keyframes) vivem em styles.css,
   * mesma disciplina do resto deste arquivo — startDelay conta a partir
   * de `entered`, como heroRail fazia. cycleDuration é o período
   * completo de um ciclo (repouso A → revelação → repouso B → reversão
   * → repouso A longo, até repetir); reveal/reverseDuration são os dois
   * limites em movimento (idênticos); holdB é quanto tempo o Estado B
   * fica firme antes de reverter. O resto do ciclo (~16.4s) é o
   * "intervalo longo" de repouso em A pedido pela especificação — não
   * tem constante própria porque é só o que sobra do total.
   */
  heroInversion: {
    startDelay: 8000,
    cycleDuration: 24000,
    revealDuration: 800,
    holdBDuration: 6000,
    reverseDuration: 800,
  },
} as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
