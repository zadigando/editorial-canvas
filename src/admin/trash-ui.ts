import type { ContentKind, EditorialSituation } from "./contracts.ts";

export type TrashEntityType = "article" | "case" | "organization";

export type CaseTrashDependencies = {
  homeCurationPosition: number | null;
  relatedArticleDraftCount: number;
};

export type OrganizationTrashDependencies = {
  referencedByCaseCount: number;
  referencedByArticleCount: number;
};

export type TrashDependencies =
  | { entityType: "article" }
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
export type TrashedItem = TrashedArticleItem | TrashedCaseItem | TrashedOrganizationItem;

export type AdminTrashData = {
  articles: { items: TrashedArticleItem[]; total: number; limit: number };
  cases: { items: TrashedCaseItem[]; total: number; limit: number };
  organizations: { items: TrashedOrganizationItem[]; total: number; limit: number };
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
