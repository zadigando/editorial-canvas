import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createAdminOperations } from "../src/server/editorial/admin/operations.ts";
import { createCaseAdminOperations } from "../src/server/editorial/admin/case-operations.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { caseDraftMetadataSchema } from "../src/server/editorial/validation/case.ts";
import {
  buildCaseRevision,
  getCaseDraft,
  publishCase,
} from "../src/server/editorial/persistence/cases.ts";
import { createEventDraft } from "../src/server/editorial/persistence/events.ts";
import { trashEventDraft } from "../src/server/editorial/persistence/trash-lifecycle.ts";
import { eventDraftMetadataSchema } from "../src/server/editorial/validation/event.ts";
import { createOrganizationDraft } from "../src/server/editorial/persistence/organizations.ts";
import { buildRevisionContent } from "../src/server/editorial/persistence/article-revisions.ts";
import type { AdminResult } from "../src/admin/contracts.ts";
import type { CaseDraftView, CaseSaveOutcome } from "../src/admin/case-contracts.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import type { ArticleDraftMetadata } from "../src/server/editorial/validation/draft.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { accessRequest, authEnv, signAccess, testAuth } from "./helpers/access-auth.ts";

const admin = createAdminOperations(testAuth.requireEditorialContext);
const caseAdmin = createCaseAdminOperations(testAuth.requireEditorialContext);
const actor = "cloudflare-access:test#editor-a";

function value<T>(result: AdminResult<T>): T {
  assert.ok(result.ok, JSON.stringify(result));
  return result.data;
}
function articleMetadata(
  title: string,
  extra: Partial<ArticleDraftMetadata> = {},
): ArticleDraftMetadata {
  return {
    title,
    summary: "Resumo suficiente para publicação e SEO.",
    organizationRefs: [],
    caseIds: [],
    eventIds: [],
    taxonomyRefs: [],
    ...extra,
  };
}
const narrative: EditorialDocument = {
  version: 2,
  blocks: [{ type: "paragraph", content: [{ type: "text", text: "Uma narrativa substantiva." }] }],
};
const emptyDocument: EditorialDocument = { version: 2, blocks: [] };

function eventSnapshotFixture(id: string) {
  return {
    type: "event" as const,
    title: "Evento de referência",
    occurrence: { precision: "year" as const, start: "2026" },
    organizationRefs: [],
    revision: {
      identity: { contentId: id, revisionId: `${id}-rev` },
      provenance: { system: "native" as const },
      availability: "active" as const,
    },
  };
}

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

// ---------------------------------------------------------------------------
// MIGRATION LOCK
// ---------------------------------------------------------------------------

test("migration 0009_events.sql remains byte-identical to its locked SHA256", () => {
  const source = readFileSync(
    new URL("../src/server/editorial/db/migrations/0009_events.sql", import.meta.url),
  );
  const sha256 = createHash("sha256").update(source).digest("hex");
  assert.equal(sha256, "01857d986b387b6aea7c2fc053075b1160dd89a370e5f1ac73057aee81655d14");
});

test("no migration 0010 exists yet", () => {
  assert.throws(() =>
    readFileSync(new URL("../src/server/editorial/db/migrations/0010_events.sql", import.meta.url)),
  );
});

// ---------------------------------------------------------------------------
// CASE <-> EVENT
// ---------------------------------------------------------------------------

test("old persisted Case metadata with no eventIds key parses as []", () => {
  const legacy = caseDraftMetadataSchema.parse({
    title: "Case legado",
    slug: "case-legado",
    organizationRefs: [],
  });
  assert.deepEqual(legacy.eventIds, []);
});

test("new Case metadata accepts valid eventIds, and rejects invalid ids", () => {
  const withEvents = caseDraftMetadataSchema.parse({
    title: "Case novo",
    slug: "case-novo",
    organizationRefs: [],
    eventIds: ["event-a", "event-b"],
  });
  assert.deepEqual(withEvents.eventIds, ["event-a", "event-b"]);
  assert.throws(() =>
    caseDraftMetadataSchema.parse({
      title: "Case inválido",
      slug: "case-invalido",
      organizationRefs: [],
      eventIds: [""],
    }),
  );
});

