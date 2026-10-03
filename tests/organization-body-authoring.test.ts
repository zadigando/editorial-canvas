import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { AdminResult } from "../src/admin/contracts.ts";
import type { OrganizationDraftView } from "../src/admin/organization-contracts.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import { createOrganizationAdminOperations } from "../src/server/editorial/admin/organization-operations.ts";
import { createMediaAsset } from "../src/server/editorial/persistence/media-assets.ts";
import { listOrganizationReviewConfirmations } from "../src/server/editorial/persistence/organizations.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { publicOrganization } from "../src/server/editorial/public-organizations.ts";
import { createNativeMediaResolver } from "../src/rendering/editorial-document/resolve-native-media.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { accessRequest, authEnv, signAccess, testAuth } from "./helpers/access-auth.ts";

const admin = createOrganizationAdminOperations(testAuth.requireEditorialContext);
const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const actorId = `cloudflare-access:${authEnv.EDITORIAL_ACCESS_ISSUER}#test-subject-a`;
const managedId = `native-image:${"c".repeat(64)}`;
const secondManagedId = `native-image:${"d".repeat(64)}`;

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
    highlights: [],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// 1/2/3/4 — admin contract exposes body; save accepts valid text and native
// images (reusing the same editorial-document media infrastructure Article/
// Case/Event bodies already use); rejects embed server-side and a body
// image whose media asset is not genuine (never trusting the client-only UI
// restriction, nor a client-asserted mediaId with no matching upload).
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

test("3. an Organization body image whose media asset is not genuine is rejected server-side, not silently dropped", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ name: "Cliente Teste" })));
    // imageBody's mediaId is never registered via registerAsset here.
    const result = await f.run(() => admin.save(saveInput(created, { body: imageBody })));
    assert.ok(!result.ok && result.error.code === "invalid", JSON.stringify(result));
  } finally {
    await f.local.close();
  }
});

