import type { ContentKind, EditorialSituation } from "./contracts.ts";

export type TrashEntityType = "article" | "case" | "organization" | "event";

export type CaseTrashDependencies = {
  homeCurationPosition: number | null;
  relatedArticleDraftCount: number;
};

export type OrganizationTrashDependencies = {
  referencedByCaseCount: number;
  referencedByArticleCount: number;
};

export type ArticlePermanentDeleteDependencies = {
  entityType: "article";
  publicationHead: boolean;
  deletable: boolean;
};

export type CasePermanentDeleteDependencies = {
  entityType: "case";
  publicationHead: boolean;
  homeCurationPosition: number | null;
  relatedArticleDraftCount: number;
  deletable: boolean;
};

export type OrganizationPermanentDeleteDependencies = {
  entityType: "organization";
  publicationHead: boolean;
  referencedByCaseCount: number;
  referencedByArticleCount: number;
  referencedByEventCount: number;
  deletable: boolean;
};

export type EventPermanentDeleteDependencies = {
  entityType: "event";
  publicationHead: boolean;
  relatedCaseDraftCount: number;
  relatedArticleDraftCount: number;
  deletable: boolean;
};

export type PermanentDeleteDependencies =
  | ArticlePermanentDeleteDependencies
  | CasePermanentDeleteDependencies
  | OrganizationPermanentDeleteDependencies
  | EventPermanentDeleteDependencies;

export type TrashDependencies =
  | { entityType: "article" }
  | { entityType: "event" }
  | ({ entityType: "case" } & CaseTrashDependencies)
  | ({ entityType: "organization" } & OrganizationTrashDependencies);

type TrashedBase = {
  id: string;
  version: number;
  situation: EditorialSituation;
  trashedAt: string;
  trashedBy: string;
  lastActivity: string;
};

export type TrashedArticleItem = TrashedBase & {
  entityType: "article";
  kind: ContentKind;
  title: string;
};
export type TrashedCaseItem = TrashedBase & { entityType: "case"; title: string };
export type TrashedOrganizationItem = TrashedBase & {
  entityType: "organization";
  name: string;
};
export type TrashedEventItem = TrashedBase & { entityType: "event"; title: string };
export type TrashedItem =
  TrashedArticleItem | TrashedCaseItem | TrashedOrganizationItem | TrashedEventItem;

export type AdminTrashData = {
  articles: { items: TrashedArticleItem[]; total: number; limit: number };
  cases: { items: TrashedCaseItem[]; total: number; limit: number };
  organizations: { items: TrashedOrganizationItem[]; total: number; limit: number };
  events: { items: TrashedEventItem[]; total: number; limit: number };
};

export const withdrawFirstMessage = "Retire da publicação antes de excluir.";

export function isLiveSituation(situation: EditorialSituation) {
  return situation === "published" || situation === "changes";
}

export function caseDependencyMessages(dependencies: CaseTrashDependencies) {
  const messages: string[] = [];
  if (dependencies.homeCurationPosition !== null)
    messages.push(
      `Este case está selecionado na curadoria da Home, na posição ${dependencies.homeCurationPosition}. A seleção será preservada; ao restaurar, ele só poderá reaparecer nessa posição depois de ser republicado.`,
    );
  if (dependencies.relatedArticleDraftCount > 0)
    messages.push(
      `${dependencies.relatedArticleDraftCount} ${dependencies.relatedArticleDraftCount === 1 ? "rascunho de conteúdo mantém" : "rascunhos de conteúdo mantêm"} uma relação com este case. Essas relações não serão removidas.`,
    );
  return messages;
}

export function organizationDependencyMessages(dependencies: OrganizationTrashDependencies) {
  const messages: string[] = [];
  if (dependencies.referencedByCaseCount > 0)
    messages.push(
      `${dependencies.referencedByCaseCount} ${dependencies.referencedByCaseCount === 1 ? "rascunho de case mantém" : "rascunhos de cases mantêm"} uma relação com esta organização.`,
    );
  if (dependencies.referencedByArticleCount > 0)
    messages.push(
      `Há ${dependencies.referencedByArticleCount} ${dependencies.referencedByArticleCount === 1 ? "referência persistida" : "referências persistidas"} em rascunhos de conteúdo.`,
    );
  if (messages.length)
    messages.push(
      "As relações serão preservadas, mas o trabalho editorial relacionado pode precisar de revisão antes de ser publicado enquanto a organização estiver indisponível.",
    );
  return messages;
}

export function trashFailureMessage(reason: string) {
  if (reason === "blocked") return withdrawFirstMessage;
  if (reason === "conflict")
    return "Este item mudou em outra sessão. A lista será atualizada com a versão mais recente.";
  if (reason === "already-trashed" || reason === "not-found")
    return "Este item não está mais disponível na lista ativa. Atualizando os dados…";
  return "Não foi possível mover este item para a lixeira. Atualize a página e tente novamente.";
}

export function trashFailureDisposition(reason: string) {
  if (reason === "conflict" || reason === "blocked") return "reconcile" as const;
  if (reason === "already-trashed" || reason === "not-found") return "removed" as const;
  return "stay" as const;
}

export function restoreFailureMessage(reason: string) {
  if (reason === "conflict")
    return "Este item mudou em outra sessão. A lixeira será atualizada com a versão mais recente.";
  if (reason === "not-trashed" || reason === "not-found")
    return "Este item não está mais na lixeira. Atualizando os dados…";
  return "Não foi possível restaurar este item. Atualize a página e tente novamente.";
}

