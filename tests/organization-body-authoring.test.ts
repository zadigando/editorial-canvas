import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { AdminResult } from "../src/admin/contracts.ts";
import type { OrganizationDraftView } from "../src/admin/organization-contracts.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import { createOrganizationAdminOperations } from "../src/server/editorial/admin/organization-operations.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { accessRequest, authEnv, signAccess, testAuth } from "./helpers/access-auth.ts";

const admin = createOrganizationAdminOperations(testAuth.requireEditorialContext);
const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function value<T>(result: AdminResult<T>): T {
  assert.ok(result.ok, JSON.stringify(result));
  return result.data;
}

async function fixture() {
  const local = await withEphemeralLocalD1();
  const token = await signAccess();
  const request = accessRequest(token);
  const env = { ...authEnv, EDITORIAL_DB: local.db };
  const services = createEditorialServices(local.db);
  return {
    local,
    services,
    run: <T>(fn: () => T) => runWithEditorialRuntimeEnv(env, fn, request),
    publicRun: <T>(fn: () => T) =>
      runWithEditorialRuntimeEnv(
        { EDITORIAL_DB: local.db },
        fn,
        new Request("https://site.example/"),
      ),
  };
}

const textBodyA: EditorialDocument = {
  version: 2,
  blocks: [
    { type: "heading", level: 2, content: [{ type: "text", text: "Sobre" }] },
    { type: "paragraph", content: [{ type: "text", text: "Corpo A." }] },
  ],
};
const textBodyB: EditorialDocument = {
  version: 2,
  blocks: [{ type: "paragraph", content: [{ type: "text", text: "Corpo B, diferente." }] }],
};
const imageBody = {
  version: 2,
  blocks: [
    {
      type: "image",
      media: {
        role: "body",
        source: "native",
        mediaId: `native-image:${"a".repeat(64)}`,
        alt: "x",
        caption: [],
        sourceDimensions: null,
      },
    },
  ],
};
const embedBody = {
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

function saveInput(draft: OrganizationDraftView, overrides: Record<string, unknown> = {}) {
  return {
    id: draft.id,
    expectedVersion: draft.version,
    name: draft.name,
    summary: draft.summary,
    sector: draft.sector,
    slug: draft.slug,
    relationshipStatus: draft.mmRelationship.status,
    periodStart: "",
    periodEnd: "",
    logo: null,
    logoReview: null,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1/2/3/4 — admin contract exposes body; save accepts valid text; rejects
// image/embed server-side (never trusting the client-only UI restriction).
// ---------------------------------------------------------------------------

test("1. OrganizationDraftView exposes body (canonical empty body on a fresh draft)", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ name: "Cliente Teste" })));
    assert.deepEqual(created.body, { version: 2, blocks: [] });
  } finally {
    await f.local.close();
  }
});

test("2. Organization save input accepts a valid textual body", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ name: "Cliente Teste" })));
    const result = value(await f.run(() => admin.save(saveInput(created, { body: textBodyA }))));
    assert.ok(result.saved);
    assert.deepEqual(result.saved ? result.draft.body : null, textBodyA);
  } finally {
    await f.local.close();
  }
});

test("3. an Organization body containing an image block is rejected server-side", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ name: "Cliente Teste" })));
    const result = await f.run(() => admin.save(saveInput(created, { body: imageBody })));
    assert.ok(!result.ok && result.error.code === "invalid", JSON.stringify(result));
  } finally {
    await f.local.close();
  }
});

test("4. an Organization body containing a YouTube/embed block is rejected server-side", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ name: "Cliente Teste" })));
    const result = await f.run(() => admin.save(saveInput(created, { body: embedBody })));
    assert.ok(!result.ok && result.error.code === "invalid", JSON.stringify(result));
  } finally {
    await f.local.close();
  }
});

// ---------------------------------------------------------------------------
// 6/7 — body-only save persists/round-trips, and correctly produces
// `changes` once the Organization is already published.
// ---------------------------------------------------------------------------

test("6. a body-only save persists and returns the saved body", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ name: "Cliente Teste" })));
    const result = value(await f.run(() => admin.save(saveInput(created, { body: textBodyA }))));
    assert.ok(result.saved);
    const reopened = value(await f.run(() => admin.open({ id: created.id })));
    assert.deepEqual(reopened.body, textBodyA);
  } finally {
    await f.local.close();
  }
});

