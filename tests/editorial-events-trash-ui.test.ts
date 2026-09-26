import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import type { AdminResult } from "../src/admin/contracts.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import { createTrashAdminOperations } from "../src/server/editorial/admin/trash-operations.ts";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";
import { createArticleDraft } from "../src/server/editorial/persistence/article-drafts.ts";
import { createCaseDraft } from "../src/server/editorial/persistence/cases.ts";
import { createOrganizationDraft } from "../src/server/editorial/persistence/organizations.ts";
import { createEventDraft, getEventDraft } from "../src/server/editorial/persistence/events.ts";
import { eventDraftMetadataSchema } from "../src/server/editorial/validation/event.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { accessRequest, authEnv, signAccess, testAuth } from "./helpers/access-auth.ts";

// ---------------------------------------------------------------------------
// MM EDITORIAL — EVENT CMS SLICE C2
// Trash / Restore / Permanent Delete UI for Events. This slice only wires the
// already-existing Event trash/runtime boundary (Slice A/B) into the shared,
// generic Trash architecture that Article/Case/Organization already use — no
// new persistence behavior. Behavioral coverage below exercises the real
// admin-operations boundary against an ephemeral local D1; UI/source coverage
// confirms the shared components (TrashAction/PermanentDeleteAction/TrashPage)
// pick up the Event branch without a parallel architecture. Regression
// coverage confirms the Home freeze and public Event surface stayed put.
// ---------------------------------------------------------------------------

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const trashAdmin = createTrashAdminOperations(testAuth.requireEditorialContext);
const narrative: EditorialDocument = { version: 2, blocks: [] };
const createdAt = "2026-09-15T09:00:00Z";
const trashedAt = "2026-09-15T10:00:00Z";

function value<T>(result: AdminResult<T>): T {
  assert.ok(result.ok, JSON.stringify(result));
  return result.data;
}

async function fixture() {
  const local = await withEphemeralLocalD1();
  const request = accessRequest(await signAccess());
  return {
    local,
    services: createEditorialServices(local.db),
    run: <T>(operation: () => T) =>
      runWithEditorialRuntimeEnv({ ...authEnv, EDITORIAL_DB: local.db }, operation, request),
  };
}

function eventMetadata(
  overrides: Partial<Parameters<typeof eventDraftMetadataSchema.parse>[0]> = {},
) {
  return eventDraftMetadataSchema.parse({
    title: "Feira de Mobilidade 2026",
    slug: "feira-de-mobilidade-2026",
    occurrence: { precision: "year" as const, start: "2026" },
    organizationRefs: [],
    ...overrides,
  });
}

async function createEvent(db: D1Database, id: string, overrides: Record<string, unknown> = {}) {
  return createEventDraft(db, {
    contentId: id,
    metadata: eventMetadata({ slug: id, ...overrides }),
    document: narrative,
    now: createdAt,
  });
}

async function createArticle(db: D1Database, id: string, eventIds: string[] = []) {
  return createArticleDraft(db, {
    contentId: id,
    kind: "release",
    metadata: { title: id, organizationRefs: [], caseIds: [], eventIds, taxonomyRefs: [] },
    document: narrative,
    now: createdAt,
  });
}

async function createCase(db: D1Database, id: string, eventIds: string[] = []) {
  return createCaseDraft(db, {
    contentId: id,
    metadata: { title: id, slug: id, organizationRefs: [], eventIds },
    document: narrative,
    now: createdAt,
  });
}

async function createOrganization(db: D1Database, id: string) {
  return createOrganizationDraft(db, {
    contentId: id,
    metadata: { name: id, slug: id, mmRelationship: { status: "unclassified" } },
    now: createdAt,
  });
}

// ============================ BEHAVIORAL: LISTING ============================

