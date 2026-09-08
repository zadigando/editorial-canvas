import type { Client } from "../types";

/**
 * CONTEÚDO DE EXEMPLO (DESENVOLVIMENTO).
 * Os nomes abaixo constam do briefing, porém logos e exposição pública
 * dependem de aprovação. Por isso `publicationApproved: false` é o padrão
 * e nenhuma logo é declarada (nada de arquivos inventados).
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
    // como cliente atual — as demais marcas abaixo não têm status
    // confirmado ainda, por isso não recebem `isCurrent`/`relationshipLabel`.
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