test("3b. a genuine native image block is accepted for an Organization body, saves, and round-trips through the draft with its alt/media reference data intact", async () => {
  const f = await fixture();
  try {
    await registerAsset(f, managedId);
    const created = value(await f.run(() => admin.create({ name: "Cliente Com Imagem" })));
    const genuineImageBody: EditorialDocument = {
      version: 2,
      blocks: [
        {
          type: "image",
          media: {
            role: "body",
            source: "native",
            mediaId: managedId,
            alt: "Foto da equipe do cliente",
            caption: [],
            sourceDimensions: { width: 400, height: 200 },
          },
        },
      ],
    };
    const result = value(
      await f.run(() => admin.save(saveInput(created, { body: genuineImageBody }))),
    );
    assert.ok(result.saved);
    if (!result.saved) return;
    assert.deepEqual(result.draft.body, genuineImageBody);
    const reopened = value(await f.run(() => admin.open({ id: created.id })));
    assert.deepEqual(reopened.body, genuineImageBody);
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
// Body-image media review: the same rights/accessibility confirmation
// contract native media gets elsewhere (logo, highlights, Case/Event body
// images) applies to Organization body images — unconfirmed blocks publish,
// and the confirmation is exposed back to the admin editor as `bodyReview`,
// keyed by the body-image target (body.blocks.<index>.media).
// ---------------------------------------------------------------------------

const bodyImageBlock = (mediaId: string, alt = "Foto da equipe") => ({
  type: "image" as const,
  media: {
    role: "body" as const,
    source: "native" as const,
    mediaId,
    alt,
    caption: [],
    sourceDimensions: { width: 400, height: 200 },
  },
});

test("Body-imagem 1. a saved body image starts unconfirmed, and admin.open exposes its bodyReview target/mediaId", async () => {
  const f = await fixture();
  try {
    await registerAsset(f, managedId);
    const created = value(await f.run(() => admin.create({ name: "Cliente Imagem" })));
    const withImage = { version: 2 as const, blocks: [bodyImageBlock(managedId)] };
    const saved = value(await f.run(() => admin.save(saveInput(created, { body: withImage }))));
    assert.ok(saved.saved);
    if (!saved.saved) return;
    assert.equal(saved.draft.bodyReview.length, 1);
    assert.equal(saved.draft.bodyReview[0]?.target, "body.blocks.0.media");
    assert.equal(saved.draft.bodyReview[0]?.mediaId, managedId);
    assert.equal(saved.draft.bodyReview[0]?.rightsConfirmed, false);
    assert.equal(saved.draft.bodyReview[0]?.accessibilityConfirmed, false);
  } finally {
    await f.local.close();
  }
});

test("Body-imagem 2. publishing is blocked while a body image's rights/accessibility review is unconfirmed, and succeeds once confirmed", async () => {
  const f = await fixture();
  try {
    await registerAsset(f, managedId);
    const created = value(await f.run(() => admin.create({ name: "Cliente Publica Imagem" })));
    const withImage = { version: 2 as const, blocks: [bodyImageBlock(managedId)] };
    const saved = value(await f.run(() => admin.save(saveInput(created, { body: withImage }))));
    assert.ok(saved.saved);
    if (!saved.saved) return;

    const blocked = value(
      await f.run(() =>
        admin.publish({ id: saved.draft.id, expectedVersion: saved.draft.version }),
      ),
    );
    assert.ok(!blocked.ok && blocked.reason === "blocked", JSON.stringify(blocked));

    const confirmed = value(
      await f.run(() =>
        admin.save(
          saveInput(saved.draft, {
            body: withImage,
            bodyReview: [
              {
                target: "body.blocks.0.media",
                mediaId: managedId,
                rightsConfirmed: true,
                accessibilityConfirmed: true,
              },
            ],
          }),
        ),
      ),
    );
    assert.ok(confirmed.saved);
    if (!confirmed.saved) return;
    assert.equal(confirmed.draft.bodyReview[0]?.rightsConfirmed, true);
    assert.equal(confirmed.draft.bodyReview[0]?.accessibilityConfirmed, true);
    const confirmations = await listOrganizationReviewConfirmations(f.local.db, created.id);
    const bodyConfirmation = confirmations.find((item) => item.target === "body.blocks.0.media");
    assert.ok(bodyConfirmation?.rightsConfirmedBy);
    assert.ok(bodyConfirmation?.accessibilityConfirmedBy);

    const published = value(
      await f.run(() =>
        admin.publish({ id: confirmed.draft.id, expectedVersion: confirmed.draft.version }),
      ),
    );
    assert.ok(published.ok && published.changed, JSON.stringify(published));
  } finally {
    await f.local.close();
  }
});

test("Body-imagem 3. a stale bodyReview entry whose mediaId disagrees with the current body image is rejected, not silently applied", async () => {
  const f = await fixture();
  try {
    await registerAsset(f, managedId);
    await registerAsset(f, secondManagedId);
    const created = value(await f.run(() => admin.create({ name: "Cliente Imagem Trocada" })));
    const withImage = { version: 2 as const, blocks: [bodyImageBlock(managedId)] };
    const saved = value(await f.run(() => admin.save(saveInput(created, { body: withImage }))));
    assert.ok(saved.saved);
    if (!saved.saved) return;
    const result = await f.run(() =>
      admin.save(
        saveInput(saved.draft, {
          body: withImage,
          bodyReview: [
            {
              target: "body.blocks.0.media",
              // Disagrees with the current body image's real mediaId.
              mediaId: secondManagedId,
              rightsConfirmed: true,
              accessibilityConfirmed: true,
            },
          ],
        }),
      ),
    );
    assert.ok(!result.ok, JSON.stringify(result));
  } finally {
    await f.local.close();
  }
});

test("Body-imagem 4. the public Organization detail resolves/renders a published body image through the existing EditorialDocumentRenderer path, preserving alt and dimensions", async () => {
  const f = await fixture();
  try {
    await registerAsset(f, managedId);
    const created = value(await f.run(() => admin.create({ name: "Cliente Público Imagem" })));
    const withImage = {
      version: 2 as const,
      blocks: [bodyImageBlock(managedId, "Foto da equipe do cliente")],
    };
    const saved = value(await f.run(() => admin.save(saveInput(created, { body: withImage }))));
    assert.ok(saved.saved);
    if (!saved.saved) return;
    const confirmed = value(
      await f.run(() =>
        admin.save(
          saveInput(saved.draft, {
            body: withImage,
            bodyReview: [
              {
                target: "body.blocks.0.media",
                mediaId: managedId,
                rightsConfirmed: true,
                accessibilityConfirmed: true,
              },
            ],
          }),
        ),
      ),
    );
    assert.ok(confirmed.saved);
    if (!confirmed.saved) return;
    const published = value(
      await f.run(() =>
        admin.publish({ id: confirmed.draft.id, expectedVersion: confirmed.draft.version }),
      ),
    );
    assert.ok(published.ok && published.changed);
    // publicOrganization() (server/editorial/public-organizations.ts) — not
    // the bare persistence read — is what the real public route
    // (routes/clientes_.$slug.tsx via public-organizations/load.ts) and admin
    // preview actually call: it enriches the detail with `servingOrigin`
    // from the request context, which is exactly what PublicOrganizationPage
    // needs to build a real media resolver (see OrganizationPage.tsx).
    const detail = await f.publicRun(() => publicOrganization(confirmed.draft.publicPath));
    assert.ok(detail);
    assert.deepEqual(detail?.body, withImage);
    assert.ok(detail?.servingOrigin, "public detail must carry a servingOrigin");

    // The actual mechanism PublicOrganizationPage/EditorialDocumentRenderer
    // use to turn the stored native reference into a renderable <img> src —
    // same resolver Case/Event use (createNativeMediaResolver). This is the
    // real regression check: a stubbed always-null resolver would still pass
    // every assertion above (the stored JSON is correct either way) but
    // would fail here.
    const block = detail!.body.blocks[0];
    assert.equal(block?.type, "image");
    const resolved =
      block?.type === "image"
        ? createNativeMediaResolver(detail!.servingOrigin!)(block.media)
        : null;
    assert.ok(resolved, "the native media resolver must resolve the published body image");
    assert.match(resolved!.src, /\/media\//);
    assert.deepEqual(resolved!.intrinsicDimensions, { width: 400, height: 200 });
  } finally {
    await f.local.close();
  }
});

test("Body-imagem 5. PublicOrganizationPage wires the body's EditorialDocumentRenderer to a real servingOrigin-bound media resolver, never a stubbed always-null one (regression guard: body images must actually be able to resolve/render, not just round-trip through storage)", () => {
  const page = source("src/public-organizations/OrganizationPage.tsx");
  assert.match(page, /import \{ createNativeMediaResolver \} from/);
  assert.doesNotMatch(page, /noMediaResolver/);
  assert.match(
    page,
    /const bodyMediaResolver = organization\.servingOrigin\s*\n?\s*\?\s*createNativeMediaResolver\(organization\.servingOrigin\)\s*\n?\s*:\s*\(\)\s*=>\s*null;/,
  );
  assert.match(page, /mediaResolver=\{bodyMediaResolver\}/);
  // The fallback must be a visible notice (same convention as
  // CasePage.tsx/EventPage.tsx), never a silent `null`/nothing-rendered.
  assert.match(page, /renderUnavailableMedia=\{\(\) => \(/);
  assert.match(page, /Imagem indisponível\./);
});

// ---------------------------------------------------------------------------
// 8/9/10/11/12 — BodyEditor capability gating: Organization exposes Image
// (reusing the existing native-image insertion capability) but keeps
// YouTube/embed disabled, horizontal rule and text formatting untouched;
// Article is untouched (still exposes both). BodyEditor.tsx is real JSX,
// which this plain node:test runner cannot import/transform (see
// tests/releases-pagination.test.ts and visual-closure.test.ts for the same
// established convention in this codebase) — source-string assertions
// against the reachable component text instead.
// ---------------------------------------------------------------------------

test("5/8/9/10. OrganizationEditor wires BodyEditor with capabilities={{ image: true, embed: false }} — Image is exposed (reusing the existing native-image insertion capability), YouTube/embed stays disabled, and horizontal rule/text formatting remain (BodyEditor only renders the YouTube option when capabilities.embed is true)", () => {
  const organizationEditor = source("src/components/admin/OrganizationEditor.tsx");
  assert.match(organizationEditor, /capabilities=\{\{ image: true, embed: false \}\}/);

  const bodyEditor = source("src/components/admin/BodyEditor.tsx");
  assert.match(bodyEditor, /\{capabilities\.image && <option value="image">Imagem<\/option>\}/);
  assert.match(bodyEditor, /\{capabilities\.embed && <option value="youtube">YouTube<\/option>\}/);
  // "Separador" (horizontal rule) is never gated behind either capability.
  assert.match(bodyEditor, /<option value="rule">Separador<\/option>/);
  assert.doesNotMatch(bodyEditor, /capabilities\.(image|embed) && <option value="rule">/);
  // Text formatting controls (bold/italic/link/lists/blockquote) are never
  // gated behind either media capability.
  assert.match(bodyEditor, /aria-label="Negrito"/);
  assert.match(bodyEditor, /aria-label="Itálico"/);
  assert.match(bodyEditor, />\s*Link\s*</);
  assert.match(bodyEditor, /aria-label="Lista"/);
  assert.match(bodyEditor, />\s*Citação\s*</);
});

test("11/12. Article's DraftEditor still uses BodyEditor with default (image- and embed-capable) capabilities — no capabilities override present", () => {
  const draftEditor = source("src/components/admin/DraftEditor.tsx");
  const usage = draftEditor.slice(
    draftEditor.indexOf("<BodyEditor"),
    draftEditor.indexOf("/>", draftEditor.indexOf("<BodyEditor")),
  );
  assert.doesNotMatch(usage, /capabilities=/);
  // The default capabilities object (image: true, embed: true) is what
  // BodyEditor falls back to when no `capabilities` prop is passed.
  const bodyEditor = source("src/components/admin/BodyEditor.tsx");
  assert.match(
    bodyEditor,
    /const defaultCapabilities: BodyEditorCapabilities = \{ image: true, embed: true \};/,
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

// ---------------------------------------------------------------------------
// "Destaques do trabalho" — optional, ordered highlight cards (title +
// author-managed thumbnail + external link). 15 enumerated scenarios.
// ---------------------------------------------------------------------------

async function registerAsset(f: Awaited<ReturnType<typeof fixture>>, mediaId: string, width = 400) {
  return createMediaAsset(f.local.db, {
    mediaId,
    objectKey: `native/${mediaId.slice("native-image:".length)}`,
    contentHash: mediaId.slice("native-image:".length),
    mimeType: "image/png",
    byteSize: 123,
    width,
    height: 200,
    uploadedBy: actorId,
    now: "2026-09-10T12:00:00Z",
  });
}

// thumbnail.alt is always derived from the (trimmed) title — matching the
// server's own normalization (see organization-operations.ts's save()) now
// that there is no separate author-facing accessibility-description field.
function highlight(
  mediaId: string,
  overrides: { title?: string; url?: string; thumbnail?: Record<string, unknown> } = {},
) {
  const title = overrides.title ?? "Matéria no portal";
  return {
    title,
    url: overrides.url ?? "https://exemplo.com/materia",
    thumbnail: {
      mediaId,
      sourceDimensions: { width: 400, height: 200 },
      ...overrides.thumbnail,
      alt: title.trim(),
    },
  };
}

test("Destaque 1. an existing Organization saved with no highlights round-trips exactly as before (field never materialized)", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ name: "Sem destaques" })));
    assert.deepEqual(created.highlights, []);
    const result = value(await f.run(() => admin.save(saveInput(created, { body: textBodyA }))));
    assert.ok(result.saved);
    assert.deepEqual(result.saved ? result.draft.highlights : null, []);
    const stored = await f.services.organizations.drafts.get(created.id);
    assert.equal(stored && "highlights" in stored.metadata, false);
  } finally {
    await f.local.close();
  }
});

test("Destaque 2. a published Organization revision predating this feature (no highlights key at all) still parses and serves publicly", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ name: "Legado" })));
    const saved = value(await f.run(() => admin.save(saveInput(created, { body: textBodyA }))));
    assert.ok(saved.saved);
    if (!saved.saved) return;
    const published = value(
      await f.run(() => admin.publish({ id: created.id, expectedVersion: saved.draft.version })),
    );
    assert.ok(published.ok);
    const reopened = value(await f.run(() => admin.open({ id: created.id })));
    const item = await f.publicRun(() => publicOrganization(reopened.publicPath));
    assert.ok(item);
    assert.equal(item?.highlights, null);
  } finally {
    await f.local.close();
  }
});

