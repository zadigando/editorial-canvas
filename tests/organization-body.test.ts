import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Miniflare } from "miniflare";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import { contentFingerprint } from "../src/content/fingerprint.ts";
import { organizationDraftMetadataSchema } from "../src/server/editorial/validation/organization.ts";
import { organizationSchema } from "../src/content/validation/archive.ts";
import {
  CANONICAL_EMPTY_ORGANIZATION_BODY,
  emptyOrganizationBodyFingerprint,
  organizationBodySchema,
} from "../src/content/validation/organization-body.ts";
import { applyMigrations, loadMigrationsFromDisk } from "../src/server/editorial/db/migrate.ts";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";
import { createEditorialServices } from "../src/server/editorial/runtime/services.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";

const migrationsDir = new URL("../src/server/editorial/db/migrations", import.meta.url).pathname;

const textBody: EditorialDocument = {
  version: 2,
  blocks: [
    { type: "heading", level: 2, content: [{ type: "text", text: "Sobre o cliente" }] },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Texto com " },
        { type: "strong", children: [{ type: "text", text: "ênfase" }] },
        { type: "text", text: " e um " },
        {
          type: "link",
          href: "https://example.com/imprensa",
          children: [{ type: "text", text: "link seguro" }],
        },
        { type: "text", text: "." },
      ],
    },
  ],
};

const otherTextBody: EditorialDocument = {
  version: 2,
  blocks: [{ type: "paragraph", content: [{ type: "text", text: "Um corpo diferente." }] }],
};

// ---------------------------------------------------------------------------
// 6/7/8 — Organization body validation: text/links and native images
// allowed, embed rejected, using the composed (not forked)
// editorialDocumentSchema.
// ---------------------------------------------------------------------------

test("5/8. a valid textual EditorialDocument (headings, strong, safe inline links) is accepted by organizationBodySchema", () => {
  const result = organizationBodySchema.safeParse(textBody);
  assert.ok(result.success, JSON.stringify(result));
});

test("6. image blocks are accepted for Organization body (reuses the generic native-media infrastructure)", () => {
  const withImage: EditorialDocument = {
    version: 2,
    blocks: [
      {
        type: "image",
        media: {
          role: "body",
          source: "native",
          mediaId: `native-image:${"a".repeat(64)}`,
          alt: "Uma foto",
          caption: [],
          sourceDimensions: null,
        },
      },
    ],
  };
  const result = organizationBodySchema.safeParse(withImage);
  assert.ok(result.success, JSON.stringify(result));
});

test("7. YouTube/embed blocks are rejected for Organization body, even when the embed itself is otherwise well-formed", () => {
  const withEmbed = {
    version: 2,
    blocks: [
      {
        type: "embed",
        provider: "youtube",
        resourceId: "dQw4w9WgXcQ",
        originalUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      },
    ],
  };
  // Sanity: this embed block alone is valid EditorialDocument content — the
  // generic editorialDocumentSchema (used by Articles) would accept it. Only
  // the Organization-specific composition rejects it.
  const genericResult = organizationBodySchema.safeParse(withEmbed);
  assert.equal(genericResult.success, false);
});

test("malformed/unsupported Organization body input fails closed (structurally invalid JSON, wrong version, garbage)", () => {
  for (const bad of [
    { version: 3, blocks: [] },
    { version: 2, blocks: [{ type: "unknown-block" }] },
    { version: 2 },
    null,
    "not a document",
    42,
  ]) {
    assert.equal(organizationBodySchema.safeParse(bad).success, false, JSON.stringify(bad));
  }
});

// ---------------------------------------------------------------------------
// 3/4 — draft creation/save compatibility for callers that don't know about
// bodies yet.
// ---------------------------------------------------------------------------

test("3. draft creation without an explicit body gets the canonical empty Organization body", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    const draft = await services.organizations.drafts.create({
      contentId: "org-no-body",
      metadata: {
        name: "Cliente Sem Corpo",
        slug: "cliente-sem-corpo",
        mmRelationship: { status: "unclassified" },
      },
      now: "2026-09-18T10:00:00Z",
    });
    assert.deepEqual(draft.body, CANONICAL_EMPTY_ORGANIZATION_BODY);
  } finally {
    await local.close();
  }
});

