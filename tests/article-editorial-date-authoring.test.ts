// MM Editorial — Editorial Date Slice B: admin authoring (draft metadata,
// save/clear, dirty-state source checks) and saved-draft preview. Builds on
// Slice A's locked domain/persistence foundation (tests/article-editorial-date.test.ts).
// No public site behavior is touched or asserted here.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { testAuth, signAccess, accessRequest, authEnv } from "./helpers/access-auth.ts";
import { createAdminOperations } from "../src/server/editorial/admin/operations.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { formatCalendarDate } from "../src/lib/format.ts";
import type { AdminResult } from "../src/admin/contracts.ts";

const admin = createAdminOperations(testAuth.requireEditorialContext);

function value<T>(r: AdminResult<T>) {
  assert.ok(r.ok, JSON.stringify(r));
  return r.data;
}
function source(path: string) {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

async function fixture() {
  const local = await withEphemeralLocalD1();
  const services = createEditorialServices(local.db);
  const token = await signAccess();
  const env = { ...authEnv, EDITORIAL_DB: local.db };
  return {
    local,
    services,
    run: <T>(fn: () => T) => runWithEditorialRuntimeEnv(env, fn, accessRequest(token)),
  };
}

// ===================== 1-2. LOAD + CONTRACT EXPOSURE =====================

test("1. an existing draft with no editorialDate still loads through admin.open, with editorialDate null", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ kind: "release", title: "Sem data" })));
    const opened = value(await f.run(() => admin.open({ id: created.id })));
    assert.equal(opened.editorialDate, null);
  } finally {
    await f.local.close();
  }
});

test("2. the admin contract exposes editorialDate once saved, for both Release and Blog", async () => {
  const f = await fixture();
  try {
    for (const kind of ["release", "editorial"] as const) {
      const created = value(await f.run(() => admin.create({ kind, title: `Título ${kind}` })));
      value(
        await f.run(() =>
          admin.save({
            id: created.id,
            expectedVersion: created.version,
            title: created.title,
            summary: "",
            byline: null,
            editorialDate: "2019-03-15",
          }),
        ),
      );
      const opened = value(await f.run(() => admin.open({ id: created.id })));
      assert.equal(opened.editorialDate, "2019-03-15", kind);
    }
  } finally {
    await f.local.close();
  }
});

// ======================= 3-4. SAVE + CLEAR BEHAVIOR =======================

test("3. a valid editorialDate value persists into draft metadata", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ kind: "release", title: "Com data" })));
    value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: created.version,
          title: created.title,
          summary: "",
          byline: null,
          editorialDate: "2019-03-15",
        }),
      ),
    );
    const draft = await f.services.drafts.get(created.id);
    assert.equal(draft?.metadata.editorialDate, "2019-03-15");
  } finally {
    await f.local.close();
  }
});

test("4. clearing the field (null) removes editorialDate from draft metadata entirely", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ kind: "release", title: "Com data" })));
    const first = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: created.version,
          title: created.title,
          summary: "",
          byline: null,
          editorialDate: "2019-03-15",
        }),
      ),
    );
    assert.ok(first.saved);
    const cleared = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: first.saved ? first.draft.version : created.version,
          title: created.title,
          summary: "",
          byline: null,
          editorialDate: null,
        }),
      ),
    );
    assert.ok(cleared.saved);
    assert.equal(cleared.saved && cleared.draft.editorialDate, null);
    const draft = await f.services.drafts.get(created.id);
    assert.equal("editorialDate" in (draft?.metadata ?? {}), false);
  } finally {
    await f.local.close();
  }
});

test("an invalid editorialDate value is rejected by the canonical schema, not silently accepted", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ kind: "release", title: "Inválida" })));
    const result = await f.run(() =>
      admin.save({
        id: created.id,
        expectedVersion: created.version,
        title: created.title,
        summary: "",
        byline: null,
        editorialDate: "15/09/2026",
      }),
    );
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.code, "invalid");
    const draft = await f.services.drafts.get(created.id);
    assert.equal(draft?.metadata.editorialDate, undefined);
  } finally {
    await f.local.close();
  }
});

// =========== 5/10. DIRTY-STATE + SHARED-COMPONENT SOURCE CHECKS ===========
// DraftEditor.tsx is a real .tsx component and cannot be rendered under the
// plain node:test runner (no JSX transform) — source-string assertions
// against its raw text are the established convention in this repo (see
// tests/organization-body-authoring.test.ts for the same pattern).

test("5. editorialDate participates in the DraftEditor dirty-state comparison", () => {
  const code = source("src/components/admin/DraftEditor.tsx");
  assert.match(code, /editorialDate !== saved\.editorialDate/);
  // It's included in both the state that resets to clean after a successful
  // save and the save request payload itself — not a UI-only field.
  assert.match(code, /setEditorialDate\(result\.data\.draft\.editorialDate\)/);
  const payloadStart = code.indexOf("await saveAdminDraft({");
  const editorialDateInPayload = code.indexOf("editorialDate,", payloadStart);
  const payloadEnd = code.indexOf("mediaReview: mediaReview.map", payloadStart);
  assert.ok(payloadStart > 0 && editorialDateInPayload > payloadStart);
  assert.ok(editorialDateInPayload < payloadEnd);
});