test("Case save preserves existing eventIds when the request omits the field, and explicit eventIds round-trip", async () => {
  const f = await fixture();
  try {
    await f.run(() =>
      createEventDraft(f.local.db, {
        contentId: "event-1",
        metadata: eventDraftMetadataSchema.parse({
          title: "Feira Setorial",
          slug: "feira-setorial",
          occurrence: { precision: "year", start: "2026" },
          organizationRefs: [],
        }),
        document: emptyDocument,
        now: "2026-09-09T12:00:00Z",
      }),
    );
    const created = value(
      await f.run(() => caseAdmin.create({ title: "Case ZF" })),
    ) as CaseDraftView;
    const savedWithEvent = value(
      await f.run(() =>
        caseAdmin.save({
          id: created.id,
          expectedVersion: created.version,
          title: created.title,
          summary: "",
          slug: created.slug,
          year: "",
          primaryOrganizationId: null,
          cover: null,
          document: narrative,
          mediaReview: [],
          eventIds: ["event-1"],
        }),
      ),
    ) as CaseSaveOutcome;
    assert.ok(savedWithEvent.saved);
    if (!savedWithEvent.saved) return;
    assert.deepEqual(savedWithEvent.draft.eventIds, ["event-1"]);
    assert.equal(
      savedWithEvent.draft.eventOptions.some((option) => option.id === "event-1"),
      true,
    );

    // Omitting eventIds entirely on the next save must preserve it, not clear it.
    const savedOmitted = value(
      await f.run(() =>
        caseAdmin.save({
          id: savedWithEvent.draft.id,
          expectedVersion: savedWithEvent.draft.version,
          title: savedWithEvent.draft.title,
          summary: "Atualizado sem tocar eventIds.",
          slug: savedWithEvent.draft.slug,
          year: "",
          primaryOrganizationId: null,
          cover: null,
          document: narrative,
          mediaReview: [],
        }),
      ),
    ) as CaseSaveOutcome;
    assert.ok(savedOmitted.saved);
    if (!savedOmitted.saved) return;
    assert.deepEqual(savedOmitted.draft.eventIds, ["event-1"]);
  } finally {
    await f.local.close();
  }
});

test("Case save rejects a newly-selected unavailable (trashed) Event, without silently dropping it from an already-open selection", async () => {
  const f = await fixture();
  try {
    await f.run(async () => {
      await createEventDraft(f.local.db, {
        contentId: "event-trashed",
        metadata: eventDraftMetadataSchema.parse({
          title: "Evento Descontinuado",
          slug: "evento-descontinuado",
          occurrence: { precision: "year", start: "2026" },
          organizationRefs: [],
        }),
        document: emptyDocument,
        now: "2026-09-09T12:00:00Z",
      });
      await trashEventDraft(f.local.db, {
        contentId: "event-trashed",
        expectedVersion: 1,
        actor,
        now: "2026-09-09T12:05:00Z",
      });
    });
    const created = value(
      await f.run(() => caseAdmin.create({ title: "Case Y" })),
    ) as CaseDraftView;
    const rejected = await f.run(() =>
      caseAdmin.save({
        id: created.id,
        expectedVersion: created.version,
        title: created.title,
        summary: "",
        slug: created.slug,
        year: "",
        primaryOrganizationId: null,
        cover: null,
        document: narrative,
        mediaReview: [],
        eventIds: ["event-trashed"],
      }),
    );
    assert.equal(rejected.ok, false);
    if (rejected.ok) return;
    assert.equal(rejected.error.code, "invalid");
  } finally {
    await f.local.close();
  }
});