export function articlePermanentDeleteBlockerMessages(
  dependencies: ArticlePermanentDeleteDependencies,
) {
  return dependencies.publicationHead
    ? [
        "Este conteúdo ainda possui uma publicação ativa e não pode ser excluído permanentemente. Retire-o da publicação primeiro.",
      ]
    : [];
}

export function casePermanentDeleteBlockerMessages(
  dependencies: Omit<CasePermanentDeleteDependencies, "entityType" | "deletable">,
) {
  const messages: string[] = [];
  if (dependencies.publicationHead)
    messages.push(
      "Este case ainda possui uma publicação ativa. Retire-o da publicação antes de excluí-lo permanentemente.",
    );
  if (dependencies.homeCurationPosition !== null)
    messages.push(
      `Este case ainda está selecionado na curadoria da Home, na posição ${dependencies.homeCurationPosition}. Remova-o da curadoria antes de excluí-lo permanentemente.`,
    );
  if (dependencies.relatedArticleDraftCount > 0) {
    const count = dependencies.relatedArticleDraftCount;
    messages.push(
      count === 1
        ? "1 rascunho de conteúdo ainda referencia este case. Remova essa relação antes de excluí-lo permanentemente."
        : `${count} rascunhos de conteúdo ainda referenciam este case. Remova essas relações antes de excluí-lo permanentemente.`,
    );
  }
  return messages;
}

export function organizationPermanentDeleteBlockerMessages(
  dependencies: Omit<OrganizationPermanentDeleteDependencies, "entityType" | "deletable">,
) {
  const messages: string[] = [];
  if (dependencies.publicationHead)
    messages.push(
      "Esta organização ainda possui uma publicação ativa. Retire-a da publicação antes de excluí-la permanentemente.",
    );
  if (dependencies.referencedByCaseCount > 0) {
    const count = dependencies.referencedByCaseCount;
    messages.push(
      count === 1
        ? "1 rascunho de case ainda mantém relação com esta organização. Remova essa relação antes de excluí-la permanentemente."
        : `${count} rascunhos de cases ainda mantêm relação com esta organização. Remova essas relações antes de excluí-la permanentemente.`,
    );
  }
  if (dependencies.referencedByArticleCount > 0) {
    const count = dependencies.referencedByArticleCount;
    messages.push(
      count === 1
        ? "1 rascunho de conteúdo ainda mantém relação com esta organização. Remova essa relação antes de excluí-la permanentemente."
        : `${count} rascunhos de conteúdo ainda mantêm relação com esta organização. Remova essas relações antes de excluí-la permanentemente.`,
    );
  }
  if (dependencies.referencedByEventCount > 0) {
    const count = dependencies.referencedByEventCount;
    messages.push(
      count === 1
        ? "1 rascunho de evento ainda mantém relação com esta organização. Remova essa relação antes de excluí-la permanentemente."
        : `${count} rascunhos de eventos ainda mantêm relação com esta organização. Remova essas relações antes de excluí-la permanentemente.`,
    );
  }
  return messages;
}

export function eventPermanentDeleteBlockerMessages(
  dependencies: Omit<EventPermanentDeleteDependencies, "entityType" | "deletable">,
) {
  const messages: string[] = [];
  if (dependencies.publicationHead)
    messages.push(
      "Este evento ainda possui uma publicação ativa. Retire-o da publicação antes de excluí-lo permanentemente.",
    );
  if (dependencies.relatedCaseDraftCount > 0) {
    const count = dependencies.relatedCaseDraftCount;
    messages.push(
      count === 1
        ? "1 rascunho de case ainda referencia este evento. Remova essa relação antes de excluí-lo permanentemente."
        : `${count} rascunhos de cases ainda referenciam este evento. Remova essas relações antes de excluí-lo permanentemente.`,
    );
  }
  if (dependencies.relatedArticleDraftCount > 0) {
    const count = dependencies.relatedArticleDraftCount;
    messages.push(
      count === 1
        ? "1 rascunho de conteúdo ainda referencia este evento. Remova essa relação antes de excluí-lo permanentemente."
        : `${count} rascunhos de conteúdo ainda referenciam este evento. Remova essas relações antes de excluí-lo permanentemente.`,
    );
  }
  return messages;
}

export function permanentDeleteBlockerMessages(dependencies: PermanentDeleteDependencies) {
  if (dependencies.entityType === "article")
    return articlePermanentDeleteBlockerMessages(dependencies);
  if (dependencies.entityType === "case") return casePermanentDeleteBlockerMessages(dependencies);
  if (dependencies.entityType === "event") return eventPermanentDeleteBlockerMessages(dependencies);
  return organizationPermanentDeleteBlockerMessages(dependencies);
}

export function permanentDeleteFailureMessage(reason: string) {
  if (reason === "not-found")
    return "Este item já foi excluído permanentemente ou não está mais disponível. Atualizando a lixeira…";
  if (reason === "not-trashed")
    return "Este item não está mais na lixeira e não pode ser excluído permanentemente daqui. Atualizando os dados…";
  if (reason === "conflict")
    return "Este item mudou em outra sessão. A lixeira será atualizada com a versão mais recente.";
  if (reason === "blocked")
    return "Novas dependências impedem a exclusão permanente. Verifique os bloqueios antes de tentar novamente.";
  return "Não foi possível excluir permanentemente este item. Tente novamente.";
}

export function permanentDeleteFailureDisposition(reason: string) {
  if (reason === "not-found" || reason === "not-trashed") return "removed" as const;
  if (reason === "conflict") return "reconcile" as const;
  if (reason === "blocked") return "blocked" as const;
  return "stay" as const;
}
