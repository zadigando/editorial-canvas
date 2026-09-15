import assert from "node:assert/strict";
import { test } from "node:test";
import { createEventAdminOperations } from "../src/server/editorial/admin/event-operations.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { createOrganizationDraft } from "../src/server/editorial/persistence/organizations.ts";
import { trashOrganizationDraft } from "../src/server/editorial/persistence/trash-lifecycle.ts";
import type { AdminResult } from "../src/admin/contracts.ts";
import type { EventDraftView, EventSaveOutcome } from "../src/admin/event-contracts.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { accessRequest, authEnv, signAccess, testAuth } from "./helpers/access-auth.ts";

const eventAdmin = createEventAdminOperations(testAuth.requireEditorialContext);

function value<T>(result: AdminResult<T>): T {
  assert.ok(result.ok, JSON.stringify(result));
  return result.data;
}

const narrative: EditorialDocument = {
  version: 2,
  blocks: [{ type: "paragraph", content: [{ type: "text", text: "Uma narrativa substantiva." }] }],
};

async function fixture() {
  const local = await withEphemeralLocalD1();
  const services = createEditorialServices(local.db);
  const token = await signAccess();
  const run = <T>(operation: () => T) =>
    runWithEditorialRuntimeEnv(
      { ...authEnv, EDITORIAL_DB: local.db },
      operation,
      accessRequest(token),
    );
  return { local, services, run };
}

test("EditorialServices exposes Event draft/publication/review/Organization composition", async () => {
  const f = await fixture();
  try {
    assert.equal(typeof f.services.events.adminList, "function");
    assert.equal(typeof f.services.events.drafts.create, "function");
    assert.equal(typeof f.services.events.drafts.get, "function");
    assert.equal(typeof f.services.events.drafts.save, "function");
    assert.equal(typeof f.services.events.revisions.get, "function");
    assert.equal(typeof f.services.events.publication.get, "function");
    assert.equal(typeof f.services.events.publication.events, "function");
    assert.equal(typeof f.services.events.publication.publish, "function");
    assert.equal(typeof f.services.events.publication.withdraw, "function");
    assert.equal(typeof f.services.events.urls.get, "function");
    assert.equal(typeof f.services.events.reviews.list, "function");
    assert.equal(typeof f.services.events.organizations.list, "function");
    assert.equal(typeof f.services.events.organizations.get, "function");
    assert.equal(typeof f.services.events.organizations.getActive, "function");
    assert.equal(typeof f.services.events.options.list, "function");
    assert.equal(typeof f.services.events.options.get, "function");
    assert.equal(typeof f.services.trash.events.list, "function");
    assert.equal(typeof f.services.trash.events.trash, "function");
    assert.equal(typeof f.services.trash.events.restore, "function");
    assert.equal(typeof f.services.trash.events.permanentDelete, "function");
    assert.equal(typeof f.services.trash.events.permanentDeleteDependencies, "function");
  } finally {
    await f.local.close();
  }
});

test("every Event Admin operation denies missing or unauthorized Access identity before data access", async () => {
  let reads = 0;
  const env = {
    ...authEnv,
    get EDITORIAL_DB() {
      reads++;
      throw new Error("must not read D1");
    },
  };
  const operations: Array<() => Promise<AdminResult<unknown>>> = [
    () => eventAdmin.list(),
    () => eventAdmin.open({ id: "unknown" }),
    () => eventAdmin.create({ title: "X", occurrence: { precision: "year", start: "2026" } }),
    () => eventAdmin.save({}),
    () => eventAdmin.preview({ id: "unknown", version: 1 }),
    () => eventAdmin.publish({ id: "unknown", expectedVersion: 1 }),
    () => eventAdmin.withdraw({ id: "unknown", expectedVersion: 1 }),
  ];
  for (const operation of operations) {
    const missing = await runWithEditorialRuntimeEnv(env, operation, accessRequest());
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.error.code, "authentication");
  }
  assert.equal(reads, 0);
});