test("Destaque 3. a single highlight survives save → publish → public read", async () => {
  const f = await fixture();
  try {
    await registerAsset(f, managedId);
    const created = value(await f.run(() => admin.create({ name: "Com Destaque" })));
    const saved = value(
      await f.run(() => admin.save(saveInput(created, { highlights: [highlight(managedId)] }))),
    );
    assert.ok(saved.saved);
    if (!saved.saved) return;
    const published = value(
      await f.run(() => admin.publish({ id: created.id, expectedVersion: saved.draft.version })),
    );
    assert.ok(published.ok);
    const item = await f.publicRun(() => publicOrganization(saved.draft.publicPath));
    assert.deepEqual(item?.highlights, [highlight(managedId)]);
  } finally {
    await f.local.close();
  }
});

test("Destaque 4/11. multiple highlights preserve their authored order through save, reopen and the public projection", async () => {
  const f = await fixture();
  try {
    await registerAsset(f, managedId, 400);
    await registerAsset(f, secondManagedId, 500);
    const thirdId = `native-image:${"e".repeat(64)}`;
    await registerAsset(f, thirdId, 600);
    const ordered = [
      highlight(managedId, { title: "Primeiro" }),
      highlight(secondManagedId, {
        title: "Segundo",
        thumbnail: {
          mediaId: secondManagedId,
          alt: "Capa 2",
          sourceDimensions: { width: 500, height: 200 },
        },
      }),
      highlight(thirdId, {
        title: "Terceiro",
        thumbnail: {
          mediaId: thirdId,
          alt: "Capa 3",
          sourceDimensions: { width: 600, height: 200 },
        },
      }),
    ];
    const created = value(await f.run(() => admin.create({ name: "Vários Destaques" })));
    const saved = value(await f.run(() => admin.save(saveInput(created, { highlights: ordered }))));
    assert.ok(saved.saved);
    if (!saved.saved) return;
    const reopened = value(await f.run(() => admin.open({ id: created.id })));
    assert.deepEqual(
      reopened.highlights.map((item) => item.title),
      ["Primeiro", "Segundo", "Terceiro"],
    );
    const published = value(
      await f.run(() => admin.publish({ id: created.id, expectedVersion: reopened.version })),
    );
    assert.ok(published.ok);
    const item = await f.publicRun(() => publicOrganization(reopened.publicPath));
    assert.deepEqual(
      item?.highlights?.map((entry) => entry.title),
      ["Primeiro", "Segundo", "Terceiro"],
    );
  } finally {
    await f.local.close();
  }
});