test("Case revision contains exact eventIds (not the Slice A hardcoded []), participates in the fingerprint/situation, and survives publish/readback", async () => {
  const f = await fixture();
  try {
    await f.run(() =>
      createEventDraft(f.local.db, {
        contentId: "event-2",
        metadata: eventDraftMetadataSchema.parse({
          title: "Congresso do Setor",
          slug: "congresso-do-setor",
          occurrence: { precision: "year", start: "2026" },
          organizationRefs: [],
        }),
        document: emptyDocument,
        now: "2026-09-09T12:00:00Z",
      }),
    );
    await f.run(() =>
      createOrganizationDraft(f.local.db, {
        contentId: "org-congresso",
        metadata: {
          name: "Cliente do Congresso",
          slug: "cliente-do-congresso",
          mmRelationship: { status: "unclassified" },
        },
        now: "2026-09-09T12:00:00Z",
      }),
    );
    const created = value(
      await f.run(() => caseAdmin.create({ title: "Case Congresso" })),
    ) as CaseDraftView;
    const saved = value(
      await f.run(() =>
        caseAdmin.save({
          id: created.id,
          expectedVersion: created.version,
          title: created.title,
          summary: "Suficiente para publicar.",
          slug: created.slug,
          year: "2026",
          primaryOrganizationId: "org-congresso",
          cover: null,
          document: narrative,
          mediaReview: [],
          eventIds: ["event-2"],
        }),
      ),
    ) as CaseSaveOutcome;
    assert.ok(saved.saved);
    if (!saved.saved) return;

    const draftAfterSave = await f.run(() => getCaseDraft(f.local.db, saved.draft.id));
    assert.ok(draftAfterSave);
    const revision = await buildCaseRevision(
      draftAfterSave!,
      "revision-test",
      "/cases/case-congresso",
      [
        {
          organizationId: "org-congresso",
          role: "operation-client",
          displayName: "Cliente do Congresso",
          publicPath: null,
        },
      ],
      "2026-09-09T12:10:00Z",
    );
    assert.deepEqual(revision.case.eventIds, ["event-2"]);

    const published = await f.run(() =>
      publishCase(f.local.db, saved.draft.id, saved.draft.version, actor, "2026-09-09T12:15:00Z"),
    );
    assert.equal(published.ok, true);
    const afterPublish = value(
      await f.run(() => caseAdmin.open({ id: saved.draft.id })),
    ) as CaseDraftView;
    assert.equal(afterPublish.situation, "published");
    assert.deepEqual(afterPublish.eventIds, ["event-2"]);

    // Changing eventIds must flip the situation away from "published" — it
    // participates in the content fingerprint like any other metadata field.
    const changed = value(
      await f.run(() =>
        caseAdmin.save({
          id: afterPublish.id,
          expectedVersion: afterPublish.version,
          title: afterPublish.title,
          summary: afterPublish.summary,
          slug: afterPublish.slug,
          year: "2026",
          primaryOrganizationId: "org-congresso",
          cover: null,
          document: narrative,
          mediaReview: [],
          eventIds: [],
        }),
      ),
    ) as CaseSaveOutcome;
    assert.ok(changed.saved);
    if (!changed.saved) return;
    assert.equal(changed.draft.situation, "changes");
    assert.deepEqual(changed.draft.eventIds, []);
  } finally {
    await f.local.close();
  }
});

// ---------------------------------------------------------------------------
// ARTICLE <-> EVENT
// ---------------------------------------------------------------------------

test("Article Admin view exposes current eventIds and Event options; save preserves eventIds when omitted, and round-trips when explicit", async () => {
  const f = await fixture();
  try {
    await f.run(() =>
      createEventDraft(f.local.db, {
        contentId: "event-3",
        metadata: eventDraftMetadataSchema.parse({
          title: "Encontro Editorial",
          slug: "encontro-editorial",
          occurrence: { precision: "year", start: "2026" },
          organizationRefs: [],
        }),
        document: emptyDocument,
        now: "2026-09-09T12:00:00Z",
      }),
    );
    const created = value(
      await f.run(() => admin.create({ title: "Artigo sobre o encontro", kind: "editorial" })),
    );
    assert.deepEqual(created.eventIds, []);
    assert.equal(
      created.eventOptions.some((option) => option.id === "event-3"),
      true,
    );

    const saved = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: created.version,
          title: created.title,
          summary: "Resumo suficiente.",
          document: narrative,
          byline: null,
          eventIds: ["event-3"],
        }),
      ),
    );
    assert.ok(saved.saved);
    if (!saved.saved) return;
    assert.deepEqual(saved.draft.eventIds, ["event-3"]);

    // Omitting eventIds preserves the current value — the existing UI does
    // not yet send this field, and must not clear it as a side effect.
    const savedAgain = value(
      await f.run(() =>
        admin.save({
          id: saved.draft.id,
          expectedVersion: saved.draft.version,
          title: saved.draft.title,
          summary: "Outro resumo, sem tocar eventIds.",
          document: narrative,
          byline: null,
        }),
      ),
    );
    assert.ok(savedAgain.saved);
    if (!savedAgain.saved) return;
    assert.deepEqual(savedAgain.draft.eventIds, ["event-3"]);
  } finally {
    await f.local.close();
  }
});