test("create/open/save round-trips Event occurrence, location, Organization refs, cover and body", async () => {
  const f = await fixture();
  try {
    await f.run(async () => {
      const org = await createOrganizationDraft(f.local.db, {
        contentId: "org-1",
        metadata: {
          name: "Foton do Brasil",
          slug: "foton-do-brasil",
          mmRelationship: { status: "unclassified" },
        },
        now: "2026-09-09T12:00:00Z",
      });
      assert.ok(org);
    });
    const created = value(
      await f.run(() =>
        eventAdmin.create({
          title: "Feira de Mobilidade 2026",
          occurrence: { precision: "year", start: "2026" },
        }),
      ),
    ) as EventDraftView;
    assert.equal(created.occurrence.precision, "year");
    assert.equal(created.slug, "feira-de-mobilidade-2026");
    assert.equal(created.situation, "draft");

    const saved = value(
      await f.run(() =>
        eventAdmin.save({
          id: created.id,
          expectedVersion: created.version,
          title: created.title,
          summary: "Presença institucional da MM na feira.",
          slug: created.slug,
          occurrence: { precision: "month", start: "2026-05" },
          location: "São Paulo, SP",
          organizationRefs: [{ organizationId: "org-1", role: "partner" }],
          cover: null,
          document: narrative,
          mediaReview: [],
        }),
      ),
    ) as EventSaveOutcome;
    assert.ok(saved.saved);
    if (!saved.saved) return;
    assert.equal(saved.draft.occurrence.precision, "month");
    assert.equal(saved.draft.location, "São Paulo, SP");
    assert.deepEqual(saved.draft.organizationRefs, [{ organizationId: "org-1", role: "partner" }]);
    assert.equal(saved.draft.document.blocks.length, 1);

    const opened = value(await f.run(() => eventAdmin.open({ id: created.id }))) as EventDraftView;
    assert.equal(opened.location, "São Paulo, SP");
    assert.equal(
      opened.organizationOptions.some((option) => option.id === "org-1"),
      true,
    );
  } finally {
    await f.local.close();
  }
});

test("stale Event save returns conflict rather than overwriting", async () => {
  const f = await fixture();
  try {
    const created = value(
      await f.run(() =>
        eventAdmin.create({
          title: "Congresso de Comunicação",
          occurrence: { precision: "year", start: "2026" },
        }),
      ),
    ) as EventDraftView;
    const firstSave = value(
      await f.run(() =>
        eventAdmin.save({
          id: created.id,
          expectedVersion: created.version,
          title: created.title,
          summary: "",
          slug: created.slug,
          occurrence: created.occurrence,
          location: "",
          organizationRefs: [],
          cover: null,
          document: narrative,
          mediaReview: [],
        }),
      ),
    ) as EventSaveOutcome;
    assert.ok(firstSave.saved);

    const staleSave = value(
      await f.run(() =>
        eventAdmin.save({
          id: created.id,
          expectedVersion: created.version, // stale on purpose
          title: "Outro título",
          summary: "",
          slug: created.slug,
          occurrence: created.occurrence,
          location: "",
          organizationRefs: [],
          cover: null,
          document: narrative,
          mediaReview: [],
        }),
      ),
    ) as EventSaveOutcome;
    assert.equal(staleSave.saved, false);
    if (staleSave.saved) return;
    assert.equal(staleSave.conflict, true);
  } finally {
    await f.local.close();
  }
});