test("Destaque 5. a blank (whitespace-only) highlight title is rejected", async () => {
  const f = await fixture();
  try {
    await registerAsset(f, managedId);
    const created = value(await f.run(() => admin.create({ name: "Teste" })));
    const result = await f.run(() =>
      admin.save(saveInput(created, { highlights: [highlight(managedId, { title: "   " })] })),
    );
    assert.ok(!result.ok && result.error.code === "invalid", JSON.stringify(result));
  } finally {
    await f.local.close();
  }
});

test("Destaque 6. a malformed destination URL is rejected", async () => {
  const f = await fixture();
  try {
    await registerAsset(f, managedId);
    const created = value(await f.run(() => admin.create({ name: "Teste" })));
    const result = await f.run(() =>
      admin.save(saveInput(created, { highlights: [highlight(managedId, { url: "not-a-url" })] })),
    );
    assert.ok(!result.ok && result.error.code === "invalid", JSON.stringify(result));
  } finally {
    await f.local.close();
  }
});

test("Destaque 6b. https and http destination URLs are both accepted (reusing the project's existing httpUrl schema)", async () => {
  const f = await fixture();
  try {
    await registerAsset(f, managedId);
    const created = value(await f.run(() => admin.create({ name: "Teste" })));
    const httpsResult = value(
      await f.run(() =>
        admin.save(
          saveInput(created, {
            highlights: [highlight(managedId, { url: "https://exemplo.com/materia" })],
          }),
        ),
      ),
    );
    assert.ok(httpsResult.saved);
    if (!httpsResult.saved) return;
    const httpResult = value(
      await f.run(() =>
        admin.save(
          saveInput(httpsResult.draft, {
            highlights: [highlight(managedId, { url: "http://exemplo.com/materia" })],
          }),
        ),
      ),
    );
    assert.ok(httpResult.saved);
  } finally {
    await f.local.close();
  }
});

