import type { HomeProofModule } from "../types";

/**
 * CONTEÚDO HISTÓRICO DE EXEMPLO (SOMENTE DESENVOLVIMENTO).
 *
 * Os nomes das operações abaixo foram localizados na auditoria do site
 * público anterior. Isso demonstra a arquitetura visual, mas NÃO constitui
 * aprovação para o novo site. O módulo inteiro permanece draft, sample e
 * publicationApproved:false até validação editorial e jurídica — inclusive
 * das futuras imagens/documentos.
 */
export const mockHomeProofModules: HomeProofModule[] = [
  {
    id: "home-proof-automotive-sample",
    status: "draft",
    publicationApproved: false,
    isSampleContent: true,
    label: "Automotivo como prova",
    title: "O que a profundidade deixa no arquivo.",
    introduction:
      "Operações de imprensa, eventos e publicações reunidas como evidência de trabalho — não como catálogo.",
    primary: {
      id: "proof-iveco-hi-way-chile",
      kind: "operation",
      label: "Operação internacional",
      title: "Iveco HI-WAY",
      context: "Lançamento no Chile",
    },
    fragments: [
      {
        id: "proof-hannover-iaa",
        kind: "press",
        label: "Imprensa internacional",
        title: "Hannover / IAA",
      },
      {
        id: "proof-fenatran",
        kind: "event",
        label: "Evento e imprensa",
        title: "Fenatran",
      },
      {
        id: "proof-custom-publications",
        kind: "publication",
        label: "Trabalho editorial",
        title: "Publicações customizadas",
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
