import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { test } from "node:test";

// ---------------------------------------------------------------------------
// Slice C — visible Event Admin authoring UI. This repo's established
// convention (see hero-responsive.test.ts, hybrid-metrics.test.ts) is
// source-string/regex assertions against the real .tsx source, not a
// component-rendering harness — followed exactly here.
// ---------------------------------------------------------------------------

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("1. Eventos appears in the protected Admin navigation", () => {
  const nav = source("src/routes/admin.tsx");
  assert.match(nav, /to="\/admin\/eventos"/);
  assert.match(nav, />\s*Eventos\s*</);
});

test("2. Event list renders server-bound items via the Event Admin list boundary", () => {
  const list = source("src/components/admin/EventList.tsx");
  assert.match(list, /import type \{ EventListPage \} from "\.\.\/\.\.\/admin\/event-contracts"/);
  assert.match(list, /data\.items\.map/);
  assert.match(list, /item\.situation/);
  assert.match(list, /item\.lastActivity/);
  assert.match(list, /to="\/admin\/eventos\/\$contentId"/);
});

test("3. Create UI requires an explicit occurrence precision/start before it is enabled", () => {
  const list = source("src/components/admin/EventList.tsx");
  assert.match(list, /const canCreate = title\.trim\(\) && occurrence\.start\.trim\(\)/);
  assert.match(list, /disabled=\{busy \|\| !canCreate\}/);
  // create() itself sends the occurrence object through, unmodified.
  assert.match(list, /createAdminEvent\(\{ data: \{ title, occurrence \} \}\)/);
});