test("Destaque 6c. unsafe non-navigation URL schemes (javascript:, data:, file:, vbscript:) are rejected, without restricting host/domain", async () => {
  const f = await fixture();
  try {
    await registerAsset(f, managedId);
    const created = value(await f.run(() => admin.create({ name: "Teste" })));
    for (const url of [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "file:///etc/passwd",
      "vbscript:msgbox(1)",
    ]) {
      const result = await f.run(() =>
        admin.save(saveInput(created, { highlights: [highlight(managedId, { url })] })),
      );
      assert.ok(!result.ok && result.error.code === "invalid", `${url} must be rejected`);
    }
    // A varied set of real hosts must still be accepted — proving no
    // domain/host allowlist was introduced alongside the scheme check.
    let current = created;
    for (const url of [
      "https://www.instagram.com/p/abc123/",
      "https://www.youtube.com/watch?v=abc123",
      "https://drive.google.com/file/d/abc123/view",
      "https://g1.globo.com/materia",
      "https://exemplo.com/relatorio.pdf",
    ]) {
      const result = value(
        await f.run(() =>
          admin.save(saveInput(current, { highlights: [highlight(managedId, { url })] })),
        ),
      );
      assert.ok(result.saved, `${url} must be accepted`);
      if (result.saved) current = result.draft;
    }
  } finally {
    await f.local.close();
  }
});

test("Destaque 7. a highlight thumbnail with no genuine media_assets row is rejected, not silently dropped", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ name: "Teste" })));
    // managedId is never registered via registerAsset in this test.
    const result = await f.run(() =>
      admin.save(saveInput(created, { highlights: [highlight(managedId)] })),
    );
    assert.ok(!result.ok, JSON.stringify(result));
  } finally {
    await f.local.close();
  }
});

test("Destaque 7b. a highlight thumbnail whose declared dimensions do not match the genuine asset is rejected", async () => {
  const f = await fixture();
  try {
    await registerAsset(f, managedId, 400);
    const created = value(await f.run(() => admin.create({ name: "Teste" })));
    const result = await f.run(() =>
      admin.save(
        saveInput(created, {
          highlights: [
            highlight(managedId, {
              thumbnail: {
                mediaId: managedId,
                alt: "x",
                sourceDimensions: { width: 401, height: 200 },
              },
            }),
          ],
        }),
      ),
    );
    assert.ok(!result.ok, JSON.stringify(result));
  } finally {
    await f.local.close();
  }
});

test("Destaque 8. editing highlights leaves every other field byte-for-byte unchanged", async () => {
  const f = await fixture();
  try {
    await registerAsset(f, managedId);
    const created = value(await f.run(() => admin.create({ name: "Estável" })));
    const withText = value(
      await f.run(() =>
        admin.save(saveInput(created, { body: textBodyA, summary: "Resumo fixo" })),
      ),
    );
    assert.ok(withText.saved);
    if (!withText.saved) return;
    const withHighlight = value(
      await f.run(() =>
        admin.save(
          saveInput(withText.draft, {
            body: textBodyA,
            summary: "Resumo fixo",
            highlights: [highlight(managedId)],
          }),
        ),
      ),
    );
    assert.ok(withHighlight.saved);
    if (!withHighlight.saved) return;
    assert.equal(withHighlight.draft.name, "Estável");
    assert.equal(withHighlight.draft.summary, "Resumo fixo");
    assert.deepEqual(withHighlight.draft.body, textBodyA);
    assert.equal(withHighlight.draft.logo, null);
  } finally {
    await f.local.close();
  }
});

test("Destaque 2b. the admin editor no longer asks the author for a separate accessibility-description field — title, thumbnail and URL only", () => {
  const editor = source("src/components/admin/OrganizationHighlightsEditor.tsx");
  assert.doesNotMatch(editor, /Descrição acessível/);
  assert.match(editor, />\s*Título\s*</);
  assert.match(editor, />\s*Link externo\s*</);
});

test("Destaque 2c. the internal thumbnail.alt the native-image contract requires is derived from the trimmed title server-side, never trusted from the client", async () => {
  const f = await fixture();
  try {
    await registerAsset(f, managedId);
    const created = value(await f.run(() => admin.create({ name: "Teste" })));
    // Deliberately bypasses the highlight() test helper (which already
    // mirrors this normalization) to prove the SERVER itself overrides a
    // client-sent alt that disagrees with the title, not just the test UI.
    const saved = value(
      await f.run(() =>
        admin.save(
          saveInput(created, {
            highlights: [
              {
                title: "  Reportagem sobre a expansão  ",
                url: "https://exemplo.com/materia",
                thumbnail: {
                  mediaId: managedId,
                  alt: "algo completamente diferente",
                  sourceDimensions: { width: 400, height: 200 },
                },
              },
            ],
          }),
        ),
      ),
    );
    assert.ok(saved.saved);
    if (!saved.saved) return;
    assert.equal(saved.draft.highlights[0]?.title, "Reportagem sobre a expansão");
    assert.equal(saved.draft.highlights[0]?.thumbnail.alt, "Reportagem sobre a expansão");
  } finally {
    await f.local.close();
  }
});

test('Destaque 10b. the public thumbnail is decorative (alt="") and never duplicates the visible title as a second accessible name', () => {
  const page = source("src/public-organizations/OrganizationPage.tsx");
  const section = page.slice(
    page.indexOf("function OrganizationHighlights"),
    page.indexOf("export function PublicOrganizationPage"),
  );
  assert.match(section, /alt=""/);
  assert.doesNotMatch(section, /aria-label=/);
});