test("publish/withdraw go through persistence and preserve history", async () => {
  const f = await fixture();
  try {
    const created = value(
      await f.run(() =>
        eventAdmin.create({
          title: "Fórum de Mobilidade",
          occurrence: { precision: "year", start: "2026" },
        }),
      ),
    ) as EventDraftView;
    const saved = value(
      await f.run(() =>
        eventAdmin.save({
          id: created.id,
          expectedVersion: created.version,
          title: created.title,
          summary: "",
          slug: created.slug,
          occurrence: created.occurrence,
          location: "",
          organizationRefs: [],
          cover: null,
          document: narrative,
          mediaReview: [],
        }),
      ),
    ) as EventSaveOutcome;
    assert.ok(saved.saved);
    if (!saved.saved) return;

    const published = value(
      await f.run(() =>
        eventAdmin.publish({ id: saved.draft.id, expectedVersion: saved.draft.version }),
      ),
    );
    assert.equal(published.ok, true);

    const afterPublish = value(
      await f.run(() => eventAdmin.open({ id: saved.draft.id })),
    ) as EventDraftView;
    assert.equal(afterPublish.situation, "published");
    assert.equal(
      afterPublish.history.some((item) => item.action === "published"),
      true,
    );

    const withdrawn = value(
      await f.run(() =>
        eventAdmin.withdraw({ id: afterPublish.id, expectedVersion: afterPublish.version }),
      ),
    );
    assert.equal(withdrawn.ok, true);

    const afterWithdraw = value(
      await f.run(() => eventAdmin.open({ id: afterPublish.id })),
    ) as EventDraftView;
    assert.equal(afterWithdraw.situation, "withdrawn");
    assert.equal(
      afterWithdraw.history.some((item) => item.action === "withdrawn"),
      true,
    );
  } finally {
    await f.local.close();
  }
});

test("strict selected Organization semantics remain enforced: newly-selected trashed Organization is rejected on save", async () => {
  const f = await fixture();
  try {
    await f.run(async () => {
      await createOrganizationDraft(f.local.db, {
        contentId: "org-trashed",
        metadata: {
          name: "Organização Descontinuada",
          slug: "organizacao-descontinuada",
          mmRelationship: { status: "unclassified" },
        },
        now: "2026-09-09T12:00:00Z",
      });
      await trashOrganizationDraft(f.local.db, {
        contentId: "org-trashed",
        expectedVersion: 1,
        actor: "cloudflare-access:test#editor-a",
        now: "2026-09-09T12:05:00Z",
      });
    });
    const created = value(
      await f.run(() =>
        eventAdmin.create({
          title: "Simpósio Automotivo",
          occurrence: { precision: "year", start: "2026" },
        }),
      ),
    ) as EventDraftView;
    const rejected = await f.run(() =>
      eventAdmin.save({
        id: created.id,
        expectedVersion: created.version,
        title: created.title,
        summary: "",
        slug: created.slug,
        occurrence: created.occurrence,
        location: "",
        organizationRefs: [{ organizationId: "org-trashed", role: "mentioned" }],
        cover: null,
        document: narrative,
        mediaReview: [],
      }),
    );
    assert.equal(rejected.ok, false);
    if (rejected.ok) return;
    assert.equal(rejected.error.code, "invalid");
  } finally {
    await f.local.close();
  }
});

test("Event preview expires after a subsequent save", async () => {
  const f = await fixture();
  try {
    const created = value(
      await f.run(() =>
        eventAdmin.create({
          title: "Encontro Setorial",
          occurrence: { precision: "year", start: "2026" },
        }),
      ),
    ) as EventDraftView;
    const previewOk = await f.run(() =>
      eventAdmin.preview({ id: created.id, version: created.version }),
    );
    assert.equal(previewOk.ok, true);

    const saved = value(
      await f.run(() =>
        eventAdmin.save({
          id: created.id,
          expectedVersion: created.version,
          title: created.title,
          summary: "",
          slug: created.slug,
          occurrence: created.occurrence,
          location: "",
          organizationRefs: [],
          cover: null,
          document: narrative,
          mediaReview: [],
        }),
      ),
    ) as EventSaveOutcome;
    assert.ok(saved.saved);

    const stalePreview = await f.run(() =>
      eventAdmin.preview({ id: created.id, version: created.version }),
    );
    assert.equal(stalePreview.ok, false);
    if (stalePreview.ok) return;
    assert.equal(stalePreview.error.code, "preview-expired");
  } finally {
    await f.local.close();
  }
});