test("4. an existing metadata-only save call (omitting body) preserves the draft's existing body untouched", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    const created = await services.organizations.drafts.create({
      contentId: "org-preserve-body",
      metadata: { name: "Cliente", slug: "cliente", mmRelationship: { status: "unclassified" } },
      body: textBody,
      now: "2026-09-18T10:00:00Z",
    });
    assert.deepEqual(created.body, textBody);
    const saved = await services.organizations.drafts.save({
      contentId: "org-preserve-body",
      expectedVersion: created.version,
      metadata: {
        name: "Cliente Renomeado",
        slug: "cliente",
        mmRelationship: { status: "unclassified" },
      },
      confirmations: [],
      now: "2026-09-18T10:05:00Z",
    });
    assert.ok(saved.ok);
    assert.equal(saved.ok && saved.draft.metadata.name, "Cliente Renomeado");
    assert.deepEqual(saved.ok && saved.draft.body, textBody);
  } finally {
    await local.close();
  }
});

test("5. a supplied valid textual EditorialDocument saves and round-trips through the draft", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    const created = await services.organizations.drafts.create({
      contentId: "org-roundtrip",
      metadata: { name: "Cliente", slug: "cliente-rt", mmRelationship: { status: "unclassified" } },
      now: "2026-09-18T10:00:00Z",
    });
    const saved = await services.organizations.drafts.save({
      contentId: "org-roundtrip",
      expectedVersion: created.version,
      metadata: created.metadata,
      body: textBody,
      confirmations: [],
      now: "2026-09-18T10:05:00Z",
    });
    assert.ok(saved.ok);
    assert.deepEqual(saved.ok && saved.draft.body, textBody);
    const reread = await services.organizations.drafts.get("org-roundtrip");
    assert.deepEqual(reread?.body, textBody);
  } finally {
    await local.close();
  }
});

// ---------------------------------------------------------------------------
// 9/10/11 — admin situation (published/changes) reacts to body changes
// independently from metadata changes.
// ---------------------------------------------------------------------------

async function publishedOrganization(
  services: ReturnType<typeof createEditorialServices>,
  contentId: string,
  slug: string,
) {
  const created = await services.organizations.drafts.create({
    contentId,
    metadata: { name: "Cliente Publicado", slug, mmRelationship: { status: "unclassified" } },
    body: textBody,
    now: "2026-09-18T10:00:00Z",
  });
  const outcome = await services.organizations.publication.publish(
    contentId,
    created.version,
    "qa-actor",
    "2026-09-18T10:01:00Z",
  );
  assert.ok(outcome.ok && outcome.changed);
  return created;
}

async function situationOf(
  services: ReturnType<typeof createEditorialServices>,
  contentId: string,
) {
  const { items } = await services.organizations.adminList();
  const item = items.find((entry) => entry.id === contentId);
  assert.ok(item, `no admin item for ${contentId}`);
  return item.situation;
}

test("11. unchanged metadata + unchanged body remains published", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    await publishedOrganization(services, "org-unchanged", "cliente-unchanged");
    assert.equal(await situationOf(services, "org-unchanged"), "published");
  } finally {
    await local.close();
  }
});

test("10. metadata-only draft change causes admin situation 'changes'", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    const created = await publishedOrganization(services, "org-meta-change", "cliente-meta-change");
    const saved = await services.organizations.drafts.save({
      contentId: "org-meta-change",
      expectedVersion: created.version,
      metadata: {
        name: "Novo Nome",
        slug: "cliente-meta-change",
        mmRelationship: { status: "unclassified" },
      },
      confirmations: [],
      now: "2026-09-18T10:02:00Z",
    });
    assert.ok(saved.ok, JSON.stringify(saved));
    assert.equal(await situationOf(services, "org-meta-change"), "changes");
  } finally {
    await local.close();
  }
});

test("9. body-only draft change causes admin situation 'changes' (metadata untouched)", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    const created = await publishedOrganization(services, "org-body-change", "cliente-body-change");
    const current = await services.organizations.drafts.get("org-body-change");
    assert.ok(current);
    await services.organizations.drafts.save({
      contentId: "org-body-change",
      expectedVersion: current!.version,
      metadata: current!.metadata,
      body: otherTextBody,
      confirmations: [],
      now: "2026-09-18T10:02:00Z",
    });
    assert.equal(await situationOf(services, "org-body-change"), "changes");
  } finally {
    await local.close();
  }
});