test("Destaque 9. public rendering omits the section entirely when there are zero highlights (no heading, no placeholder)", () => {
  const page = source("src/public-organizations/OrganizationPage.tsx");
  assert.match(page, /if \(!highlights\.length\) return null;/);
});

test("Destaque 9b. 'Destaques do trabalho' renders AFTER the Client body, never before it — highlights are supporting proof of the explanatory body, not an interruption before it", () => {
  const page = source("src/public-organizations/OrganizationPage.tsx");
  const body = page.indexOf("PublicOrganizationPage");
  const publicOrganizationPage = page.slice(
    body,
    page.indexOf("\n}", page.lastIndexOf("<OrganizationHighlights")),
  );
  const bodyRenderIndex = publicOrganizationPage.indexOf("<EditorialDocumentRenderer");
  const highlightsRenderIndex = publicOrganizationPage.indexOf("<OrganizationHighlights");
  assert.ok(bodyRenderIndex > -1 && highlightsRenderIndex > -1, "both sections must be present");
  assert.ok(
    bodyRenderIndex < highlightsRenderIndex,
    "the Client body must render before the Destaques do trabalho section",
  );
});

test("Destaque 10. public rendering shows a thumbnail + title, and the whole card is the link", () => {
  const page = source("src/public-organizations/OrganizationPage.tsx");
  const section = page.slice(
    page.indexOf("function OrganizationHighlights"),
    page.indexOf("export function PublicOrganizationPage"),
  );
  assert.match(section, /<img[\s\S]*?src=\{src\}/);
  assert.match(section, /\{highlight\.title\}/);
  assert.match(section, /href=\{highlight\.url\}/);
});

test("Destaque 12/13. the destination is always a plain link — never an iframe, video or embed player", () => {
  const page = source("src/public-organizations/OrganizationPage.tsx");
  const editor = source("src/components/admin/OrganizationHighlightsEditor.tsx");
  assert.doesNotMatch(editor, /<iframe/i);
  assert.doesNotMatch(editor, /<video/i);
  const section = page.slice(
    page.indexOf("function OrganizationHighlights"),
    page.indexOf("export function PublicOrganizationPage"),
  );
  assert.doesNotMatch(section, /<iframe/i);
  assert.doesNotMatch(section, /<video/i);
  assert.match(section, /target="_blank"/);
  assert.match(section, /rel="noopener noreferrer"/);
});

test("Destaque 14. an Organization published with zero highlights keeps rendering exactly as before (no crash on absent/null highlights)", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ name: "Sem Destaques Público" })));
    const saved = value(await f.run(() => admin.save(saveInput(created, { body: textBodyA }))));
    assert.ok(saved.saved);
    if (!saved.saved) return;
    const published = value(
      await f.run(() => admin.publish({ id: created.id, expectedVersion: saved.draft.version })),
    );
    assert.ok(published.ok);
    const item = await f.publicRun(() => publicOrganization(saved.draft.publicPath));
    assert.equal(item?.highlights, null);
  } finally {
    await f.local.close();
  }
});

test("Destaque 15. the immutable revision round-trips the full highlight shape (title, thumbnail, url) through serialization", async () => {
  const f = await fixture();
  try {
    await registerAsset(f, managedId);
    const created = value(await f.run(() => admin.create({ name: "Round Trip" })));
    const saved = value(
      await f.run(() => admin.save(saveInput(created, { highlights: [highlight(managedId)] }))),
    );
    assert.ok(saved.saved);
    if (!saved.saved) return;
    const published = value(
      await f.run(() => admin.publish({ id: created.id, expectedVersion: saved.draft.version })),
    );
    assert.ok(published.ok && published.ok === true);
    const head = await f.services.organizations.publication.get(created.id);
    assert.ok(head);
    const revision = head && (await f.services.organizations.revisions.get(head.revisionId));
    assert.deepEqual(revision?.organization.highlights, [highlight(managedId)]);
  } finally {
    await f.local.close();
  }
});

// ---------------------------------------------------------------------------
// 16-23 — replacing a highlight's thumbnail in place (no delete/recreate).
// The existing image itself is the trigger: a real <button> (not a bare
// <img> or a div/span pseudo-button), keyboard- and touch-operable via
// native semantics, with a static aria-label that never depends on hover
// to announce the action. A replacement is only ever committed after a
// fresh accessibility/rights confirmation for the NEW image — never
// inherited from the image it replaces — and title/url/order survive
// untouched. OrganizationHighlightsEditor.tsx is real JSX, which this plain
// node:test runner cannot import/transform (see the established convention
// at tests 8/9/10 above) — source-string assertions for the UI structure,
// real admin.save round-trips for the persisted behavior.
// ---------------------------------------------------------------------------

const highlightsEditorSource = () =>
  source("src/components/admin/OrganizationHighlightsEditor.tsx");
const replaceAriaLabel =
  'aria-label={title ? `Substituir imagem de "${title}"` : "Substituir imagem"}';

