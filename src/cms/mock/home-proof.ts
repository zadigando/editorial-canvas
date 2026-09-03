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
 * Os fatos usados em `detail` foram rechecados no material histórico
 * publicado pela própria MM:
 * - https://mmeditorial.com.br/portfolio_page/hi-way/
 * - https://mmeditorial.com.br/portfolio_page/fenatran-2013/
 *
 * A redação abaixo resume somente o papel e a escala documentados nessas
 * páginas. Nenhum número, data ou atribuição foi inferido.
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
        "No lançamento do Iveco HI-WAY no Chile, a MM teve responsabilidade total pela imprensa em uma operação que reuniu 100 jornalistas brasileiros.",
    },
    fragments: [
      {
        id: "proof-fenatran",
        kind: "event",
        label: "Evento e imprensa",
        title: "Fenatran",
        detail:
          "A MM participou ativamente de seis edições seguidas da Fenatran, formando o pool de imprensa em operações com até 500 profissionais por edição.",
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