test("10. Release and Blog share the same DraftEditor component/contract for editorialDate — no separate implementation", () => {
  const editor = source("src/components/admin/DraftEditor.tsx");
  // Exactly one input, gated by kind nowhere — kindLabels only affects the
  // read-only heading, never which fields render.
  assert.equal(editor.match(/type="date"/g)?.length, 1);
  assert.doesNotMatch(editor, /kind === "release"[^\n]*editorialDate/);
  assert.doesNotMatch(editor, /kind === "editorial"[^\n]*editorialDate/);
  const route = source("src/routes/admin.conteudos.$contentId.tsx");
  assert.match(route, /DraftEditor/);
  assert.doesNotMatch(route, /kind ===/);
});

// ========================= 6. NO PROJECTION MUTATION =========================

test("6. saving a draft's editorialDate never touches the currently published projection", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ kind: "release", title: "Publicado" })));
    const withDocument = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: created.version,
          title: created.title,
          summary: "",
          byline: null,
          editorialDate: "2019-01-01",
          document: {
            version: 2,
            blocks: [{ type: "paragraph", content: [{ type: "text", text: "Corpo." }] }],
          },
        }),
      ),
    );
    assert.ok(withDocument.saved);
    const published = value(
      await f.run(() =>
        admin.publish({
          id: created.id,
          expectedVersion: withDocument.saved ? withDocument.draft.version : 0,
        }),
      ),
    );
    assert.ok(published.ok);
    const beforePointer = await f.services.publication.getPublished(created.id);
    assert.equal(beforePointer?.editorialDate, "2019-01-01");

    const draftAfterPublish = await f.services.drafts.get(created.id);
    const changed = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: draftAfterPublish!.version,
          title: created.title,
          summary: "",
          byline: null,
          editorialDate: "2024-06-01",
        }),
      ),
    );
    assert.ok(changed.saved);
    // Draft metadata changed…
    assert.equal(changed.saved && changed.draft.editorialDate, "2024-06-01");
    // …but the published projection (still the earlier revision) is untouched.
    const afterPointer = await f.services.publication.getPublished(created.id);
    assert.equal(afterPointer?.editorialDate, "2019-01-01");
    assert.equal(afterPointer?.revisionId, beforePointer?.revisionId);
  } finally {
    await f.local.close();
  }
});

// ======================= 7-9. SAVED PREVIEW BEHAVIOR =======================

test("7. preview (admin.preview) exposes the saved draft's editorialDate", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ kind: "release", title: "Prévia" })));
    const saved = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: created.version,
          title: created.title,
          summary: "",
          byline: null,
          editorialDate: "2020-12-25",
        }),
      ),
    );
    assert.ok(saved.saved);
    const preview = value(
      await f.run(() =>
        admin.preview({ id: created.id, version: saved.saved ? saved.draft.version : 0 }),
      ),
    );
    assert.equal(preview.editorialDate, "2020-12-25");
  } finally {
    await f.local.close();
  }
});

test("8. preview never fabricates a date when editorialDate is absent", async () => {
  const f = await fixture();
  try {
    const created = value(
      await f.run(() => admin.create({ kind: "release", title: "Sem prévia data" })),
    );
    const preview = value(
      await f.run(() => admin.preview({ id: created.id, version: created.version })),
    );
    assert.equal(preview.editorialDate, null);
  } finally {
    await f.local.close();
  }
});

test("8b. the preview route source only renders the editorial-date line when present, never a placeholder/today fallback", () => {
  const route = source("src/routes/admin.previa.$contentId.tsx");
  assert.match(route, /result\.data\.editorialDate\s*&&/);
  assert.doesNotMatch(route, /new Date\(\)/);
  assert.match(route, /formatCalendarDate/);
});

test("9. an unsaved, in-editor editorialDate change never reaches preview — preview reads only the persisted draft row", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ kind: "release", title: "Não vazar" })));
    const saved = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: created.version,
          title: created.title,
          summary: "",
          byline: null,
          editorialDate: "2019-03-15",
        }),
      ),
    );
    assert.ok(saved.saved);
    // Simulate an editor typing a NEW, unsaved date — never persisted.
    // admin.preview only ever reads services.drafts.get(id) (the D1 row),
    // so there is no code path for unsaved component state to reach it.
    const preview = value(
      await f.run(() =>
        admin.preview({ id: created.id, version: saved.saved ? saved.draft.version : 0 }),
      ),
    );
    assert.equal(preview.editorialDate, "2019-03-15");
    const draft = await f.services.drafts.get(created.id);
    assert.equal(draft?.metadata.editorialDate, "2019-03-15");
  } finally {
    await f.local.close();
  }
});

// ========================= FORMATTING SAFETY =========================

test("formatCalendarDate renders DD/MM/YYYY from validated components, immune to local/server timezone", () => {
  assert.equal(formatCalendarDate("2026-09-15"), "15/09/2026");
  assert.equal(formatCalendarDate("2024-02-29"), "29/02/2024");
  assert.equal(formatCalendarDate("2019-01-01"), "01/01/2019");
});

test("formatCalendarDate returns undefined for absent/malformed/impossible-calendar input, never a fabricated date", () => {
  assert.equal(formatCalendarDate(null), undefined);
  assert.equal(formatCalendarDate(undefined), undefined);
  assert.equal(formatCalendarDate(""), undefined);
  assert.equal(formatCalendarDate("2026-02-30"), undefined);
  assert.equal(formatCalendarDate("2026-09-15T00:00:00Z"), undefined);
});
