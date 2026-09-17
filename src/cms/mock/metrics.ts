import type { SiteMetric } from "../types";

/**
 * MM EM NÚMEROS — somente métricas explicitamente confirmadas pelo cliente.
 *
 * As quatro métricas abaixo foram fornecidas e aprovadas explicitamente pela
 * cliente (rodada "Quem somos + MM Editorial em números"), substituindo o
 * estado parcial anterior (apenas "30+ anos"): o conjunto de quatro
 * categorias do briefing original está agora completo com valores reais.
 *
 * Novas métricas só entram aqui com valor e base factual igualmente aprovados.
 */
export const mockSiteMetrics: SiteMetric[] = [
  {
    id: "mm-experience-years",
    status: "published",
    publicationApproved: true,
    prefix: "+ de ",
    value: 30,
    suffix: " anos",
    label: "atuando no mercado",
    order: 1,
  },
  {
    id: "mm-clients-served",
    status: "published",
    publicationApproved: true,
    prefix: "+ de ",
    value: 100,
    label: "clientes atendidos",
    order: 2,
  },
  {
    id: "mm-stories-generated",
    status: "published",
    publicationApproved: true,
    prefix: "+ de ",
    value: 10000,
    label: "matérias geradas",
    order: 3,
  },
  {
    id: "mm-average-contract-length",
    status: "published",
    publicationApproved: true,
    prefix: "+ de ",
    value: 5,
    suffix: " anos",
    label: "é a média dos nossos contratos com os clientes",
    order: 4,
  },
];