test("4. Create does not fabricate the current date/year as a default occurrence", () => {
  const list = source("src/components/admin/EventList.tsx");
  const occurrenceEditor = source("src/components/admin/OccurrenceEditor.tsx");
  assert.doesNotMatch(list, /new Date\(/);
  assert.doesNotMatch(occurrenceEditor, /new Date\(/);
  assert.doesNotMatch(occurrenceEditor, /getFullYear/);
  // blankOccurrence yields an empty, unfilled start — never today's date.
  assert.match(occurrenceEditor, /return \{ precision, start: "" \};/);
});

test("5. Event editor renders all v1 fields and no forbidden event-management fields", () => {
  const editor = source("src/components/admin/EventEditor.tsx");
  for (const marker of [
    "Título",
    "Resumo",
    "OccurrenceEditor",
    "Local",
    "Organizações relacionadas",
    "CoverEditor",
    "BodyEditor",
    "Endereço canônico",
  ])
    assert.ok(editor.includes(marker), `expected EventEditor to render ${marker}`);
  for (const forbidden of [
    /ticket/i,
    /RSVP/i,
    /check-in/i,
    /palestrante/i,
    /inscri[çc][ãa]o/i,
    /capacidade/i,
    /pagamento/i,
    /recorr[êe]ncia/i,
    /\bCRM\b/,
    /participante/i,
  ])
    assert.doesNotMatch(editor, forbidden);
});

test("6. Occurrence precision changes clear incompatible values rather than reinterpreting them", () => {
  const occurrenceEditor = source("src/components/admin/OccurrenceEditor.tsx");
  const setPrecisionBody = occurrenceEditor.slice(
    occurrenceEditor.indexOf("function setPrecision"),
    occurrenceEditor.indexOf("function setStart"),
  );
  assert.match(setPrecisionBody, /onChange\(emptyOccurrence\(precision\)\)/);
  assert.doesNotMatch(setPrecisionBody, /\.\.\.value/);
  // Native input types match precision 1:1 — never a looser client format.
  assert.match(occurrenceEditor, /type="month"/);
  assert.match(occurrenceEditor, /type="date"/);
});

test("7. Save sends the correct, complete Event payload", () => {
  const editor = source("src/components/admin/EventEditor.tsx");
  const saveCall = editor.slice(
    editor.indexOf("await saveAdminEvent({"),
    editor.indexOf("});", editor.indexOf("await saveAdminEvent({")),
  );
  for (const field of [
    "id: saved.id",
    "expectedVersion: saved.version",
    "title,",
    "summary,",
    "slug,",
    "occurrence,",
    "location,",
    "organizationRefs,",
    "cover,",
    "document,",
    "mediaReview:",
  ])
    assert.ok(saveCall.includes(field), `expected save payload to include ${field}`);
});

test("8. Stale save conflict is surfaced, never silently overwritten", () => {
  const editor = source("src/components/admin/EventEditor.tsx");
  assert.match(editor, /if \(!result\.data\.saved\) \{\s*setConflict\(true\);/);
  assert.match(editor, /Há uma versão mais recente/);
  assert.match(editor, /Recarregar versão mais recente/);
});

test("9. Organization refs round-trip through state and the save payload", () => {
  const editor = source("src/components/admin/EventEditor.tsx");
  assert.match(editor, /useState\(initial\.organizationRefs\)/);
  assert.match(editor, /organizationRefs,\s*\n\s*cover,/);
  assert.match(editor, /setOrganizationRefs\(next\.organizationRefs\)/);
});

test("10. Cover/media-review UI reuses the existing native-media architecture, no new upload path", () => {
  const editor = source("src/components/admin/EventEditor.tsx");
  assert.match(editor, /import \{ CoverEditor \} from "\.\/CoverEditor"/);
  assert.match(editor, /import \{ BodyEditor \} from "\.\/BodyEditor"/);
  assert.match(editor, /target="event\.cover"/);
  assert.doesNotMatch(editor, /new XMLHttpRequest|fetch\(.*upload/i);
  assert.throws(() =>
    readFileSync(new URL("../src/components/admin/EventCoverEditor.tsx", import.meta.url)),
  );
});

test("11. Publish/withdraw actions use the Event Admin server functions", () => {
  const editor = source("src/components/admin/EventEditor.tsx");
  assert.match(
    editor,
    /import \{\s*openAdminEvent,\s*publishAdminEvent,\s*saveAdminEvent,\s*withdrawAdminEvent,\s*\} from "\.\.\/\.\.\/admin\/event-functions"/,
  );
  assert.match(editor, /const fn = action === "publish" \? publishAdminEvent : withdrawAdminEvent/);
});

test("12. Publication history and situation are presented via the shared Admin pattern", () => {
  const editor = source("src/components/admin/EventEditor.tsx");
  assert.match(editor, /<Situation value=\{saved\.situation\} \/>/);
  assert.match(editor, /Histórico de publicação/);
  assert.match(editor, /saved\.history\.map/);
});

test("13. No fake public Event link exists anywhere in the editor or preview", () => {
  const editor = source("src/components/admin/EventEditor.tsx");
  assert.doesNotMatch(editor, /Ver (evento|página pública) no site/);
  assert.doesNotMatch(editor, /href=\{saved\.publicPath\}/);
  const preview = source("src/routes/admin.previa-evento.$contentId.tsx");
  assert.match(preview, /não tem página pública ainda/);
  assert.doesNotMatch(preview, /<a\s+href=\{item\.publicPath\}/);
});

// ---------------------------------------------------------------------------
// ARTICLE / CASE Event pickers
// ---------------------------------------------------------------------------

test("14. Article editor renders an Eventos relacionados selector", () => {
  const draftEditor = source("src/components/admin/DraftEditor.tsx");
  assert.match(draftEditor, /Eventos relacionados/);
  assert.match(draftEditor, /saved\.eventOptions/);
  assert.match(draftEditor, /eventIds\.includes/);
});

test("15. Case editor renders an Eventos relacionados selector", () => {
  const caseEditor = source("src/components/admin/CaseEditor.tsx");
  assert.match(caseEditor, /Eventos relacionados/);
  assert.match(caseEditor, /saved\.eventOptions/);
  assert.match(caseEditor, /eventIds\.includes/);
});

test("16/18. Selected eventIds round-trip and are sent explicitly on save, for both Article and Case", () => {
  const draftEditor = source("src/components/admin/DraftEditor.tsx");
  const caseEditor = source("src/components/admin/CaseEditor.tsx");
  const draftSave = draftEditor.slice(
    draftEditor.indexOf("await saveAdminDraft({"),
    draftEditor.indexOf("});", draftEditor.indexOf("await saveAdminDraft({")),
  );
  assert.match(draftSave, /eventIds,/);
  const caseSave = caseEditor.slice(
    caseEditor.indexOf("await saveAdminCase({"),
    caseEditor.indexOf("});", caseEditor.indexOf("await saveAdminCase({")),
  );
  assert.match(caseSave, /eventIds,/);
  assert.match(draftEditor, /setEventIds\(result\.data\.draft\.eventIds\)/);
  assert.match(caseEditor, /setEventIds\(next\.eventIds\)/);
});

test("17. Unavailable, previously-selected Events are shown, never silently removed", () => {
  const draftEditor = source("src/components/admin/DraftEditor.tsx");
  const caseEditor = source("src/components/admin/CaseEditor.tsx");
  // The ADD dropdown filters by availability — but the already-selected list
  // itself renders every id in eventIds unconditionally (no .filter on the
  // rendered <ol>/<li> list), so an unavailable selection stays visible with
  // a distinct message rather than disappearing.
  assert.match(draftEditor, /Indisponível ou removido/);
  assert.match(caseEditor, /Indisponível ou removido/);
  const draftEventSection = draftEditor.slice(
    draftEditor.indexOf('id="related-events-editor-title"'),
    draftEditor.indexOf("</section>", draftEditor.indexOf('id="related-events-editor-title"')),
  );
  assert.doesNotMatch(draftEventSection, /selectedEvents\.filter/);
});

// ---------------------------------------------------------------------------
// TRASH — wired in Slice C2 (see tests/editorial-events-trash-ui.test.ts for
// full Trash/Restore/Permanent-Delete coverage); this slice's own editor UI
// only needs to confirm the affordance exists, not re-verify its behavior.
// ---------------------------------------------------------------------------

test("Event participates in the shared Trash UI, same as every other content type", () => {
  const trashUi = source("src/admin/trash-ui.ts");
  assert.match(trashUi, /"event"/);
  const eventEditor = source("src/components/admin/EventEditor.tsx");
  assert.match(eventEditor, /<TrashAction/);
});

// ---------------------------------------------------------------------------
// REGRESSION
// ---------------------------------------------------------------------------

test("Public /eventos remains the ChapterInProgress placeholder", () => {
  const eventos = source("src/routes/eventos.tsx");
  assert.match(eventos, /ChapterInProgress/);
  assert.match(eventos, /PUBLIC_NOINDEX/);
});

test("No public /eventos/$slug route was added", () => {
  assert.throws(() => readFileSync(new URL("../src/routes/eventos.$slug.tsx", import.meta.url)));
});

test("Sitemap behavior is unchanged", () => {
  const sitemap = source("src/seo/sitemap.ts");
  assert.match(sitemap, /\{\s*path:\s*"\/eventos",\s*indexability:\s*"PUBLIC_NOINDEX"\s*\}/);
  assert.doesNotMatch(sitemap, /eventos\/\$/);
});

test("Migration 0009 remains byte-identical to its locked SHA256; no 0010 exists", () => {
  const migration = readFileSync(
    new URL("../src/server/editorial/db/migrations/0009_events.sql", import.meta.url),
  );
  const sha256 = createHash("sha256").update(migration).digest("hex");
  assert.equal(sha256, "01857d986b387b6aea7c2fc053075b1160dd89a370e5f1ac73057aee81655d14");
  assert.throws(() =>
    readFileSync(new URL("../src/server/editorial/db/migrations/0010_events.sql", import.meta.url)),
  );
});