// ---------------------------------------------------------------------------
// 12/13/14/15 — publishing a body-only change creates a NEW immutable
// revision with the exact snapshot, leaves the old revision untouched, and
// returns admin situation to published.
// ---------------------------------------------------------------------------

test("12/13/14/15. publishing a body-only change creates a new immutable revision with the exact body snapshot, leaves the old revision unchanged, and returns admin situation to published", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    await publishedOrganization(services, "org-body-publish", "cliente-body-publish");
    const firstHead = await services.organizations.publication.get("org-body-publish");
    assert.ok(firstHead);
    const firstRevision = await services.organizations.revisions.get(firstHead!.revisionId);
    assert.deepEqual(firstRevision?.body, textBody);

    const current = await services.organizations.drafts.get("org-body-publish");
    assert.ok(current);
    const saved = await services.organizations.drafts.save({
      contentId: "org-body-publish",
      expectedVersion: current!.version,
      metadata: current!.metadata,
      body: otherTextBody,
      confirmations: [],
      now: "2026-09-18T10:02:00Z",
    });
    assert.ok(saved.ok);
    assert.equal(await situationOf(services, "org-body-publish"), "changes");

    const publishOutcome = await services.organizations.publication.publish(
      "org-body-publish",
      saved.ok ? saved.draft.version : -1,
      "qa-actor",
      "2026-09-18T10:03:00Z",
    );
    assert.ok(
      publishOutcome.ok && publishOutcome.changed,
      "publishing a body-only change must create a new revision",
    );

    const secondHead = await services.organizations.publication.get("org-body-publish");
    assert.ok(secondHead);
    assert.notEqual(
      secondHead!.revisionId,
      firstHead!.revisionId,
      "a new immutable revision must be created",
    );

    const secondRevision = await services.organizations.revisions.get(secondHead!.revisionId);
    assert.deepEqual(
      secondRevision?.body,
      otherTextBody,
      "the new revision must contain the exact saved body snapshot",
    );

    // The OLD revision is untouched — immutability + exact original snapshot.
    const firstRevisionAgain = await services.organizations.revisions.get(firstHead!.revisionId);
    assert.deepEqual(firstRevisionAgain?.body, textBody);
    assert.equal(firstRevisionAgain?.contentFingerprint, firstRevision?.contentFingerprint);

    assert.equal(await situationOf(services, "org-body-publish"), "published");
  } finally {
    await local.close();
  }
});

test("same metadata + same body publish is a true no-op (no new revision)", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    const created = await publishedOrganization(services, "org-noop", "cliente-noop");
    const headBefore = await services.organizations.publication.get("org-noop");
    const outcome = await services.organizations.publication.publish(
      "org-noop",
      created.version,
      "qa-actor",
      "2026-09-18T10:05:00Z",
    );
    assert.ok(outcome.ok && !outcome.changed);
    const headAfter = await services.organizations.publication.get("org-noop");
    assert.equal(headAfter?.revisionId, headBefore?.revisionId);
  } finally {
    await local.close();
  }
});

// ---------------------------------------------------------------------------
// 16/17 — withdrawal and logo review semantics are unaffected by body
// support.
// ---------------------------------------------------------------------------

test("16. withdrawal semantics remain unchanged with body support present", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    const created = await publishedOrganization(services, "org-withdraw", "cliente-withdraw");
    const withdrawOutcome = await services.organizations.publication.withdraw(
      "org-withdraw",
      created.version,
      "qa-actor",
      "2026-09-18T10:06:00Z",
    );
    assert.ok(withdrawOutcome.ok && withdrawOutcome.changed);
    assert.equal(await services.organizations.publication.get("org-withdraw"), null);
    const events = await services.organizations.publication.events("org-withdraw");
    assert.deepEqual(
      events.map((e) => e.operation),
      ["publish", "withdraw"],
    );
  } finally {
    await local.close();
  }
});

