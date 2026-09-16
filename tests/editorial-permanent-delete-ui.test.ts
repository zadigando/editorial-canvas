import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  articlePermanentDeleteBlockerMessages,
  casePermanentDeleteBlockerMessages,
  eventPermanentDeleteBlockerMessages,
  organizationPermanentDeleteBlockerMessages,
  permanentDeleteFailureDisposition,
  permanentDeleteFailureMessage,
} from "../src/admin/trash-ui.ts";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const action = source("src/components/admin/PermanentDeleteAction.tsx");
const page = source("src/components/admin/TrashPage.tsx");

test("Permanent Delete dialog carries the complete irreversible warning without typed confirmation", () => {
  assert.match(action, /<AlertDialogTitle>Excluir permanentemente\?<\/AlertDialogTitle>/);
  assert.match(action, /“\{label\}” será removido permanentemente e não poderá ser restaurado/);
  assert.match(action, /Esta ação é\s+irreversível/);
  assert.match(action, /registro da exclusão será preservado para auditoria/);
  assert.match(action, /Mídias\s+armazenadas não são excluídas automaticamente/);
  assert.match(action, />\s*Cancelar\s*</);
  assert.match(action, /\{busy \? "Excluindo…" : "Excluir permanentemente"\}/);
  assert.doesNotMatch(action, /input|digite|type the|typed-title/i);
});

test("Article opens ready without a dependency request and sends only id/version", () => {
  assert.match(
    action,
    /item\.entityType === "article"\s*\? \{ entityType: "article", publicationHead: false, deletable: true \}/,
  );
  assert.match(action, /if \(item\.entityType !== "article"\) void prepare\(request\)/);
  assert.match(action, /const data = \{ id: item\.id, expectedVersion: item\.version \}/);
  assert.match(action, /permanentDeleteAdminArticle\(\{ data \}\)/);
  assert.match(action, /permanentDeleteAdminCase\(\{ data \}\)/);
  assert.match(action, /permanentDeleteAdminOrganization\(\{ data \}\)/);
  assert.match(action, /permanentDeleteAdminEvent\(\{ data \}\)/);
  assert.doesNotMatch(action, /data: \{[^}]*actor|data: \{[^}]*now|data: \{[^}]*attemptId/);

  assert.deepEqual(
    articlePermanentDeleteBlockerMessages({
      entityType: "article",
      publicationHead: true,
      deletable: false,
    }),
    [
      "Este conteúdo ainda possui uma publicação ativa e não pode ser excluído permanentemente. Retire-o da publicação primeiro.",
    ],
  );
});

test("Case preview is on-demand, fail-closed, and explains every blocker", () => {
  assert.match(action, /getAdminCasePermanentDeleteDependencies\(\{ data: \{ id: item\.id \} \}\)/);
  assert.ok(
    action.indexOf("getAdminCasePermanentDeleteDependencies") < action.indexOf("requestDelete"),
  );
  assert.doesNotMatch(
    action.slice(0, action.indexOf("export function")),
    /dependencyPreview\(item\)/,
  );
  assert.match(action, /Verificando dependências…/);
  assert.match(action, /loading \|\| !dependencies\?\.deletable \|\| !!error/);

  const messages = casePermanentDeleteBlockerMessages({
    publicationHead: true,
    homeCurationPosition: 3,
    relatedArticleDraftCount: 2,
  }).join(" ");
  assert.match(messages, /publicação ativa/);
  assert.match(messages, /posição 3/);
  assert.match(messages, /2 rascunhos de conteúdo ainda referenciam/);
  assert.match(messages, /Remova essas relações/);
  assert.equal(
    casePermanentDeleteBlockerMessages({
      publicationHead: false,
      homeCurationPosition: null,
      relatedArticleDraftCount: 0,
    }).length,
    0,
  );
});

test("Organization preview explains publication, Case, and Article blockers with pluralization", () => {
  assert.match(
    action,
    /getAdminOrganizationPermanentDeleteDependencies\(\{ data: \{ id: item\.id \} \}\)/,
  );
  const singular = organizationPermanentDeleteBlockerMessages({
    publicationHead: true,
    referencedByCaseCount: 1,
    referencedByArticleCount: 1,
    referencedByEventCount: 1,
  }).join(" ");
  assert.match(singular, /publicação ativa/);
  assert.match(singular, /1 rascunho de case ainda mantém/);
  assert.match(singular, /1 rascunho de conteúdo ainda mantém/);
  assert.match(singular, /1 rascunho de evento ainda mantém/);

  const plural = organizationPermanentDeleteBlockerMessages({
    publicationHead: false,
    referencedByCaseCount: 2,
    referencedByArticleCount: 4,
    referencedByEventCount: 3,
  }).join(" ");
  assert.match(plural, /2 rascunhos de cases ainda mantêm/);
  assert.match(plural, /4 rascunhos de conteúdo ainda mantêm/);
  assert.match(plural, /3 rascunhos de eventos ainda mantêm/);

  assert.equal(
    organizationPermanentDeleteBlockerMessages({
      publicationHead: false,
      referencedByCaseCount: 0,
      referencedByArticleCount: 0,
      referencedByEventCount: 0,
    }).length,
    0,
  );
});

