import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  caseDependencyMessages,
  isLiveSituation,
  organizationDependencyMessages,
  trashFailureDisposition,
  withdrawFirstMessage,
} from "../src/admin/trash-ui.ts";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("Trash is a first-class Admin route and follows Cases in navigation", () => {
  const route = source("src/routes/admin.lixeira.tsx");
  const admin = source("src/routes/admin.tsx");
  const tree = source("src/routeTree.gen.ts");

  assert.match(route, /createFileRoute\("\/admin\/lixeira"\)/);
  assert.match(route, /loader: \(\) => listAdminTrash\(\)/);
  assert.match(route, /<TrashPage data=\{result\.data\}/);
  assert.ok(admin.indexOf('to="/admin/lixeira"') > admin.indexOf('to="/admin/cases"'));
  assert.match(tree, /'\/admin\/lixeira': typeof AdminLixeiraRoute/);
  assert.match(
    tree,
    /const AdminLixeiraRoute = AdminLixeiraRouteImport\.update\(\{[\s\S]*?getParentRoute: \(\) => AdminRoute/,
  );
});

test("all active lists expose the shared accessible Trash row action", () => {
  const expectations = [
    ["src/components/admin/ContentList.tsx", 'entityType="article"'],
    ["src/components/admin/CaseList.tsx", 'entityType="case"'],
    ["src/components/admin/OrganizationList.tsx", 'entityType="organization"'],
    ["src/components/admin/EventList.tsx", 'entityType="event"'],
  ] as const;

  for (const [path, entity] of expectations) {
    const code = source(path);
    assert.match(code, /<TrashAction/);
    assert.ok(code.includes(entity));
    assert.match(code, /router\.invalidate\(\)/);
  }

  const action = source("src/components/admin/TrashAction.tsx");
  assert.match(action, /aria-label=\{`Ações para \$\{label\}`\}/);
  assert.match(action, />\s*Excluir…\s*</);
});

test("live publication situations preserve row blocking and use editor guidance dialog", () => {
  assert.equal(isLiveSituation("published"), true);
  assert.equal(isLiveSituation("changes"), true);
  assert.equal(isLiveSituation("draft"), false);
  assert.equal(isLiveSituation("withdrawn"), false);
  assert.equal(withdrawFirstMessage, "Retire da publicação antes de excluir.");

  const action = source("src/components/admin/TrashAction.tsx");
  assert.match(action, /if \(disabled \|\| busy\) return/);
  assert.match(
    action,
    /if \(placement === "editor" && publicationBlocked\) \{\s*setPublicationInfoOpen\(true\);\s*return;/,
  );
  assert.match(action, /if \(publicationBlocked\) return;\s*setOpen\(true\);\s*void prepare\(\);/);
  assert.match(
    action,
    /const controlDisabled = disabled \|\| busy \|\| \(placement === "row" && publicationBlocked\)/,
  );
  assert.match(action, /const rowGuidance = publicationBlocked \? withdrawFirstMessage/);
  assert.doesNotMatch(action, /const editorGuidance = disabledMessage/);
  assert.doesNotMatch(action, /trash-guidance-/);
  assert.doesNotMatch(
    action,
    /placement === "editor"[\s\S]*?\{withdrawFirstMessage\}[\s\S]*?<\/div>/,
  );
  assert.match(action, /<AlertDialogTitle>Este conteúdo está publicado<\/AlertDialogTitle>/);
  assert.match(action, /Para enviá-lo à Lixeira, retire-o da publicação primeiro\./);
  assert.match(action, />Entendi<\/AdminButton>/);
  assert.doesNotMatch(action, /withdrawAdmin|withdrawSavedDraft|withdrawCase|withdrawOrganization/);
});

test("editor publication guidance performs no dependency lookup or Trash mutation", () => {
  const action = source("src/components/admin/TrashAction.tsx");
  const requestTrash = action.match(/function requestTrash\(\) \{([\s\S]*?)\n {2}\}/)?.[1] ?? "";

  assert.match(requestTrash, /setPublicationInfoOpen\(true\);\s*return;/);
  assert.ok(
    requestTrash.indexOf("setPublicationInfoOpen(true)") < requestTrash.indexOf("prepare()"),
  );
  assert.doesNotMatch(requestTrash, /dependencies\(|moveToTrash\(|trashAdmin/);
  assert.match(action, /disabled=\{controlDisabled\}/);
  assert.match(action, /const controlDisabled = disabled \|\| busy/);
});

test("Trash confirmation is recoverable, relationship-safe, and prevents duplicate submission", () => {
  const action = source("src/components/admin/TrashAction.tsx");
  assert.match(action, /Mover para a lixeira\?/);
  assert.match(action, /poderá ser restaurado depois/);
  assert.match(action, /relações existentes serão preservadas/);
  assert.match(action, /Restaurar não republica o conteúdo/);
  assert.match(action, />\s*Cancelar\s*</);
  assert.match(action, /Mover para a lixeira/);
  assert.match(action, /if \(inFlight\.current \|\| busy/);
  assert.match(action, /role="alert"/);
  assert.match(
    action,
    /disabled=\{busy \|\| loading \|\| preparedVersion === null \|\| impact === null \|\| !!error\}/,
  );
});

test("Case dependency messaging preserves curation and Article relationships", () => {
  const messages = caseDependencyMessages({
    homeCurationPosition: 2,
    relatedArticleDraftCount: 3,
  }).join(" ");
  assert.match(messages, /posição 2/);
  assert.match(messages, /seleção será preservada/);
  assert.match(messages, /depois de ser republicado/);
  assert.match(messages, /3 rascunhos de conteúdo mantêm/);
  assert.match(messages, /relações não serão removidas/);

  const action = source("src/components/admin/TrashAction.tsx");
  assert.match(action, /getAdminCaseTrashDependencies\(\{ data: \{ id \} \}\)/);
});

test("Organization dependency messaging is truthful and blocks confirmation on fetch failure", () => {
  const messages = organizationDependencyMessages({
    referencedByCaseCount: 2,
    referencedByArticleCount: 1,
  }).join(" ");
  assert.match(messages, /2 rascunhos de cases mantêm/);
  assert.match(messages, /1 referência persistida em rascunhos de conteúdo/);
  assert.match(messages, /relações serão preservadas/);
  assert.match(messages, /pode precisar de revisão antes de ser publicado/);

  const action = source("src/components/admin/TrashAction.tsx");
  assert.match(action, /getAdminOrganizationTrashDependencies\(\{ data: \{ id \} \}\)/);
  assert.match(action, /Tentar novamente/);
  assert.match(action, /impact === null \|\| !!error/);
  assert.doesNotMatch(action, /0 dependências/);
});

test("Trash mutations send only identity/version and reconcile from server truth", () => {
  const action = source("src/components/admin/TrashAction.tsx");
  assert.equal(action.match(/\{ data: \{ id, expectedVersion \} \}/g)?.length, 4);
  assert.doesNotMatch(action, /data: \{[^}]*actor|data: \{[^}]*now/);
  assert.equal(trashFailureDisposition("conflict"), "reconcile");
  assert.equal(trashFailureDisposition("blocked"), "reconcile");
  assert.equal(trashFailureDisposition("already-trashed"), "removed");
  assert.equal(trashFailureDisposition("not-found"), "removed");
  assert.equal(trashFailureDisposition("invalid"), "stay");
  assert.match(
    action,
    /if \(disposition === "removed"\) \{[\s\S]*?setOpen\(false\);[\s\S]*?await onChanged\(\);/,
  );
  assert.match(
    action,
    /else if \(disposition === "reconcile"\) \{[\s\S]*?await onReconcile\?\.\(\);/,
  );
  assert.match(action, /setOpen\(false\);\s*await onChanged\(\);\s*} catch/);

  const lists = ["ContentList.tsx", "CaseList.tsx", "OrganizationList.tsx", "EventList.tsx"];
  for (const name of lists) {
    const list = source(`src/components/admin/${name}`);
    assert.match(list, /onChanged=\{\(\) => router\.invalidate\(\)\}/);
    assert.match(list, /onReconcile=\{\(\) => router\.invalidate\(\)\}/);
  }
});

test("editor Trash actions navigate away from now-inaccessible direct routes", () => {
  const expectations = [
    ["src/components/admin/DraftEditor.tsx", 'to: "/admin"'],
    ["src/components/admin/CaseEditor.tsx", 'to: "/admin/cases"'],
    ["src/components/admin/OrganizationEditor.tsx", 'to: "/admin/clientes"'],
    ["src/components/admin/EventEditor.tsx", 'to: "/admin/eventos"'],
  ] as const;

  for (const [path, destination] of expectations) {
    const code = source(path);
    assert.match(code, /placement="editor"/);
    assert.ok(code.includes(destination));
    assert.match(code, /disabled=\{dirty \|\| busy \|\| conflict(?: !== null)?\}/);
    assert.match(code, /navigate\(\{/);
    assert.match(code, /onReconcile=\{reload\}/);
  }
});

test("Case list keeps its compact layout through 768px and expands at 1024px", () => {
  const list = source("src/components/admin/CaseList.tsx");
  assert.doesNotMatch(list, /md:grid-cols-\[minmax\(0,1fr\)_220px_190px_170px_48px\]/);
  assert.match(list, /lg:grid-cols-\[minmax\(0,1fr\)_220px_190px_170px_48px\]/);
  assert.doesNotMatch(list, /md:col-span-1|md:col-start-5/);
  assert.match(list, /lg:col-span-1/);
  assert.match(list, /lg:col-start-5/);
  assert.match(list, /className="break-words text-lg font-semibold/);
});

test("Trash page groups every entity and restores without opening or publishing it", () => {
  const page = source("src/components/admin/TrashPage.tsx");
  assert.match(page, /title="Conteúdos"/);
  assert.match(page, /title="Cases"/);
  assert.match(page, /title="Clientes"/);
  assert.match(page, /title="Eventos"/);
  assert.match(page, /A lixeira está vazia\./);
  assert.match(page, /Restaurar\s+não\s+republica o conteúdo/);
  assert.match(page, /restoreAdminArticle\(\{ data \}\)/);
  assert.match(page, /restoreAdminCase\(\{ data \}\)/);
  assert.match(page, /restoreAdminOrganization\(\{ data \}\)/);
  assert.match(page, /restoreAdminEvent\(\{ data \}\)/);
  assert.match(page, /const data = \{ id: item\.id, expectedVersion: item\.version \}/);
  assert.match(page, /await router\.invalidate\(\)/);
  assert.match(page, /if \(inFlight\.current\) return/);
  assert.doesNotMatch(page, /<Link|navigate\(|publish/);
  assert.match(
    page,
    /data\.articles\.total \+ data\.cases\.total \+ data\.organizations\.total \+ data\.events\.total/,
  );
  assert.match(page, /total > items\.length/);
  assert.match(
    page,
    /Mostrando \{Math\.min\(items\.length, limit\)\} itens mais recentes, de \{total\}\./,
  );
});

test("Permanent Delete is exposed only by the Trash page", () => {
  const page = source("src/components/admin/TrashPage.tsx");
  const action = source("src/components/admin/PermanentDeleteAction.tsx");
  assert.match(page, /<PermanentDeleteAction/);
  assert.match(action, />\s*Excluir permanentemente…\s*</);
  assert.doesNotMatch(`${page}\n${action}`, /Esvaziar lixeira/i);

  for (const path of [
    "src/components/admin/TrashAction.tsx",
    "src/components/admin/ContentList.tsx",
    "src/components/admin/CaseList.tsx",
    "src/components/admin/OrganizationList.tsx",
    "src/components/admin/EventList.tsx",
    "src/components/admin/DraftEditor.tsx",
    "src/components/admin/CaseEditor.tsx",
    "src/components/admin/OrganizationEditor.tsx",
    "src/components/admin/EventEditor.tsx",
  ])
    assert.doesNotMatch(source(path), /PermanentDeleteAction|Excluir permanentemente/);
});

test("Trash server-function wrappers keep server imports inside explicit handlers", () => {
  const functions = source("src/admin/trash-functions.ts");
  assert.doesNotMatch(functions, /function operations\(/);
  assert.doesNotMatch(functions, /function inputOperation\(/);
  assert.equal(
    functions.match(/await import\("\.\.\/server\/editorial\/admin\/http\.ts"\)/g)?.length,
    18,
  );
  assert.equal(
    functions.match(/"\.\.\/server\/editorial\/admin\/trash-operations\.ts"/g)?.length,
    18,
  );
});
