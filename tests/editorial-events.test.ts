import assert from "node:assert/strict";
import { test } from "node:test";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import { eventOccurrenceSchema, eventSchema } from "../src/content/validation/archive.ts";
import {
  eventDraftMetadataSchema,
  eventOrganizationSnapshotsMatch,
  eventRevisionContentSchema,
} from "../src/server/editorial/validation/event.ts";
import { createMediaAsset } from "../src/server/editorial/persistence/media-assets.ts";
import {
  createOrganizationDraft,
  publishOrganization,
} from "../src/server/editorial/persistence/organizations.ts";
import {
  createArticleDraft,
  saveArticleDraft,
} from "../src/server/editorial/persistence/article-drafts.ts";
import {
  buildCaseRevision,
  createCaseDraft,
  publishCase,
} from "../src/server/editorial/persistence/cases.ts";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";
import {
  buildEventRevision,
  createEventDraft,
  eventReviewWrites,
  getEventCanonicalPath,
  getEventDraft,
  getEventPublicationHead,
  getEventRevision,
  listEventEvents,
  listEventReviewConfirmations,
  proposedEventSlug,
  publishEvent,
  resolveEventOrganizationSnapshots,
  saveEventDraft,
  withdrawEvent,
  type EventReviewWrite,
} from "../src/server/editorial/persistence/events.ts";
import {
  restoreEventDraft,
  trashEventDraft,
  trashOrganizationDraft,
} from "../src/server/editorial/persistence/trash-lifecycle.ts";
import {
  getEventPermanentDeleteDependencySummary,
  getOrganizationPermanentDeleteDependencySummary,
  permanentlyDeleteEvent,
  permanentlyDeleteOrganization,
} from "../src/server/editorial/persistence/permanent-delete.ts";
import { reserveDraftCanonicalPath } from "../src/server/editorial/persistence/canonical-urls.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";