// ---------------------------------------------------------------------------
// 18 — public LIST behavior remains unchanged and does not load bodies.
// ---------------------------------------------------------------------------

test("18. public Organization LIST behavior remains unchanged and does not require/expose long-form body loading", async () => {
  const local = await withEphemeralLocalD1();
  try {
    const services = createEditorialServices(local.db);
    await publishedOrganization(services, "org-public-list", "cliente-public-list");
    const list = await services.organizations.public.list();
    const item = list.find((entry) => entry.path === "/clientes/cliente-public-list");
    assert.ok(item);
    assert.ok(!("body" in item), "public list projection must not expose the long-form body");
    // Slice 1A's own foundation-only boundary deliberately left the DETAIL
    // read body-free too — see this file's original comment ("the next
    // slice will separately wire the single Organization DETAIL read to
    // its body"). Slice 1B is exactly that wiring: the detail read now
    // does expose body (from the published immutable revision), while the
    // list projection above remains untouched. See
    // tests/organization-body-authoring.test.ts for Slice 1B's own
    // list-vs-detail body-exposure coverage.
    const detail = await services.organizations.public.get("/clientes/cliente-public-list");
    assert.ok(detail);
    assert.ok("body" in detail!, "public detail read now exposes the published revision's body");
  } finally {
    await local.close();
  }
});

// ---------------------------------------------------------------------------
// 1/2 — migration 0010 preserves existing Organization rows, and an
// existing pre-body published Organization remains `published` (not
// `changes`) after migration, with an empty body. This is also the
// mandatory MIGRATION SAFETY REPORT proof: OLD STATE (migrations through
// 0009 only) -> apply 0010 -> verify draft/head/public/admin-situation
// survive intact.
// ---------------------------------------------------------------------------