test("Article revision assembly preserves exact eventIds (already correct — characterized directly via buildRevisionContent, not changed)", async () => {
  // Direct persistence-layer characterization, bypassing the full
  // publish-readiness gate (organization/taxonomy/media evidence, unrelated
  // to this slice) — buildRevisionContent is exactly where the Article
  // metadata → immutable Article record assembly happens, and it already
  // forwards eventIds verbatim (src/server/editorial/persistence/
  // article-revisions.ts) — this proves it, without weakening or touching it.
  const revision = await buildRevisionContent(
    {
      contentId: "article-1",
      revisionId: "revision-1",
      kind: "editorial",
      metadata: articleMetadata("Artigo com evento", { eventIds: ["event-4", "event-5"] }),
      document: narrative,
      now: "2026-09-09T12:00:00Z",
    },
    {
      organizations: [],
      cases: [],
      terms: [],
      events: [eventSnapshotFixture("event-4"), eventSnapshotFixture("event-5")],
    },
  );
  assert.deepEqual(revision.article.eventIds, ["event-4", "event-5"]);
});

test("Event options exclude new selection of trashed Events, but keep a previously-selected unavailable Event visible rather than silently erasing it", async () => {
  const f = await fixture();
  try {
    await f.run(async () => {
      await createEventDraft(f.local.db, {
        contentId: "event-5",
        metadata: eventDraftMetadataSchema.parse({
          title: "Evento a ser descontinuado",
          slug: "evento-a-ser-descontinuado",
          occurrence: { precision: "year", start: "2026" },
          organizationRefs: [],
        }),
        document: emptyDocument,
        now: "2026-09-09T12:00:00Z",
      });
    });
    const listedBeforeTrash = await f.run(() => f.services.events.options.list());
    assert.equal(
      listedBeforeTrash.some((option) => option.id === "event-5"),
      true,
    );

    await f.run(() =>
      trashEventDraft(f.local.db, {
        contentId: "event-5",
        expectedVersion: 1,
        actor,
        now: "2026-09-09T12:05:00Z",
      }),
    );

    const listedAfterTrash = await f.run(() => f.services.events.options.list());
    assert.equal(
      listedAfterTrash.some((option) => option.id === "event-5"),
      false,
    );

    const resolved = await f.run(() => f.services.events.options.get(["event-5"]));
    assert.equal(resolved.length, 1);
    assert.equal(resolved[0]!.available, false);
  } finally {
    await f.local.close();
  }
});

// ---------------------------------------------------------------------------
// BOUNDARY / REGRESSION
// ---------------------------------------------------------------------------

// Was: "no Event Admin UI component/route is added by this slice" (Slice B's
// own boundary at the time). Visible Event Admin authoring UI is now Slice
// C's explicit, intentional deliverable — see tests/event-admin-ui.test.ts
// for its full coverage. This file keeps only what remains true post-Slice C:
// no PUBLIC Event delivery route exists.

test("public /eventos route remains a non-indexed placeholder", () => {
  const source = readFileSync(new URL("../src/routes/eventos.tsx", import.meta.url), "utf8");
  assert.match(source, /ChapterInProgress/);
  assert.match(source, /PUBLIC_NOINDEX/);
});

test("sitemap behavior is unchanged: /eventos remains PUBLIC_NOINDEX and no Event detail path is emitted", () => {
  const source = readFileSync(new URL("../src/seo/sitemap.ts", import.meta.url), "utf8");
  assert.match(source, /\{\s*path:\s*"\/eventos",\s*indexability:\s*"PUBLIC_NOINDEX"\s*\}/);
  assert.doesNotMatch(source, /eventos\/\$/);
});