test("Destaque 16. the per-item thumbnail trigger is a real <button> wrapping the <img>, carrying a static aria-label (not hover-only) that announces the replace action to assistive technology", () => {
  const editor = highlightsEditorSource();
  const ariaIndex = editor.indexOf(replaceAriaLabel);
  assert.ok(ariaIndex > -1, "a static aria-label must be present on the replace trigger");
  const buttonOpenIndex = editor.lastIndexOf("<button", ariaIndex);
  assert.ok(buttonOpenIndex > -1, "the aria-label must belong to a <button> element");
  const buttonCloseIndex = editor.indexOf("</button>", ariaIndex);
  const imgIndex = editor.indexOf("<img", ariaIndex);
  assert.ok(
    imgIndex > ariaIndex && imgIndex < buttonCloseIndex,
    "the thumbnail <img> must be nested inside the replace <button>",
  );
  // The <img> itself stays decorative — the real accessible name comes from
  // the wrapping <button>'s own static aria-label above, never from a
  // hover-only visual overlay.
  const imgTag = editor.slice(imgIndex, editor.indexOf(">", imgIndex));
  assert.match(imgTag, /alt=""/);
});

test('Destaque 17. clicking the existing image targets its OWN highlight for replacement (replaceTarget set to its index) — distinct from "Adicionar destaque", which always targets null (a brand-new highlight)', () => {
  const editor = highlightsEditorSource();
  const addIndex = editor.indexOf("Adicionar destaque");
  assert.ok(addIndex > -1);
  const addBlock = editor.slice(editor.lastIndexOf("<AdminButton", addIndex), addIndex);
  assert.match(addBlock, /replaceTarget\.current = null/);

  const ariaIndex = editor.indexOf(replaceAriaLabel);
  const replaceBlock = editor.slice(ariaIndex, editor.indexOf("</button>", ariaIndex));
  assert.match(replaceBlock, /replaceTarget\.current = index/);
  assert.doesNotMatch(replaceBlock, /replaceTarget\.current = null/);
});

test('Destaque 18. the replace trigger is a native <button type="button"> — Enter/Space activate it via default browser semantics, with no onKeyDown/role="button" div-as-button workaround standing in for real button semantics', () => {
  const editor = highlightsEditorSource();
  const ariaIndex = editor.indexOf(replaceAriaLabel);
  const buttonOpenIndex = editor.lastIndexOf("<button", ariaIndex);
  const imgIndex = editor.indexOf("<img", ariaIndex);
  const openingTag = editor.slice(buttonOpenIndex, imgIndex);
  assert.match(openingTag, /type="button"/);
  assert.doesNotMatch(openingTag, /onKeyDown/);
  assert.doesNotMatch(openingTag, /role="button"/);
});