test("7. a body-only save on an already-published Organization returns situation 'changes'", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ name: "Cliente Teste" })));
    const firstSave = value(await f.run(() => admin.save(saveInput(created, { body: textBodyA }))));
    assert.ok(firstSave.saved);
    const published = firstSave.saved ? firstSave.draft : created;
    const publishOutcome = value(
      await f.run(() => admin.publish({ id: published.id, expectedVersion: published.version })),
    );
    assert.ok(publishOutcome.ok && publishOutcome.changed);
    const afterPublish = value(await f.run(() => admin.open({ id: created.id })));
    assert.equal(afterPublish.situation, "published");

    const bodyOnlySave = value(
      await f.run(() => admin.save(saveInput(afterPublish, { body: textBodyB }))),
    );
    assert.ok(bodyOnlySave.saved);
    assert.equal(bodyOnlySave.saved ? bodyOnlySave.draft.situation : null, "changes");
  } finally {
    await f.local.close();
  }
});

// ---------------------------------------------------------------------------
// 8/9/10/11/12 — BodyEditor capability gating: Organization hides
// Image/YouTube but keeps horizontal rule/text formatting; Article is
// untouched (still exposes both). BodyEditor.tsx is real JSX, which this
// plain node:test runner cannot import/transform (see
// tests/releases-pagination.test.ts and visual-closure.test.ts for the same
// established convention in this codebase) — source-string assertions
// against the reachable component text instead.
// ---------------------------------------------------------------------------

test("8/9/10. OrganizationEditor wires BodyEditor with capabilities={{ media: false }} — no Image/YouTube, horizontal rule and text formatting remain (BodyEditor never renders Image/YouTube options unless capabilities.media is true)", () => {
  const organizationEditor = source("src/components/admin/OrganizationEditor.tsx");
  assert.match(organizationEditor, /capabilities=\{\{ media: false \}\}/);

  const bodyEditor = source("src/components/admin/BodyEditor.tsx");
  assert.match(bodyEditor, /\{capabilities\.media && <option value="image">Imagem<\/option>\}/);
  assert.match(bodyEditor, /\{capabilities\.media && <option value="youtube">YouTube<\/option>\}/);
  // "Separador" (horizontal rule) is never gated behind capabilities.media.
  assert.match(bodyEditor, /<option value="rule">Separador<\/option>/);
  assert.doesNotMatch(bodyEditor, /capabilities\.media && <option value="rule">/);
  // Text formatting controls (bold/italic/link/lists/blockquote) are never
  // gated behind the media capability either.
  assert.match(bodyEditor, /aria-label="Negrito"/);
  assert.match(bodyEditor, /aria-label="Itálico"/);
  assert.match(bodyEditor, />\s*Link\s*</);
  assert.match(bodyEditor, /aria-label="Lista"/);
  assert.match(bodyEditor, />\s*Citação\s*</);
});

test("11/12. Article's DraftEditor still uses BodyEditor with default (media-capable) capabilities — no capabilities override present", () => {
  const draftEditor = source("src/components/admin/DraftEditor.tsx");
  const usage = draftEditor.slice(
    draftEditor.indexOf("<BodyEditor"),
    draftEditor.indexOf("/>", draftEditor.indexOf("<BodyEditor")),
  );
  assert.doesNotMatch(usage, /capabilities=/);
  // The default capabilities object (media: true) is what BodyEditor falls
  // back to when no `capabilities` prop is passed.
  const bodyEditor = source("src/components/admin/BodyEditor.tsx");
  assert.match(
    bodyEditor,
    /const defaultCapabilities: BodyEditorCapabilities = \{ media: true \};/,
  );
});

// ---------------------------------------------------------------------------
// 13/16 — private preview receives/shows the saved DRAFT body (including an
// unpublished change), never the published revision.
// ---------------------------------------------------------------------------

test("13/16. private preview route passes the current saved draft body (result.data.body), not the published revision", () => {
  const previewRoute = source("src/routes/admin.previa-cliente.$contentId.tsx");
  assert.match(previewRoute, /body: result\.data\.body/);
});

test("preview operation (admin.preview) returns the saved draft's body, including an unpublished change", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ name: "Cliente Teste" })));
    const saved = value(await f.run(() => admin.save(saveInput(created, { body: textBodyA }))));
    assert.ok(saved.saved);
    const draft = saved.saved ? saved.draft : created;
    const previewed = value(
      await f.run(() => admin.preview({ id: draft.id, expectedVersion: draft.version })),
    );
    assert.deepEqual(previewed.body, textBodyA);
  } finally {
    await f.local.close();
  }
});

// ---------------------------------------------------------------------------
// 14/15/17 — public Cliente DETAIL body comes from the currently selected
// PUBLISHED IMMUTABLE REVISION, never the mutable draft: a saved-but-
// unpublished body change must not leak into public detail, and publishing
// again must make it visible.
// ---------------------------------------------------------------------------