const actor = "cloudflare-access:test#editor-a";
let counter = 0;
const freshId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${++counter}`;

function narrative(
  text = "Uma narrativa substantiva sobre a presença da MM no evento.",
): EditorialDocument {
  return { version: 2, blocks: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}
function emptyDocument(): EditorialDocument {
  return { version: 2, blocks: [] };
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

async function createdOrganization(db: D1Database, name = "Organização Anfitriã") {
  const contentId = freshId("org");
  return createOrganizationDraft(db, {
    contentId,
    metadata: { name, slug: proposedEventSlug(name), mmRelationship: { status: "unclassified" } },
    now: "2026-09-14T09:00:00Z",
  });
}

// ============================ DOMAIN / VALIDATION ============================

test("EventOccurrence accepts year, month and day precision and round-trips exactly", () => {
  for (const value of [
    { precision: "year" as const, start: "2026" },
    { precision: "year" as const, start: "2025", end: "2026" },
    { precision: "month" as const, start: "2026-03" },
    { precision: "month" as const, start: "2026-01", end: "2026-03" },
    { precision: "day" as const, start: "2026-03-14" },
    { precision: "day" as const, start: "2026-03-14", end: "2026-03-16" },
  ]) {
    const parsed = eventOccurrenceSchema.parse(value);
    assert.deepEqual(parsed, value);
  }
});

test("EventOccurrence rejects end preceding start at every precision, without Date.parse coercion", () => {
  for (const value of [
    { precision: "year" as const, start: "2026", end: "2025" },
    { precision: "month" as const, start: "2026-05", end: "2026-04" },
    { precision: "day" as const, start: "2026-03-16", end: "2026-03-14" },
  ]) {
    assert.throws(() => eventOccurrenceSchema.parse(value));
  }
});

test("EventOccurrence rejects mismatched precision/width and non-calendar dates", () => {
  assert.throws(() => eventOccurrenceSchema.parse({ precision: "year", start: "2026-01" }));
  assert.throws(() => eventOccurrenceSchema.parse({ precision: "month", start: "2026" }));
  assert.throws(() => eventOccurrenceSchema.parse({ precision: "day", start: "2026-02-30" }));
  assert.throws(() => eventOccurrenceSchema.parse({ precision: "year", start: "abcd" }));
  assert.throws(() => eventOccurrenceSchema.parse({ precision: "day", start: "2026-13-01" }));
});

test("EventOccurrence never manufactures a missing precision (no instant/timezone variant exists)", () => {
  assert.throws(() =>
    eventOccurrenceSchema.parse({
      precision: "instant",
      start: "2026-03-14T10:00:00Z",
      timezone: "UTC",
    }),
  );
});

test("eventDraftMetadataSchema round-trips a full Event with cover and multiple organization roles", () => {
  const cover = {
    mediaId: `native-image:${"a".repeat(64)}`,
    alt: "Estande da MM na feira",
    sourceDimensions: { width: 1600, height: 900 },
  };
  const metadata = eventMetadata({
    summary: "Resumo editorial do evento",
    location: "São Paulo, SP",
    cover,
    organizationRefs: [
      { organizationId: "org-a", role: "operation-client" },
      { organizationId: "org-b", role: "partner" },
      { organizationId: "org-c", role: "mentioned" },
    ],
  });
  assert.deepEqual(metadata.cover, cover);
  assert.equal(metadata.organizationRefs.length, 3);
});

test("eventDraftMetadataSchema rejects duplicate Organization relationships and unknown fields (no externalUrl)", () => {
  assert.throws(() =>
    eventDraftMetadataSchema.parse({
      title: "Evento",
      slug: "evento",
      occurrence: { precision: "year", start: "2026" },
      organizationRefs: [
        { organizationId: "org-a", role: "partner" },
        { organizationId: "org-a", role: "partner" },
      ],
    }),
  );
  assert.throws(() =>
    eventDraftMetadataSchema.parse({
      title: "Evento",
      slug: "evento",
      occurrence: { precision: "year", start: "2026" },
      organizationRefs: [],
      externalUrl: "https://example.com",
    }),
  );
});

test("eventDraftMetadataSchema allows an Event with zero Organization relationships (never required)", () => {
  const metadata = eventMetadata();
  assert.deepEqual(metadata.organizationRefs, []);
});

test("eventRevisionContentSchema rejects Organization snapshots that do not exactly match the Event's references", () => {
  const event = eventSchema.parse({
    type: "event",
    title: "Evento",
    occurrence: { precision: "year", start: "2026" },
    organizationRefs: [{ organizationId: "org-a", role: "partner" }],
    revision: {
      identity: { contentId: "event-1", revisionId: "rev-1" },
      provenance: { system: "native" },
      availability: "active",
      authorization: {
        contentId: "event-1",
        revisionId: "rev-1",
        approvedAt: "2026-09-14T10:00:00Z",
        publishAt: "2026-09-14T10:00:00Z",
      },
    },
  });
  assert.throws(() =>
    eventRevisionContentSchema.parse({ event, document: emptyDocument(), organizations: [] }),
  );
  assert.ok(
    !eventOrganizationSnapshotsMatch(event.organizationRefs, [
      { organizationId: "org-b", role: "partner", displayName: "Outra", publicPath: null },
    ]),
  );
  assert.ok(
    eventOrganizationSnapshotsMatch(event.organizationRefs, [
      { organizationId: "org-a", role: "partner", displayName: "Certa", publicPath: null },
    ]),
  );
});

// ============================ DRAFT / CONCURRENCY ============================

test("createEventDraft and getEventDraft round-trip identically", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const contentId = freshId("event");
    const metadata = eventMetadata();
    const created = await createEventDraft(local.db, {
      contentId,
      metadata,
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    assert.equal(created.version, 1);
    assert.deepEqual(created.metadata, metadata);
    assert.deepEqual(await getEventDraft(local.db, contentId), created);
  } finally {
    await local.close();
  }
});

test("saveEventDraft enforces optimistic concurrency: correct version succeeds, stale version is reported without mutation", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const contentId = freshId("event");
    await createEventDraft(local.db, {
      contentId,
      metadata: eventMetadata(),
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    const saved = await saveEventDraft(local.db, {
      contentId,
      expectedVersion: 1,
      metadata: eventMetadata({ title: "Feira de Mobilidade (atualizado)" }),
      document: narrative(),
      confirmations: [],
      now: "2026-09-14T11:00:00Z",
    });
    assert.ok(saved.ok);
    if (saved.ok) assert.equal(saved.draft.version, 2);

    const stale = await saveEventDraft(local.db, {
      contentId,
      expectedVersion: 1,
      metadata: eventMetadata({ title: "Não deve vencer" }),
      document: narrative(),
      confirmations: [],
      now: "2026-09-14T12:00:00Z",
    });
    assert.deepEqual(stale, { ok: false, reason: "stale-version", currentVersion: 2 });
    assert.equal(
      (await getEventDraft(local.db, contentId))?.metadata.title,
      "Feira de Mobilidade (atualizado)",
    );
  } finally {
    await local.close();
  }
});

test("saveEventDraft on a trashed Event is rejected, not silently applied", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const contentId = freshId("event");
    await createEventDraft(local.db, {
      contentId,
      metadata: eventMetadata(),
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    const trashed = await trashEventDraft(local.db, {
      contentId,
      expectedVersion: 1,
      actor,
      now: "2026-09-14T10:30:00Z",
    });
    assert.deepEqual(trashed, { ok: true, changed: true });
    const result = await saveEventDraft(local.db, {
      contentId,
      expectedVersion: 2,
      metadata: eventMetadata({ title: "Não deve salvar" }),
      document: narrative(),
      confirmations: [],
      now: "2026-09-14T11:00:00Z",
    });
    assert.equal(result.ok, false);
  } finally {
    await local.close();
  }
});

// ============================ PUBLICATION ============================

test("publishEvent succeeds with zero Organization relationships when narrative is non-empty", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const contentId = freshId("event");
    await createEventDraft(local.db, {
      contentId,
      metadata: eventMetadata(),
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    const outcome = await publishEvent(local.db, contentId, 1, actor, "2026-09-14T10:05:00Z");
    assert.deepEqual(outcome, { ok: true, changed: true });
    const head = await getEventPublicationHead(local.db, contentId);
    assert.ok(head);
    const revision = await getEventRevision(local.db, head!.revisionId);
    assert.deepEqual(revision?.organizations, []);
    assert.equal(
      await getEventCanonicalPath(local.db, contentId),
      "/eventos/feira-de-mobilidade-2026",
    );
  } finally {
    await local.close();
  }
});

test("publishEvent blocks when the narrative document is empty", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const contentId = freshId("event");
    await createEventDraft(local.db, {
      contentId,
      metadata: eventMetadata(),
      document: emptyDocument(),
      now: "2026-09-14T10:00:00Z",
    });
    const outcome = await publishEvent(local.db, contentId, 1, actor, "2026-09-14T10:05:00Z");
    assert.equal(outcome.ok, false);
    if (!outcome.ok) assert.equal(outcome.reason, "blocked");
    assert.equal(await getEventPublicationHead(local.db, contentId), null);
  } finally {
    await local.close();
  }
});

test("publishEvent resolves Organization snapshots exactly like Case: active draft gives displayName only, published gives a real publicPath", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const activeOnly = await createdOrganization(local.db, "Organização Só Rascunho");
    const published = await createdOrganization(local.db, "Organização Publicada");
    const publishedOutcome = await publishOrganization(
      local.db,
      published.contentId,
      published.version,
      actor,
      "2026-09-14T09:30:00Z",
    );
    assert.deepEqual(publishedOutcome, { ok: true, changed: true });

    const contentId = freshId("event");
    await createEventDraft(local.db, {
      contentId,
      metadata: eventMetadata({
        organizationRefs: [
          { organizationId: activeOnly.contentId, role: "partner" },
          { organizationId: published.contentId, role: "operation-client" },
        ],
      }),
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    const outcome = await publishEvent(local.db, contentId, 1, actor, "2026-09-14T10:05:00Z");
    assert.deepEqual(outcome, { ok: true, changed: true });
    const head = await getEventPublicationHead(local.db, contentId);
    const revision = await getEventRevision(local.db, head!.revisionId);
    const byId = new Map(revision!.organizations.map((item) => [item.organizationId, item]));
    assert.equal(byId.get(activeOnly.contentId)?.publicPath, null);
    assert.equal(byId.get(activeOnly.contentId)?.displayName, "Organização Só Rascunho");
    assert.equal(byId.get(published.contentId)?.publicPath, `/clientes/${published.metadata.slug}`);
    assert.equal(byId.get(published.contentId)?.displayName, "Organização Publicada");
  } finally {
    await local.close();
  }
});

test("publishEvent BLOCKS (never silently drops) when a selected Organization reference becomes unavailable", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const org = await createdOrganization(local.db, "Organização Depois Retirada");
    const contentId = freshId("event");
    await createEventDraft(local.db, {
      contentId,
      metadata: eventMetadata({
        organizationRefs: [{ organizationId: org.contentId, role: "partner" }],
      }),
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    // Trash the Organization after the Event draft already references it —
    // the root existed at draft-save time, but resolution at publish time
    // must fail closed, never silently drop the reference.
    await trashOrganizationDraft(local.db, {
      contentId: org.contentId,
      expectedVersion: org.version,
      actor,
      now: "2026-09-14T10:02:00Z",
    });
    const resolved = await resolveEventOrganizationSnapshots(local.db, [
      { organizationId: org.contentId, role: "partner" },
    ]);
    assert.equal(resolved, null);
    const outcome = await publishEvent(local.db, contentId, 1, actor, "2026-09-14T10:05:00Z");
    assert.deepEqual(outcome, {
      ok: false,
      reason: "blocked",
      message: "Uma organização relacionada não está mais disponível. Revise o evento.",
    });
    assert.equal(await getEventPublicationHead(local.db, contentId), null);
  } finally {
    await local.close();
  }
});

test("publishEvent native media gate: missing review confirmation blocks, a matching confirmation admits, a stale fingerprint re-blocks", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const mediaId = `native-image:${"b".repeat(64)}`;
    await createMediaAsset(local.db, {
      mediaId,
      objectKey: `native/${"b".repeat(64)}`,
      contentHash: "b".repeat(64),
      mimeType: "image/jpeg",
      byteSize: 1024,
      width: 1600,
      height: 900,
      uploadedBy: actor,
      now: "2026-09-14T09:00:00Z",
    });
    const cover = {
      mediaId,
      alt: "Capa do evento",
      sourceDimensions: { width: 1600, height: 900 },
    };
    const contentId = freshId("event");
    await createEventDraft(local.db, {
      contentId,
      metadata: eventMetadata({ cover }),
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });

    const unready = await publishEvent(local.db, contentId, 1, actor, "2026-09-14T10:05:00Z");
    assert.deepEqual(unready, {
      ok: false,
      reason: "blocked",
      message: "Revise os arquivos, descrições acessíveis e direitos de uso das imagens.",
    });

    const confirmations: EventReviewWrite[] = await eventReviewWrites(
      eventMetadata({ cover }),
      narrative(),
      [{ target: "event.cover", mediaId, rightsConfirmed: true, accessibilityConfirmed: true }],
      [],
      actor,
      "2026-09-14T10:06:00Z",
    );
    const saved = await saveEventDraft(local.db, {
      contentId,
      expectedVersion: 1,
      metadata: eventMetadata({ cover }),
      document: narrative(),
      confirmations,
      now: "2026-09-14T10:06:00Z",
    });
    assert.ok(saved.ok);
    const ready = await publishEvent(local.db, contentId, 2, actor, "2026-09-14T10:07:00Z");
    assert.deepEqual(ready, { ok: true, changed: true });

    // Changing the alt text invalidates the prior accessibility fingerprint.
    const changedCover = { ...cover, alt: "Outra descrição" };
    const previous = await listEventReviewConfirmations(local.db, contentId);
    const restaleConfirmations = await eventReviewWrites(
      eventMetadata({ cover: changedCover }),
      narrative(),
      [],
      previous,
      actor,
      "2026-09-14T10:08:00Z",
    );
    const savedAgain = await saveEventDraft(local.db, {
      contentId,
      expectedVersion: 2,
      metadata: eventMetadata({ cover: changedCover }),
      document: narrative(),
      confirmations: restaleConfirmations,
      now: "2026-09-14T10:08:00Z",
    });
    assert.ok(savedAgain.ok);
    const reblocked = await publishEvent(local.db, contentId, 3, actor, "2026-09-14T10:09:00Z");
    assert.deepEqual(reblocked, {
      ok: false,
      reason: "blocked",
      message: "Revise os arquivos, descrições acessíveis e direitos de uso das imagens.",
    });
  } finally {
    await local.close();
  }
});

test("publishEvent is a no-op when nothing changed and creates a new revision when content changes", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const contentId = freshId("event");
    await createEventDraft(local.db, {
      contentId,
      metadata: eventMetadata(),
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    const first = await publishEvent(local.db, contentId, 1, actor, "2026-09-14T10:05:00Z");
    assert.deepEqual(first, { ok: true, changed: true });
    const headBefore = await getEventPublicationHead(local.db, contentId);

    const unchanged = await publishEvent(local.db, contentId, 1, actor, "2026-09-14T10:06:00Z");
    assert.deepEqual(unchanged, { ok: true, changed: false });
    assert.deepEqual(await getEventPublicationHead(local.db, contentId), headBefore);

    await saveEventDraft(local.db, {
      contentId,
      expectedVersion: 1,
      metadata: eventMetadata({ summary: "Resumo novo" }),
      document: narrative(),
      confirmations: [],
      now: "2026-09-14T10:10:00Z",
    });
    const second = await publishEvent(local.db, contentId, 2, actor, "2026-09-14T10:11:00Z");
    assert.deepEqual(second, { ok: true, changed: true });
    const headAfter = await getEventPublicationHead(local.db, contentId);
    assert.notEqual(headAfter?.revisionId, headBefore?.revisionId);
  } finally {
    await local.close();
  }
});

test("publishEvent reports a conflict on a stale expectedVersion", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const contentId = freshId("event");
    await createEventDraft(local.db, {
      contentId,
      metadata: eventMetadata(),
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    const outcome = await publishEvent(local.db, contentId, 99, actor, "2026-09-14T10:05:00Z");
    assert.equal(outcome.ok, false);
    if (!outcome.ok) assert.equal(outcome.reason, "conflict");
  } finally {
    await local.close();
  }
});

test("withdrawEvent removes the publication head, writes a withdraw audit event, and is a no-op when nothing is published", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const contentId = freshId("event");
    await createEventDraft(local.db, {
      contentId,
      metadata: eventMetadata(),
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    const noop = await withdrawEvent(local.db, contentId, 1, actor, "2026-09-14T10:01:00Z");
    assert.deepEqual(noop, { ok: true, changed: false });

    await publishEvent(local.db, contentId, 1, actor, "2026-09-14T10:05:00Z");
    const withdrawn = await withdrawEvent(local.db, contentId, 1, actor, "2026-09-14T10:06:00Z");
    assert.deepEqual(withdrawn, { ok: true, changed: true });
    assert.equal(await getEventPublicationHead(local.db, contentId), null);
    const events = await listEventEvents(local.db, contentId);
    assert.deepEqual(
      events.map((item) => item.operation),
      ["publish", "withdraw"],
    );
  } finally {
    await local.close();
  }
});

// ============================ CANONICALS (4-way collision) ============================

test("Event publish is blocked by a path an Article already reserved, and the reverse is blocked symmetrically", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const now = "2026-09-14T10:00:00Z";
    const articleId = freshId("article");
    await createArticleDraft(local.db, {
      contentId: articleId,
      kind: "release",
      metadata: {
        title: "Artigo",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
      document: narrative(),
      now,
    });
    const reserved = await reserveDraftCanonicalPath(
      local.db,
      articleId,
      "/eventos/colisao-artigo",
      1,
      now,
    );
    assert.equal(reserved.ok, true);

    const forwardEventId = freshId("event");
    await createEventDraft(local.db, {
      contentId: forwardEventId,
      metadata: eventMetadata({ slug: "colisao-artigo" }),
      document: narrative(),
      now,
    });
    const forward = await publishEvent(local.db, forwardEventId, 1, actor, now);
    assert.deepEqual(forward, {
      ok: false,
      reason: "url-conflict",
      message: "O endereço deste evento é inválido ou já pertence a outro conteúdo.",
    });

    // Symmetric direction: an Event publishes first, then an Article tries
    // to claim the exact same path.
    const simetriaEventId = freshId("event");
    await createEventDraft(local.db, {
      contentId: simetriaEventId,
      metadata: eventMetadata({ slug: "simetria" }),
      document: narrative(),
      now,
    });
    const published = await publishEvent(local.db, simetriaEventId, 1, actor, now);
    assert.deepEqual(published, { ok: true, changed: true });

    const secondArticleId = freshId("article");
    await createArticleDraft(local.db, {
      contentId: secondArticleId,
      kind: "release",
      metadata: {
        title: "Artigo",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
      document: narrative(),
      now,
    });
    const reverse = await reserveDraftCanonicalPath(
      local.db,
      secondArticleId,
      "/eventos/simetria",
      1,
      now,
    );
    assert.deepEqual(reverse, { ok: false, reason: "conflict" });
  } finally {
    await local.close();
  }
});

test("Event publish is blocked by a path already owned in organization_canonical_urls or case_canonical_urls", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const now = "2026-09-14T10:00:00Z";
    const organizationOwner = await createOrganizationDraft(local.db, {
      contentId: freshId("org"),
      metadata: {
        name: "Dona do Caminho",
        slug: "dona-do-caminho",
        mmRelationship: { status: "unclassified" },
      },
      now,
    });
    await local.db
      .prepare(
        "INSERT INTO organization_canonical_urls (canonical_path, content_id, is_primary, reserved_at) VALUES ('/eventos/via-organizacao', ?, 1, ?)",
      )
      .bind(organizationOwner.contentId, now)
      .run();
    const viaOrganization = freshId("event");
    await createEventDraft(local.db, {
      contentId: viaOrganization,
      metadata: eventMetadata({ slug: "via-organizacao" }),
      document: narrative(),
      now,
    });
    assert.deepEqual(await publishEvent(local.db, viaOrganization, 1, actor, now), {
      ok: false,
      reason: "url-conflict",
      message: "O endereço deste evento é inválido ou já pertence a outro conteúdo.",
    });

    const caseOwner = await createCaseDraft(local.db, {
      contentId: freshId("case"),
      metadata: {
        title: "Dono do Caminho",
        slug: "dono-do-caminho",
        organizationRefs: [],
        eventIds: [],
      },
      document: narrative(),
      now,
    });
    await local.db
      .prepare(
        "INSERT INTO case_canonical_urls (canonical_path, content_id, is_primary, reserved_at) VALUES ('/eventos/via-case', ?, 1, ?)",
      )
      .bind(caseOwner.contentId, now)
      .run();
    const viaCase = freshId("event");
    await createEventDraft(local.db, {
      contentId: viaCase,
      metadata: eventMetadata({ slug: "via-case" }),
      document: narrative(),
      now,
    });
    assert.deepEqual(await publishEvent(local.db, viaCase, 1, actor, now), {
      ok: false,
      reason: "url-conflict",
      message: "O endereço deste evento é inválido ou já pertence a outro conteúdo.",
    });
  } finally {
    await local.close();
  }
});

test("Organization and Case publish are each blocked by a path already owned in event_canonical_urls", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const now = "2026-09-14T10:00:00Z";
    const eventOwner = await createEventDraft(local.db, {
      contentId: freshId("event"),
      metadata: eventMetadata({ slug: `dono-do-caminho-${freshId("event")}` }),
      document: narrative(),
      now,
    });
    await local.db
      .prepare(
        "INSERT INTO event_canonical_urls (canonical_path, content_id, is_primary, reserved_at) VALUES ('/clientes/via-evento', ?, 1, ?)",
      )
      .bind(eventOwner.contentId, now)
      .run();
    const org = await createOrganizationDraft(local.db, {
      contentId: freshId("org"),
      metadata: {
        name: "Via Evento",
        slug: "via-evento",
        mmRelationship: { status: "unclassified" },
      },
      now,
    });
    assert.deepEqual(await publishOrganization(local.db, org.contentId, org.version, actor, now), {
      ok: false,
      reason: "url-conflict",
      message: "O endereço desta organização é inválido ou já pertence a outro conteúdo.",
    });

    const secondEventOwner = await createEventDraft(local.db, {
      contentId: freshId("event"),
      metadata: eventMetadata({ slug: `dono-do-caminho-case-${freshId("event")}` }),
      document: narrative(),
      now,
    });
    await local.db
      .prepare(
        "INSERT INTO event_canonical_urls (canonical_path, content_id, is_primary, reserved_at) VALUES ('/cases/via-evento-case', ?, 1, ?)",
      )
      .bind(secondEventOwner.contentId, now)
      .run();
    const caseOrganization = await createOrganizationDraft(local.db, {
      contentId: freshId("org"),
      metadata: {
        name: "Cliente do Case",
        slug: "cliente-do-case",
        mmRelationship: { status: "unclassified" },
      },
      now,
    });
    const caseDraft = await createCaseDraft(local.db, {
      contentId: freshId("case"),
      metadata: {
        title: "Via Evento Case",
        slug: "via-evento-case",
        organizationRefs: [
          { organizationId: caseOrganization.contentId, role: "operation-client" },
        ],
        eventIds: [],
      },
      document: narrative(),
      now,
    });
    assert.deepEqual(
      await publishCase(local.db, caseDraft.contentId, caseDraft.version, actor, now),
      {
        ok: false,
        reason: "url-conflict",
        message: "O endereço deste case é inválido ou já pertence a outro conteúdo.",
      },
    );
  } finally {
    await local.close();
  }
});

// ============================ TRASH / PERMANENT DELETE ============================

test("trashEventDraft is blocked while an Event is published, and succeeds once withdrawn", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const contentId = freshId("event");
    await createEventDraft(local.db, {
      contentId,
      metadata: eventMetadata(),
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    await publishEvent(local.db, contentId, 1, actor, "2026-09-14T10:05:00Z");
    const blocked = await trashEventDraft(local.db, {
      contentId,
      expectedVersion: 1,
      actor,
      now: "2026-09-14T10:06:00Z",
    });
    assert.deepEqual(blocked, { ok: false, reason: "blocked" });

    await withdrawEvent(local.db, contentId, 1, actor, "2026-09-14T10:07:00Z");
    const trashed = await trashEventDraft(local.db, {
      contentId,
      expectedVersion: 1,
      actor,
      now: "2026-09-14T10:08:00Z",
    });
    assert.deepEqual(trashed, { ok: true, changed: true });
    assert.equal(
      await getEventCanonicalPath(local.db, contentId),
      "/eventos/feira-de-mobilidade-2026",
    );
  } finally {
    await local.close();
  }
});

test("restoreEventDraft never auto-republishes, and Organization relationships are preserved while trashed", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const org = await createdOrganization(local.db, "Organização Preservada");
    const contentId = freshId("event");
    await createEventDraft(local.db, {
      contentId,
      metadata: eventMetadata({
        organizationRefs: [{ organizationId: org.contentId, role: "partner" }],
      }),
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    await trashEventDraft(local.db, {
      contentId,
      expectedVersion: 1,
      actor,
      now: "2026-09-14T10:01:00Z",
    });
    const restored = await restoreEventDraft(local.db, {
      contentId,
      expectedVersion: 2,
      actor,
      now: "2026-09-14T10:02:00Z",
    });
    assert.deepEqual(restored, { ok: true, changed: true });
    const draft = await getEventDraft(local.db, contentId);
    assert.equal(draft?.trashedAt, null);
    assert.deepEqual(draft?.metadata.organizationRefs, [
      { organizationId: org.contentId, role: "partner" },
    ]);
    assert.equal(await getEventPublicationHead(local.db, contentId), null);
  } finally {
    await local.close();
  }
});

test("permanentlyDeleteEvent requires Trash first and reports not-trashed on an active draft", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const contentId = freshId("event");
    await createEventDraft(local.db, {
      contentId,
      metadata: eventMetadata(),
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    const outcome = await permanentlyDeleteEvent(local.db, {
      contentId,
      expectedVersion: 1,
      actor,
      now: "2026-09-14T10:01:00Z",
      attemptId: freshId("attempt"),
    });
    assert.deepEqual(outcome, { ok: false, reason: "not-trashed" });
  } finally {
    await local.close();
  }
});

test("permanentlyDeleteEvent is blocked by a Case draft referencing it via $.eventIds, without detaching the relationship", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const eventId = freshId("event");
    await createEventDraft(local.db, {
      contentId: eventId,
      metadata: eventMetadata({ slug: `ref-case-${eventId}` }),
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    await trashEventDraft(local.db, {
      contentId: eventId,
      expectedVersion: 1,
      actor,
      now: "2026-09-14T10:01:00Z",
    });

    const caseId = freshId("case");
    await local.db
      .prepare("INSERT INTO cases (content_id, created_at) VALUES (?, ?)")
      .bind(caseId, "2026-09-14T10:00:00Z")
      .run();
    await local.db
      .prepare(
        `INSERT INTO case_drafts
         (content_id, version, metadata_json, document_json, created_at, updated_at)
         VALUES (?, 1, ?, ?, ?, ?)`,
      )
      .bind(
        caseId,
        JSON.stringify({ title: "Case", slug: "case", organizationRefs: [], eventIds: [eventId] }),
        JSON.stringify(emptyDocument()),
        "2026-09-14T10:00:00Z",
        "2026-09-14T10:00:00Z",
      )
      .run();

    const summary = await getEventPermanentDeleteDependencySummary(local.db, eventId);
    assert.deepEqual(summary, {
      publicationHead: false,
      relatedCaseDraftCount: 1,
      relatedArticleDraftCount: 0,
      deletable: false,
    });
    const outcome = await permanentlyDeleteEvent(local.db, {
      contentId: eventId,
      expectedVersion: 2,
      actor,
      now: "2026-09-14T10:02:00Z",
      attemptId: freshId("attempt"),
    });
    assert.equal(outcome.ok, false);
    if (!outcome.ok && outcome.reason === "blocked")
      assert.equal(outcome.blockers.relatedCaseDraftCount, 1);
    assert.ok(await getEventDraft(local.db, eventId));
    const caseRow = await local.db
      .prepare("SELECT metadata_json FROM case_drafts WHERE content_id = ?")
      .bind(caseId)
      .first<{ metadata_json: string }>();
    assert.deepEqual(JSON.parse(caseRow!.metadata_json).eventIds, [eventId]);
  } finally {
    await local.close();
  }
});

test("permanentlyDeleteEvent is blocked by an Article draft referencing it via $.eventIds", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const eventId = freshId("event");
    await createEventDraft(local.db, {
      contentId: eventId,
      metadata: eventMetadata({ slug: `ref-article-${eventId}` }),
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    await trashEventDraft(local.db, {
      contentId: eventId,
      expectedVersion: 1,
      actor,
      now: "2026-09-14T10:01:00Z",
    });

    const articleId = freshId("article");
    await createArticleDraft(local.db, {
      contentId: articleId,
      kind: "release",
      metadata: {
        title: "Artigo",
        organizationRefs: [],
        caseIds: [],
        eventIds: [eventId],
        taxonomyRefs: [],
      },
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });

    const outcome = await permanentlyDeleteEvent(local.db, {
      contentId: eventId,
      expectedVersion: 2,
      actor,
      now: "2026-09-14T10:02:00Z",
      attemptId: freshId("attempt"),
    });
    assert.equal(outcome.ok, false);
    if (!outcome.ok && outcome.reason === "blocked")
      assert.equal(outcome.blockers.relatedArticleDraftCount, 1);
  } finally {
    await local.close();
  }
});

test("permanentlyDeleteEvent succeeds once trashed and unblocked, and the identity can never be recreated afterward", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const contentId = freshId("event");
    await createEventDraft(local.db, {
      contentId,
      metadata: eventMetadata({ slug: `deletar-${contentId}` }),
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    await trashEventDraft(local.db, {
      contentId,
      expectedVersion: 1,
      actor,
      now: "2026-09-14T10:01:00Z",
    });
    const summary = await getEventPermanentDeleteDependencySummary(local.db, contentId);
    assert.deepEqual(summary, {
      publicationHead: false,
      relatedCaseDraftCount: 0,
      relatedArticleDraftCount: 0,
      deletable: true,
    });
    const deleted = await permanentlyDeleteEvent(local.db, {
      contentId,
      expectedVersion: 2,
      actor,
      now: "2026-09-14T10:02:00Z",
      attemptId: freshId("attempt"),
    });
    assert.deepEqual(deleted, { ok: true, deleted: true });
    assert.equal(await getEventDraft(local.db, contentId), null);
    await assert.rejects(() =>
      createEventDraft(local.db, {
        contentId,
        metadata: eventMetadata({ slug: `deletar-${contentId}` }),
        document: narrative(),
        now: "2026-09-14T10:03:00Z",
      }),
    );
  } finally {
    await local.close();
  }
});

test("Organization Permanent Delete is blocked by an Event draft's organizationRefs, with the preview matching the admission guard", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const org = await createdOrganization(local.db, "Organização Referenciada por Evento");
    const eventId = freshId("event");
    await createEventDraft(local.db, {
      contentId: eventId,
      metadata: eventMetadata({
        organizationRefs: [{ organizationId: org.contentId, role: "partner" }],
      }),
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    await trashOrganizationDraft(local.db, {
      contentId: org.contentId,
      expectedVersion: org.version,
      actor,
      now: "2026-09-14T10:01:00Z",
    });
    const summary = await getOrganizationPermanentDeleteDependencySummary(local.db, org.contentId);
    assert.equal(summary.referencedByEventCount, 1);
    assert.equal(summary.deletable, false);
    const outcome = await permanentlyDeleteOrganization(local.db, {
      contentId: org.contentId,
      expectedVersion: org.version + 1,
      actor,
      now: "2026-09-14T10:02:00Z",
      attemptId: freshId("attempt"),
    });
    assert.equal(outcome.ok, false);
    if (!outcome.ok && outcome.reason === "blocked")
      assert.equal(outcome.blockers.referencedByEventCount, 1);
  } finally {
    await local.close();
  }
});

// ============================ REGRESSION ============================

test("Article draft eventIds continues to round-trip unchanged after the Events foundation lands", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const eventId = freshId("event");
    await createEventDraft(local.db, {
      contentId: eventId,
      metadata: eventMetadata(),
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    const articleId = freshId("article");
    await createArticleDraft(local.db, {
      contentId: articleId,
      kind: "release",
      metadata: {
        title: "Artigo",
        organizationRefs: [],
        caseIds: [],
        eventIds: [eventId],
        taxonomyRefs: [],
      },
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    const saved = await saveArticleDraft(local.db, {
      contentId: articleId,
      expectedVersion: 1,
      metadata: {
        title: "Artigo atualizado",
        organizationRefs: [],
        caseIds: [],
        eventIds: [eventId],
        taxonomyRefs: [],
      },
      document: narrative(),
      now: "2026-09-14T10:01:00Z",
    });
    assert.ok(saved.ok);
    if (saved.ok) assert.deepEqual(saved.draft.metadata.eventIds, [eventId]);
  } finally {
    await local.close();
  }
});

test("buildCaseRevision still intentionally hardcodes eventIds: [] ahead of Slice B", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const contentId = freshId("case");
    const draft = await createCaseDraft(local.db, {
      contentId,
      metadata: { title: "Case", slug: "case", organizationRefs: [], eventIds: [] },
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    const revision = await buildCaseRevision(
      draft,
      "rev-1",
      "/cases/case",
      [],
      "2026-09-14T10:05:00Z",
    );
    assert.deepEqual(revision.case.eventIds, []);
  } finally {
    await local.close();
  }
});

test("buildEventRevision produces a canonical Event carrying revision identity, provenance, publicUrl and occurrence", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const contentId = freshId("event");
    const draft = await createEventDraft(local.db, {
      contentId,
      metadata: eventMetadata({ location: "Porto, Portugal" }),
      document: narrative(),
      now: "2026-09-14T10:00:00Z",
    });
    const revision = await buildEventRevision(
      draft,
      "rev-1",
      "/eventos/feira-de-mobilidade-2026",
      [],
      "2026-09-14T10:05:00Z",
    );
    assert.equal(revision.event.revision.identity.contentId, contentId);
    assert.equal(revision.event.revision.identity.revisionId, "rev-1");
    assert.equal(revision.event.revision.provenance.system, "native");
    assert.equal(revision.event.publicUrl?.canonicalPath, "/eventos/feira-de-mobilidade-2026");
    assert.deepEqual(revision.event.occurrence, { precision: "year", start: "2026" });
    assert.equal(revision.event.location, "Porto, Portugal");
    assert.equal(typeof revision.contentFingerprint, "string");
    assert.equal(revision.createdAt, "2026-09-14T10:05:00Z");
  } finally {
    await local.close();
  }
});
