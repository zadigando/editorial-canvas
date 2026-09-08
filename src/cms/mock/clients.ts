import type { Client } from "../types";

/**
 * CONTEÚDO DE EXEMPLO (DESENVOLVIMENTO).
 * Os nomes abaixo constam do briefing, porém logos e exposição pública
 * dependem de aprovação. Por isso `publicationApproved: false` é o padrão
 * e nenhuma logo é declarada (nada de arquivos inventados).
 *
 * `logoLight` continua deliberadamente ausente aqui, mesmo havendo agora
 * arquivos reais de logo em `public/logos/historical/` (ver
 * `src/cms/mock/historical-brands.ts`): este `Client` também alimenta a
 * lista "Relações no arquivo" do capítulo 04 (AutomotiveProofSection),
 * que já teria passado a renderizar essas logos automaticamente em vez
 * do wordmark em texto — uma mudança visual no capítulo 04 que este
 * passe explicitamente não deve tocar. O trilho de marcas históricas da
 * home usa uma fonte de dados própria e desacoplada por isso.
 */
export const mockClients: Client[] = [
  {
    id: "cli-iveco",
    name: "Iveco",
    slug: "iveco",
    sector: "Automotivo / Veículos comerciais",
    publicationApproved: false,
    isSampleContent: true,
    order: 1,
    // Fato confirmado explicitamente (não uma inferência): a relação com
    // a Iveco é histórica, não uma conta em vigor. Nunca deve aparecer
    // como cliente atual.
    isCurrent: false,
    relationshipLabel: "Relação histórica",
    relatedCaseIds: ["case-exemplo-1"],
    relatedReleaseIds: ["release-exemplo-1"],
  },
  {
    id: "cli-zf",
    name: "ZF",
    slug: "zf",
    sector: "Automotivo / Sistemas e tecnologia",
    publicationApproved: false,
    isSampleContent: true,
    order: 2,
    relatedCaseIds: ["case-exemplo-1"],
  },
  {
    id: "cli-trw",
    name: "TRW",
    slug: "trw",
    sector: "Automotivo / Autopeças",
    publicationApproved: false,
    isSampleContent: true,
    order: 3,
  },
  {
    id: "cli-foton",
    name: "Foton",
    slug: "foton",
    sector: "Automotivo / Veículos comerciais",
    publicationApproved: false,
    isSampleContent: true,
    order: 4,
  },
  {
    id: "cli-librelato",
    name: "Librelato",
    slug: "librelato",
    sector: "Transporte / Implementos rodoviários",
    publicationApproved: false,
    isSampleContent: true,
    order: 5,
  },
];