test("Event preview is on-demand, fail-closed, and explains every blocker", () => {
  assert.match(
    action,
    /getAdminEventPermanentDeleteDependencies\(\{ data: \{ id: item\.id \} \}\)/,
  );
  assert.ok(
    action.indexOf("getAdminEventPermanentDeleteDependencies") < action.indexOf("requestDelete"),
  );

  const messages = eventPermanentDeleteBlockerMessages({
    publicationHead: true,
    relatedCaseDraftCount: 2,
    relatedArticleDraftCount: 1,
  }).join(" ");
  assert.match(messages, /publicação ativa/);
  assert.match(messages, /2 rascunhos de cases ainda referenciam/);
  assert.match(messages, /1 rascunho de conteúdo ainda referencia/);
  assert.equal(
    eventPermanentDeleteBlockerMessages({
      publicationHead: false,
      relatedCaseDraftCount: 0,
      relatedArticleDraftCount: 0,
    }).length,
    0,
  );
});

test("Preview failure remains blocking and exposes an explicit retry", () => {
  assert.match(action, /setDependencies\(null\)/);
  assert.match(action, /setErrorPhase\("preview"\)/);
  assert.match(action, /role="alert"/);
  assert.match(action, /if \(errorPhase === "preview"\) void prepare\(\)/);
  assert.match(action, />\s*Tentar novamente\s*</);
  assert.doesNotMatch(action, /catch[\s\S]{0,300}deletable: true/);
});

test("Mutation blockers replace the preview and disable confirmation without a retry loop", () => {
  assert.match(action, /if \(reason === "blocked"\) \{\s*const blockers = result\.data\.blockers;/);
  assert.match(action, /"homeCurationPosition" in blockers/);
  assert.match(action, /"referencedByCaseCount" in blockers/);
  assert.match(action, /setAuthoritativeBlock\(true\)/);
  assert.match(action, /O estado mudou desde a última verificação/);
  assert.match(action, />\s*Verificar novamente\s*</);
  assert.doesNotMatch(action, /disposition === "blocked"[\s\S]{0,300}permanentlyDelete\(item\)/);
});

test("not-found, not-trashed, and conflict reconcile without reusing a stale version", () => {
  assert.equal(permanentDeleteFailureDisposition("not-found"), "removed");
  assert.equal(permanentDeleteFailureDisposition("not-trashed"), "removed");
  assert.equal(permanentDeleteFailureDisposition("conflict"), "reconcile");
  assert.equal(permanentDeleteFailureDisposition("blocked"), "blocked");
  assert.match(permanentDeleteFailureMessage("not-found"), /já foi excluído permanentemente/);
  assert.match(permanentDeleteFailureMessage("not-trashed"), /não está mais na lixeira/);
  assert.match(permanentDeleteFailureMessage("conflict"), /mudou em outra sessão/);
  assert.match(
    action,
    /if \(disposition === "removed" \|\| disposition === "reconcile"\) \{[\s\S]*?setOpen\(false\);[\s\S]*?await refreshTrash\(onReconcile\);/,
  );
  assert.doesNotMatch(action, /disposition === "reconcile"[\s\S]{0,300}confirm\(\)/);
});

test("a post-mutation refresh failure is not misreported as a failed deletion", () => {
  assert.match(action, /async function refreshTrash/);
  assert.match(action, /await refreshTrash\(onChanged\)/);
  assert.match(action, /A lixeira não pôde ser atualizada automaticamente/);
  assert.doesNotMatch(action, /if \(result\.data\.ok\) \{[\s\S]*?await onChanged\(\)[\s\S]*?\}/);
});

test("generation and in-flight guards prevent stale previews and duplicate deletion", () => {
  assert.match(action, /const generation = useRef\(0\)/);
  assert.match(action, /const inFlight = useRef\(false\)/);
  assert.match(action, /if \(request !== generation\.current\) return/);
  assert.match(action, /generation\.current\+\+;\s*setOpen\(false\)/);
  assert.match(action, /inFlight\.current \|\|/);
  assert.match(action, /if \(!onMutationStart\(key\)\) return/);
});

test("Restore and Permanent Delete share the page mutation lock", () => {
  assert.match(page, /const inFlight = useRef\(false\)/);
  assert.match(page, /if \(inFlight\.current\) return false/);
  assert.match(page, /setBusyAction\("permanent-delete"\)/);
  assert.match(page, /disabled=\{busyId !== null\}/g);
  assert.match(page, /onMutationStart=\{onPermanentDeleteStart\}/);
  assert.match(page, /onMutationEnd=\{onPermanentDeleteEnd\}/);
  assert.match(page, /busyId === key && busyAction === "restore"/);
});

test("Permanent Delete UI remains browser-safe and accessible", () => {
  const staticImports = action.match(/^import .*$/gm) ?? [];
  assert.doesNotMatch(
    staticImports.join("\n"),
    /server\/editorial|persistence|admin\/trash-operations|D1|sql/i,
  );
  assert.match(action, /<AlertDialogTitle>/);
  assert.match(action, /<AlertDialogDescription>/);
  assert.match(action, /role="status" aria-live="polite"/);
  assert.match(action, /role="alert"/);
  assert.match(action, /aria-label=\{`Excluir permanentemente \$\{label\}`\}/);
});