test("Destaque 19. canceling a pending image replacement calls only setPending(null), never onChange — the highlight is left completely unaltered, and the two new controls ('Usar esta imagem'/'Cancelar') exist only inside that conditional panel, never as a new permanent button alongside Título/Link externo/Mover/Remover", () => {
  const editor = highlightsEditorSource();
  const pendingBlockStart = editor.indexOf("{isPending && pending ? (");
  assert.ok(pendingBlockStart > -1);
  const pendingBlockEnd = editor.indexOf(") : null}", pendingBlockStart);
  assert.ok(pendingBlockEnd > pendingBlockStart);

  const usarIndex = editor.indexOf("Usar esta imagem");
  const cancelarIndex = editor.indexOf("Cancelar");
  assert.ok(
    usarIndex > pendingBlockStart && usarIndex < pendingBlockEnd,
    "'Usar esta imagem' must be nested inside the conditional pending-replacement panel",
  );
  assert.ok(
    cancelarIndex > pendingBlockStart && cancelarIndex < pendingBlockEnd,
    "'Cancelar' must be nested inside the conditional pending-replacement panel",
  );

  const cancelBlockStart = editor.lastIndexOf("<AdminButton", cancelarIndex);
  const cancelBlock = editor.slice(cancelBlockStart, cancelarIndex);
  assert.match(cancelBlock, /onClick=\{\(\) => !disabled && setPending\(null\)\}/);
  assert.doesNotMatch(cancelBlock, /onChange\(/);

  // The unconditional per-item controls stay exactly as before — no new
  // always-visible button was added next to them.
  const ariaIndex = editor.indexOf(replaceAriaLabel);
  const unconditionalBlock = editor.slice(
    editor.indexOf("</button>", ariaIndex),
    pendingBlockStart,
  );
  assert.match(unconditionalBlock, />\s*Mover para cima\s*</);
  assert.match(unconditionalBlock, />\s*Mover para baixo\s*</);
  assert.match(unconditionalBlock, />\s*Remover\s*</);
  assert.doesNotMatch(unconditionalBlock, /Substituir/);
});

test("Destaque 20. replacing a highlight's thumbnail via save swaps only the mediaId — title and url survive untouched, and the operation never changes how many highlights exist", async () => {
  const f = await fixture();
  try {
    await registerAsset(f, managedId);
    await registerAsset(f, secondManagedId);
    const created = value(await f.run(() => admin.create({ name: "Troca de imagem" })));
    const original = highlight(managedId, {
      title: "Matéria sobre expansão",
      url: "https://exemplo.com/original",
    });
    const first = value(
      await f.run(() => admin.save(saveInput(created, { highlights: [original] }))),
    );
    assert.ok(first.saved);
    if (!first.saved) return;

    const replacement = highlight(secondManagedId, { title: original.title, url: original.url });
    const replaced = value(
      await f.run(() => admin.save(saveInput(first.draft, { highlights: [replacement] }))),
    );
    assert.ok(replaced.saved);
    if (!replaced.saved) return;
    assert.equal(replaced.draft.highlights.length, 1);
    assert.equal(replaced.draft.highlights[0]?.title, original.title);
    assert.equal(replaced.draft.highlights[0]?.url, original.url);
    assert.equal(replaced.draft.highlights[0]?.thumbnail.mediaId, secondManagedId);
    assert.notEqual(replaced.draft.highlights[0]?.thumbnail.mediaId, managedId);
  } finally {
    await f.local.close();
  }
});

test("Destaque 21. the previous image's alt string is never carried over into a replacement — thumbnail.alt is always re-derived from the current title server-side, regardless of what alt the client sends alongside the new mediaId", async () => {
  const f = await fixture();
  try {
    await registerAsset(f, managedId);
    await registerAsset(f, secondManagedId);
    const created = value(await f.run(() => admin.create({ name: "Teste alt" })));
    const original = highlight(managedId, { title: "Matéria original" });
    const first = value(
      await f.run(() => admin.save(saveInput(created, { highlights: [original] }))),
    );
    assert.ok(first.saved);
    if (!first.saved) return;

    const replaced = value(
      await f.run(() =>
        admin.save(
          saveInput(first.draft, {
            highlights: [
              {
                title: "Matéria original",
                url: original.url,
                thumbnail: {
                  mediaId: secondManagedId,
                  // Deliberately NOT "Matéria original" — a stale/garbage alt
                  // that must never survive into the stored highlight.
                  alt: "texto de uma imagem completamente diferente",
                  sourceDimensions: { width: 400, height: 200 },
                },
              },
            ],
          }),
        ),
      ),
    );
    assert.ok(replaced.saved);
    if (!replaced.saved) return;
    assert.equal(replaced.draft.highlights[0]?.thumbnail.mediaId, secondManagedId);
    assert.equal(replaced.draft.highlights[0]?.thumbnail.alt, "Matéria original");
  } finally {
    await f.local.close();
  }
});

test("Destaque 22. accessibility/rights confirmation does not carry over across an image replacement — confirming the old image never leaves the new image already confirmed", async () => {
  const f = await fixture();
  try {
    await registerAsset(f, managedId);
    await registerAsset(f, secondManagedId);
    const created = value(await f.run(() => admin.create({ name: "Teste reconfirmação" })));
    const original = highlight(managedId);
    const confirmed = value(
      await f.run(() =>
        admin.save(
          saveInput(created, {
            highlights: [original],
            highlightsReview: [
              { mediaId: managedId, rightsConfirmed: true, accessibilityConfirmed: true },
            ],
          }),
        ),
      ),
    );
    assert.ok(confirmed.saved);
    if (!confirmed.saved) return;
    assert.equal(confirmed.draft.highlightsReview[0]?.rightsConfirmed, true);
    assert.equal(confirmed.draft.highlightsReview[0]?.accessibilityConfirmed, true);

    // Replace the image's mediaId WITHOUT supplying a fresh confirmation for
    // it — the exact shape of a save made mid-replace, before the "Usar
    // esta imagem" step completes. The prior highlight's confirmed=true
    // must never silently apply to the new image.
    const replaced = value(
      await f.run(() =>
        admin.save(
          saveInput(confirmed.draft, {
            highlights: [highlight(secondManagedId, { title: original.title, url: original.url })],
          }),
        ),
      ),
    );
    assert.ok(replaced.saved);
    if (!replaced.saved) return;
    assert.equal(replaced.draft.highlightsReview[0]?.mediaId, secondManagedId);
    assert.equal(replaced.draft.highlightsReview[0]?.rightsConfirmed, false);
    assert.equal(replaced.draft.highlightsReview[0]?.accessibilityConfirmed, false);
  } finally {
    await f.local.close();
  }
});

test("Destaque 23. completing an image replacement with a fresh confirmation (the real 'Usar esta imagem' shape: new mediaId + rightsConfirmed/accessibilityConfirmed true in the same save) correctly marks the NEW image as reviewed, tied to its own mediaId, while title/url still survive untouched", async () => {
  const f = await fixture();
  try {
    await registerAsset(f, managedId);
    await registerAsset(f, secondManagedId);
    const created = value(await f.run(() => admin.create({ name: "Teste confirmação completa" })));
    const original = highlight(managedId, {
      title: "Reportagem",
      url: "https://exemplo.com/reportagem",
    });
    const first = value(
      await f.run(() => admin.save(saveInput(created, { highlights: [original] }))),
    );
    assert.ok(first.saved);
    if (!first.saved) return;

    const replaced = value(
      await f.run(() =>
        admin.save(
          saveInput(first.draft, {
            highlights: [highlight(secondManagedId, { title: original.title, url: original.url })],
            highlightsReview: [
              { mediaId: secondManagedId, rightsConfirmed: true, accessibilityConfirmed: true },
            ],
          }),
        ),
      ),
    );
    assert.ok(replaced.saved);
    if (!replaced.saved) return;
    assert.equal(replaced.draft.highlights[0]?.title, "Reportagem");
    assert.equal(replaced.draft.highlights[0]?.url, "https://exemplo.com/reportagem");
    assert.equal(replaced.draft.highlights[0]?.thumbnail.mediaId, secondManagedId);
    assert.equal(replaced.draft.highlightsReview[0]?.mediaId, secondManagedId);
    assert.equal(replaced.draft.highlightsReview[0]?.rightsConfirmed, true);
    assert.equal(replaced.draft.highlightsReview[0]?.accessibilityConfirmed, true);
  } finally {
    await f.local.close();
  }
});
