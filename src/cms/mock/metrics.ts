import type { SiteMetric } from "../types";

/**
 * MM EM NÚMEROS — somente métricas explicitamente confirmadas pelo cliente.
 *
 * "Há mais de 30 anos" / "mais de 30 anos" foi confirmado por Marcel na
 * rodada de feedback ABAV e já integra a copy institucional aprovada da Home.
 * Portanto esta métrica deixa de ser placeholder/inferência e pode aparecer
 * como prova quantitativa real.
 *
 * Novas métricas só entram aqui com valor e base factual igualmente aprovados.
 */
export const mockSiteMetrics: SiteMetric[] = [
  {
    id: "mm-experience-years",
    status: "published",
    publicationApproved: true,
    label: "anos de experiência em comunicação",
    value: 30,
    suffix: "+",
    order: 1,
  },
];
