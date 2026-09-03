import type { HomeProofModule } from "../types";

/**
 * CONTEÚDO REAL DE APRESENTAÇÃO — não confundir com conteúdo de exemplo.
 *
 * As operações abaixo (Iveco HI-WAY no Chile, cobertura na Fenatran) foram
 * localizadas na auditoria do site público anterior da MM — são operações
 * reais e já públicas, não fabricadas. Ainda não passaram pelo fluxo de
 * aprovação/migração da nova redação (por isso `publicationApproved:
 * false`, honestamente) e não são conteúdo de exemplo de desenvolvimento
 * (por isso `isSampleContent: false`). `isPresentationContent: true` é o
 * único motivo pelo qual aparecem — o mesmo caminho de visibilidade usado
 * pelas matérias reais do Fluxo Editorial (ver
 * mock/presentation-posts.ts e providers/local.ts): visível em
 * desenvolvimento ou em build de apresentação explícito, nunca em
 * produção final por padrão.
 *
 * `detail` em cada evidência é uma frase ancorada no que já está
 * documentado aqui (kind/label/contexto) — nenhum número, data ou escala
 * não verificados foi adicionado. A descrição da Fenatran como "a
 * principal feira de transporte rodoviário de cargas da América Latina"
 * é um fato público verificado (fenatran.com.br), não uma alegação sobre
 * a operação específica da MM.
 */
export const mockHomeProofModules: HomeProofModule[] = [
  {
    id: "home-proof-automotive",
    status: "published",
    publicationApproved: false,
    isSampleContent: false,
    isPresentationContent: true,
    label: "Profundidade",
    title: "O que essa profundidade produziu no automotivo",
    introduction:
      "Mais de uma década de operações de imprensa ao lado da cadeia de veículos comerciais, no Brasil e fora dele.",
    primary: {
      id: "proof-iveco-hi-way-chile",
      kind: "operation",
      label: "Operação internacional",
      title: "Iveco HI-WAY",
      context: "Lançamento no Chile",
      detail:
        "A MM conduziu a operação de assessoria de imprensa para o lançamento do Iveco HI-WAY no Chile — coordenação com a imprensa local, fora do Brasil, em nome do cliente.",
    },
    fragments: [
      {
        id: "proof-fenatran",
        kind: "event",
        label: "Evento e imprensa",
        title: "Fenatran",
        detail:
          "Cobertura de imprensa da MM na Fenatran, a principal feira de transporte rodoviário de cargas da América Latina, em São Paulo.",
      },
    ],
    relationshipClientIds: [
      "cli-iveco",
      "cli-zf",
      "cli-trw",
      "cli-foton",
      "cli-librelato",
    ],
  },
];