test("1,2: a trashed Event appears in the Trash list alongside Article/Case/Organization, correctly labeled", async () => {
  const f = await fixture();
  try {
    await createArticle(f.local.db, "article-alongside-event");
    await createCase(f.local.db, "case-alongside-event");
    await createOrganization(f.local.db, "org-alongside-event");
    await createEvent(f.local.db, "event-alongside-others");

    await f.run(() =>
      trashAdmin.trashArticle({ id: "article-alongside-event", expectedVersion: 1 }),
    );
    await f.run(() => trashAdmin.trashCase({ id: "case-alongside-event", expectedVersion: 1 }));
    await f.run(() =>
      trashAdmin.trashOrganization({ id: "org-alongside-event", expectedVersion: 1 }),
    );
    await f.run(() => trashAdmin.trashEvent({ id: "event-alongside-others", expectedVersion: 1 }));

    const trash = value(await f.run(() => trashAdmin.list()));
    assert.deepEqual(
      trash.articles.items.map((item) => item.id),
      ["article-alongside-event"],
    );
    assert.deepEqual(
      trash.cases.items.map((item) => item.id),
      ["case-alongside-event"],
    );
    assert.deepEqual(
      trash.organizations.items.map((item) => item.id),
      ["org-alongside-event"],
    );
    assert.equal(trash.events.items.length, 1);
    const eventItem = trash.events.items[0]!;
    assert.equal(eventItem.entityType, "event");
    assert.equal(eventItem.id, "event-alongside-others");
    assert.equal(eventItem.title, "Feira de Mobilidade 2026");
    assert.equal(eventItem.situation, "draft");
    assert.equal(eventItem.trashedBy.length > 0, true);
  } finally {
    await f.local.close();
  }
});

// ============================ BEHAVIORAL: RESTORE ============================

test("3,4: restoring a trashed Event invokes the real restore boundary and removes it from Trash", async () => {
  const f = await fixture();
  try {
    await createEvent(f.local.db, "event-to-restore");
    await f.run(() => trashAdmin.trashEvent({ id: "event-to-restore", expectedVersion: 1 }));
    assert.equal(value(await f.run(() => trashAdmin.list())).events.items.length, 1);

    const restored = value(
      await f.run(() => trashAdmin.restoreEvent({ id: "event-to-restore", expectedVersion: 2 })),
    );
    assert.deepEqual(restored, { ok: true, changed: true });
    assert.deepEqual(value(await f.run(() => trashAdmin.list())).events.items, []);
  } finally {
    await f.local.close();
  }
});

test("5: a restore error (stale version or already-active) leaves the Event trashed rather than falsely removing it", async () => {
  const f = await fixture();
  try {
    await createEvent(f.local.db, "event-restore-conflict");
    await f.run(() => trashAdmin.trashEvent({ id: "event-restore-conflict", expectedVersion: 1 }));

    const stale = value(
      await f.run(() =>
        trashAdmin.restoreEvent({ id: "event-restore-conflict", expectedVersion: 99 }),
      ),
    );
    assert.deepEqual(stale, { ok: false, reason: "conflict" });
    assert.equal(value(await f.run(() => trashAdmin.list())).events.items.length, 1);

    await createEvent(f.local.db, "event-never-trashed");
    const notTrashed = value(
      await f.run(() => trashAdmin.restoreEvent({ id: "event-never-trashed", expectedVersion: 1 })),
    );
    assert.deepEqual(notTrashed, { ok: false, reason: "not-trashed" });
    assert.ok(await getEventDraft(f.local.db, "event-never-trashed"));
  } finally {
    await f.local.close();
  }
});

// ============================ BEHAVIORAL: DEPENDENCY PREVIEW + PERMANENT DELETE ============================

test("7,8,9,10: a deletable Event's real preview matches an unblocked permanent delete, which then removes it from Trash", async () => {
  const f = await fixture();
  try {
    await createEvent(f.local.db, "event-deletable");
    await f.run(() => trashAdmin.trashEvent({ id: "event-deletable", expectedVersion: 1 }));

    const preview = value(
      await f.run(() => trashAdmin.eventPermanentDeleteDependencies({ id: "event-deletable" })),
    );
    assert.deepEqual(preview, {
      publicationHead: false,
      relatedCaseDraftCount: 0,
      relatedArticleDraftCount: 0,
      deletable: true,
    });

    const deleted = value(
      await f.run(() =>
        trashAdmin.permanentDeleteEvent({ id: "event-deletable", expectedVersion: 2 }),
      ),
    );
    assert.deepEqual(deleted, { ok: true, deleted: true });
    assert.equal(await getEventDraft(f.local.db, "event-deletable"), null);
    assert.deepEqual(value(await f.run(() => trashAdmin.list())).events.items, []);
  } finally {
    await f.local.close();
  }
});