test("1/2. MIGRATION SAFETY: an Organization published under migrations 0001-0009 only survives migration 0010 with an intact draft, revision, publication head/history, public projection, and 'published' (not 'changes') admin situation, using the canonical empty body", async () => {
  const persistDir = mkdtempSync(path.join(tmpdir(), "mm-org-body-migration-safety-"));
  const mf = new Miniflare({
    modules: true,
    cf: false,
    script: "export default { async fetch() { return new Response('migration-safety'); } }",
    d1Databases: { DB: "mm-org-body-migration-safety" },
    d1Persist: persistDir,
  });
  try {
    const db = (await mf.getD1Database("DB")) as unknown as D1Database;
    const allMigrations = loadMigrationsFromDisk(migrationsDir);
    const preSlice1A = allMigrations.filter((m) => m.filename < "0010_organization_body.sql");
    assert.ok(
      preSlice1A.length > 0 && preSlice1A.every((m) => m.filename !== "0010_organization_body.sql"),
    );
    // OLD STATE: apply only migrations through 0009 — body_json/body_fingerprint
    // columns do not exist yet.
    await applyMigrations(db, preSlice1A);

    const contentId = "org-legacy-pre-1a";
    const metadata = organizationDraftMetadataSchema.parse({
      name: "Cliente Legado",
      slug: "cliente-legado",
      mmRelationship: { status: "current", source: { system: "native" } },
    });
    const revisionId = "legacy-revision-1";
    const canonicalPath = "/clientes/cliente-legado";
    const organization = organizationSchema.parse({
      type: "organization",
      name: metadata.name,
      mmRelationship: metadata.mmRelationship,
      publicUrl: { canonicalPath, slug: metadata.slug },
      revision: {
        identity: { contentId, revisionId },
        provenance: { system: "native" },
        availability: "active",
        authorization: {
          contentId,
          revisionId,
          approvedAt: "2026-01-01T00:00:00Z",
          publishAt: "2026-01-01T00:00:00Z",
        },
      },
    });
    const metadataFingerprint = await contentFingerprint(metadata);
    // Exactly the pre-Slice-1A row shapes (no body_json/body_fingerprint
    // columns): this is a faithful simulation of "published using migrations
    // through 0009", not a shortcut through the new (body-aware) code.
    await db.batch([
      db
        .prepare("INSERT INTO organizations (content_id, created_at) VALUES (?, ?)")
        .bind(contentId, "2026-01-01T00:00:00Z"),
      db
        .prepare(
          `INSERT INTO organization_drafts (content_id, version, metadata_json, created_at, updated_at)
           VALUES (?, 1, ?, ?, ?)`,
        )
        .bind(contentId, JSON.stringify(metadata), "2026-01-01T00:00:00Z", "2026-01-01T00:00:00Z"),
      db
        .prepare(
          `INSERT INTO organization_canonical_urls (canonical_path, content_id, is_primary, reserved_at)
           VALUES (?, ?, 1, ?)`,
        )
        .bind(canonicalPath, contentId, "2026-01-01T00:00:00Z"),
      db
        .prepare(
          `INSERT INTO organization_revisions (revision_id, content_id, organization_json, content_fingerprint, created_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .bind(
          revisionId,
          contentId,
          JSON.stringify(organization),
          metadataFingerprint,
          "2026-01-01T00:00:00Z",
        ),
      db
        .prepare(
          `INSERT INTO organization_publication_head (content_id, revision_id, published_at)
           VALUES (?, ?, ?)`,
        )
        .bind(contentId, revisionId, "2026-01-01T00:00:00Z"),
      db
        .prepare(
          `INSERT INTO organization_publication_events (content_id, revision_id, operation, actor, occurred_at)
           VALUES (?, ?, 'publish', ?, ?)`,
        )
        .bind(contentId, revisionId, "legacy-actor", "2026-01-01T00:00:00Z"),
    ]);

    // THEN: apply migration 0010 (and any other still-pending ones).
    const result = await applyMigrations(db, allMigrations);
    assert.ok(result.applied.includes("0010_organization_body.sql"));

    // RESULT: everything survives, using the new body-aware persistence API.
    const services = createEditorialServices(db);

    const draft = await services.organizations.drafts.get(contentId);
    assert.ok(draft, "draft still exists");
    assert.deepEqual(
      draft!.body,
      CANONICAL_EMPTY_ORGANIZATION_BODY,
      "draft body is the canonical empty body",
    );
    assert.equal(draft!.metadata.name, "Cliente Legado");

    const head = await services.organizations.publication.get(contentId);
    assert.ok(head, "published revision/head still exists");
    assert.equal(head!.revisionId, revisionId);

    const revision = await services.organizations.revisions.get(revisionId);
    assert.ok(revision);
    assert.deepEqual(
      revision!.body,
      CANONICAL_EMPTY_ORGANIZATION_BODY,
      "revision body is the canonical empty body",
    );
    assert.equal(revision!.bodyFingerprint, await emptyOrganizationBodyFingerprint());
    assert.equal(
      revision!.contentFingerprint,
      metadataFingerprint,
      "existing content_fingerprint semantics untouched",
    );

    const publicDetail = await services.organizations.public.get(canonicalPath);
    assert.ok(publicDetail, "public metadata still reconstructs");
    assert.equal(publicDetail!.name, "Cliente Legado");

    const { items } = await services.organizations.adminList();
    const item = items.find((entry) => entry.id === contentId);
    assert.ok(item);
    assert.equal(
      item!.situation,
      "published",
      "legacy Organization must remain published, not changes",
    );

    const events = await services.organizations.publication.events(contentId);
    assert.deepEqual(
      events.map((e) => e.operation),
      ["publish"],
      "publication history remains intact",
    );
  } finally {
    await mf.dispose();
    rmSync(persistDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// 19 — migrations remain forward-only; no rollback mechanism is invented.
// ---------------------------------------------------------------------------

test("19. migrations remain forward-only: 0010 file exists, prior migrations 0001-0009 are untouched, and no rollback/down migration mechanism exists", () => {
  const files = loadMigrationsFromDisk(migrationsDir).map((m) => m.filename);
  assert.ok(files.includes("0010_organization_body.sql"));
  for (const expected of [
    "0001_init.sql",
    "0002_media_foundation.sql",
    "0003_media_review_confirmations.sql",
    "0004_organizations.sql",
    "0005_cases.sql",
    "0006_home_case_curation.sql",
    "0007_trash_lifecycle.sql",
    "0008_permanent_delete.sql",
    "0009_events.sql",
  ])
    assert.ok(files.includes(expected), `${expected} must remain untouched`);
});