test("14/15/17. public detail body tracks the published revision only — an unpublished draft body change does not leak, and publishing again updates it", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ name: "Cliente Corpo Público" })));
    const firstSave = value(await f.run(() => admin.save(saveInput(created, { body: textBodyA }))));
    assert.ok(firstSave.saved);
    const afterFirstSave = firstSave.saved ? firstSave.draft : created;
    const publish1 = value(
      await f.run(() =>
        admin.publish({ id: afterFirstSave.id, expectedVersion: afterFirstSave.version }),
      ),
    );
    assert.ok(publish1.ok && publish1.changed);

    const path = afterFirstSave.publicPath;
    const publicAfterFirstPublish = await f.publicRun(() =>
      f.services.organizations.public.get(path),
    );
    assert.deepEqual(publicAfterFirstPublish?.body, textBodyA);

    // 15: save a new body WITHOUT publishing — public detail must not change.
    const reopened = value(await f.run(() => admin.open({ id: created.id })));
    const bodyOnlySave = value(
      await f.run(() => admin.save(saveInput(reopened, { body: textBodyB }))),
    );
    assert.ok(bodyOnlySave.saved);
    const publicStillA = await f.publicRun(() => f.services.organizations.public.get(path));
    assert.deepEqual(
      publicStillA?.body,
      textBodyA,
      "an unpublished draft body change must not leak into public detail",
    );

    // 17: publish again — public detail now shows the new body.
    const draftAfterBodySave = bodyOnlySave.saved ? bodyOnlySave.draft : reopened;
    const publish2 = value(
      await f.run(() =>
        admin.publish({ id: draftAfterBodySave.id, expectedVersion: draftAfterBodySave.version }),
      ),
    );
    assert.ok(publish2.ok && publish2.changed);
    const publicAfterSecondPublish = await f.publicRun(() =>
      f.services.organizations.public.get(path),
    );
    assert.deepEqual(publicAfterSecondPublish?.body, textBodyB);
  } finally {
    await f.local.close();
  }
});

// ---------------------------------------------------------------------------
// 18/19 — the lightweight /clientes list and the sitemap remain body-free
// and unaffected.
// ---------------------------------------------------------------------------

test("18. public /clientes list payload still contains no body", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ name: "Cliente Lista" })));
    const saved = value(await f.run(() => admin.save(saveInput(created, { body: textBodyA }))));
    assert.ok(saved.saved);
    const draft = saved.saved ? saved.draft : created;
    const published = value(
      await f.run(() => admin.publish({ id: draft.id, expectedVersion: draft.version })),
    );
    assert.ok(published.ok && published.changed);
    const list = await f.publicRun(() => f.services.organizations.public.list());
    const item = list.find((entry) => entry.path === draft.publicPath);
    assert.ok(item);
    assert.ok(!("body" in item!), "public list projection must not expose the long-form body");
  } finally {
    await f.local.close();
  }
});

test("19. sitemap path enumeration (listAllPublicOrganizationPaths) remains unaffected by body support", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ name: "Cliente Sitemap" })));
    const saved = value(await f.run(() => admin.save(saveInput(created, { body: textBodyA }))));
    assert.ok(saved.saved);
    const draft = saved.saved ? saved.draft : created;
    const published = value(
      await f.run(() => admin.publish({ id: draft.id, expectedVersion: draft.version })),
    );
    assert.ok(published.ok && published.changed);
    const paths = await f.publicRun(() => f.services.organizations.public.listAllPaths());
    assert.deepEqual(paths, [draft.publicPath]);
  } finally {
    await f.local.close();
  }
});

// ---------------------------------------------------------------------------
// 20/21 — public presentation: empty body renders no placeholder wrapper;
// non-empty body renders through the canonical EditorialDocumentRenderer.
// ---------------------------------------------------------------------------

test("20/21. OrganizationPage renders the body through EditorialDocumentRenderer only when non-empty — no placeholder wrapper for an empty body, no ad-hoc HTML", () => {
  const page = source("src/public-organizations/OrganizationPage.tsx");
  assert.match(page, /import \{ EditorialDocumentRenderer \} from/);
  assert.match(page, /organization\.body\.blocks\.length \? \(/);
  assert.match(page, /<EditorialDocumentRenderer/);
  assert.match(page, /document=\{organization\.body\}/);
});

// ---------------------------------------------------------------------------
// 5 — dirty detection includes body (source-string: `body` participates in
// both snapshot/savedSnapshot used for the dirty comparison).
// ---------------------------------------------------------------------------

test("5. OrganizationEditor's dirty-detection snapshot includes body", () => {
  const editor = source("src/components/admin/OrganizationEditor.tsx");
  const snapshotBlock = editor.slice(
    editor.indexOf("const snapshot = {"),
    editor.indexOf("const dirty ="),
  );
  const matches = snapshotBlock.match(/\bbody\b/g) ?? [];
  assert.ok(matches.length >= 2, "body must appear in both snapshot and savedSnapshot");
});