test("7,8,11: a blocked Event's real preview matches the mutation's authoritative blockers, and permanent delete fails safe", async () => {
  const f = await fixture();
  try {
    await createEvent(f.local.db, "event-blocked");
    await createCase(f.local.db, "case-referencing-event", ["event-blocked"]);
    await createArticle(f.local.db, "article-referencing-event", ["event-blocked"]);
    await f.run(() => trashAdmin.trashEvent({ id: "event-blocked", expectedVersion: 1 }));

    const preview = value(
      await f.run(() => trashAdmin.eventPermanentDeleteDependencies({ id: "event-blocked" })),
    );
    assert.deepEqual(preview, {
      publicationHead: false,
      relatedCaseDraftCount: 1,
      relatedArticleDraftCount: 1,
      deletable: false,
    });

    const outcome = await f.run(() =>
      trashAdmin.permanentDeleteEvent({ id: "event-blocked", expectedVersion: 2 }),
    );
    const result = value(outcome);
    assert.equal(result.ok, false);
    if (!result.ok && result.reason === "blocked") {
      const { deletable, ...blockersOnly } = preview;
      assert.equal(deletable, false);
      assert.deepEqual(result.blockers, blockersOnly);
    } else {
      assert.fail("expected a blocked permanent-delete outcome");
    }
    // The Event must remain fully intact — never partially or silently deleted.
    assert.ok(await getEventDraft(f.local.db, "event-blocked"));
    assert.equal(value(await f.run(() => trashAdmin.list())).events.items.length, 1);
  } finally {
    await f.local.close();
  }
});

// ============================ UI WIRING ============================

test("2,6: the Trash page renders a dedicated Eventos group using the same generic components as every other content type", () => {
  const page = source("src/components/admin/TrashPage.tsx");
  assert.match(page, /<TrashGroup\s+title="Eventos"\s+items=\{data\.events\.items\}/);
  assert.match(page, /<PermanentDeleteAction\s+item=\{item\}/);
});

test("12: dependency preview state is a single per-dialog value, never keyed or branched by entityType, so it cannot leak across items", () => {
  const action = source("src/components/admin/PermanentDeleteAction.tsx");
  assert.match(
    action,
    /const \[dependencies, setDependencies\] = useState<PermanentDeleteDependencies \| null>\(null\)/,
  );
  assert.match(action, /const generation = useRef\(0\)/);
  assert.doesNotMatch(
    action,
    /dependencies\[item\.entityType\]|dependenciesByEntity|eventDependencies\b/,
  );
});

test("13: the Event branches added to TrashAction/PermanentDeleteAction sit inside the same busy/inFlight-guarded functions as every other entity", () => {
  const trashAction = source("src/components/admin/TrashAction.tsx");
  const permanentDeleteAction = source("src/components/admin/PermanentDeleteAction.tsx");
  assert.match(trashAction, /entityType === "event"[\s\S]*?trashAdminEvent/);
  assert.doesNotMatch(trashAction, /entityType === "event"[\s\S]{0,80}inFlight\.current = false/);
  assert.match(
    permanentDeleteAction,
    /item\.entityType === "event"[\s\S]*?permanentDeleteAdminEvent/,
  );
  assert.match(
    permanentDeleteAction,
    /async function confirm\(\) \{\s*if \(inFlight\.current \|\| busy/,
  );
});

test("EventList and EventEditor expose the same accessible Trash affordances as Case, with no parallel Trash UI", () => {
  const list = source("src/components/admin/EventList.tsx");
  assert.match(list, /<TrashAction/);
  assert.ok(list.includes('entityType="event"'));
  assert.match(list, /onChanged=\{\(\) => router\.invalidate\(\)\}/);
  assert.match(list, /onReconcile=\{\(\) => router\.invalidate\(\)\}/);
  assert.match(list, /lg:grid-cols-\[minmax\(0,1fr\)_190px_170px_48px\]/);
  assert.match(list, /lg:col-start-4/);
  assert.doesNotMatch(list, /PermanentDeleteAction|Excluir permanentemente/);

  const editor = source("src/components/admin/EventEditor.tsx");
  assert.match(editor, /placement="editor"/);
  assert.ok(editor.includes('entityType="event"'));
  assert.match(editor, /disabled=\{dirty \|\| busy \|\| conflict\}/);
  assert.match(editor, /onReconcile=\{reload\}/);
  assert.doesNotMatch(editor, /PermanentDeleteAction|Excluir permanentemente/);
});

// ============================ ORGANIZATION GAP FIX ============================

test("permanent-delete UI now surfaces Organization blockage caused solely by Event references, instead of silently dropping it", () => {
  const action = source("src/components/admin/PermanentDeleteAction.tsx");
  assert.match(action, /"referencedByEventCount" in blockers/);
  assert.match(action, /referencedByEventCount: blockers\.referencedByEventCount/);
  const uiTypes = source("src/admin/trash-ui.ts");
  assert.match(uiTypes, /referencedByEventCount: number/);
});

// ============================ SCOPE FREEZE / REGRESSION ============================

test("14: Article and Case Trash source wiring is textually unchanged by this slice", () => {
  const action = source("src/components/admin/TrashAction.tsx");
  assert.match(action, /entityType === "article"\s*\? await openAdminDraft/);
  assert.match(action, /entityType === "case"\s*\? await openAdminCase/);
  assert.match(action, /if \(entityType === "article"\) return trashAdminArticle/);
  assert.match(action, /if \(entityType === "case"\) return trashAdminCase/);
});

// Public /eventos delivery (the ChapterInProgress placeholder and the
// absence of /eventos/$slug this test used to assert) was Slice D's
// explicit, intentional deliverable, made after this C2 round — see
// tests/public-events.test.ts for its full coverage. This C2 slice itself
// only ever touched Trash/Restore/Permanent-Delete UI, so nothing about
// that work regressed; the premise this test asserted simply changed on
// schedule in a later, separate slice.

test("17: Home and /quem-somos remain untouched by this slice", () => {
  const home = source("src/routes/index.tsx");
  assert.match(home, /<HeroCover/);
  assert.match(home, /index="03" label="Quem Somos"/);
  assert.match(home, /id="quem-somos-teaser"/);
  const quemSomos = source("src/routes/quem-somos.tsx");
  assert.match(quemSomos, /createFileRoute\("\/quem-somos"\)/);
});

// This C2 slice itself never touched migrations — 0010_organization_body.sql
// and 0011_article_editorial_date.sql were added afterward, by later,
// separate slices (Organization long-form body, then Editorial Date). The
// guard below is updated to that new legitimate boundary rather than
// weakened, so it still catches any migration this slice's own work might
// accidentally introduce.
test("18: no migration files were added or modified — still exactly 0001-0012", () => {
  const dir = new URL("../src/server/editorial/db/migrations/", import.meta.url);
  const files = readdirSync(dir)
    .filter((file) => file.endsWith(".sql"))
    .sort();
  assert.deepEqual(files, [
    "0001_init.sql",
    "0002_media_foundation.sql",
    "0003_media_review_confirmations.sql",
    "0004_organizations.sql",
    "0005_cases.sql",
    "0006_home_case_curation.sql",
    "0007_trash_lifecycle.sql",
    "0008_permanent_delete.sql",
    "0009_events.sql",
    "0010_organization_body.sql",
    "0011_article_editorial_date.sql",
    "0012_wordpress_public_archive.sql",
  ]);
});
