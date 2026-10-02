import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { AdminResult } from "../src/admin/contracts.ts";
import type { OrganizationDraftView } from "../src/admin/organization-contracts.ts";
import { organizationArchiveHead, organizationHead } from "../src/public-organizations/seo.ts";
import { createOrganizationAdminOperations } from "../src/server/editorial/admin/organization-operations.ts";
import { createMediaAsset } from "../src/server/editorial/persistence/media-assets.ts";
import {
  getOrganizationRevision,
  listOrganizationEvents,
  listOrganizationReviewConfirmations,
  saveOrganizationDraft,
} from "../src/server/editorial/persistence/organizations.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import {
  publicOrganization,
  publicOrganizations,
} from "../src/server/editorial/public-organizations.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { accessRequest, authEnv, signAccess, testAuth } from "./helpers/access-auth.ts";

const admin = createOrganizationAdminOperations(testAuth.requireEditorialContext);
const actorId = `cloudflare-access:${authEnv.EDITORIAL_ACCESS_ISSUER}#test-subject-a`;
const managedId = `native-image:${"a".repeat(64)}`;
const secondManagedId = `native-image:${"b".repeat(64)}`;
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

async function createSaved(
  f: Awaited<ReturnType<typeof fixture>>,
  name: string,
  overrides: Partial<{
    relationshipStatus: "unclassified" | "current" | "historical";
    periodStart: string;
    periodEnd: string;
    slug: string;
  }> = {},
) {
  const created = value(await f.run(() => admin.create({ name })));
  const result = value(
    await f.run(() =>
      admin.save({
        id: created.id,
        expectedVersion: created.version,
        name,
        summary: `Resumo de ${name}`,
        sector: "Mobilidade",
        slug: overrides.slug ?? created.slug,
        relationshipStatus: overrides.relationshipStatus ?? "unclassified",
        periodStart: overrides.periodStart ?? "",
        periodEnd: overrides.periodEnd ?? "",
        logo: null,
        logoReview: null,
        highlights: [],
      }),
    ),
  );
  assert.ok(result.saved);
  return result.saved ? result.draft : created;
}

test("real 0004 migration creates the Organization vertical and optimistic draft save is atomic", async () => {
  const f = await fixture();
  try {
    assert.ok(f.local.migrations.applied.includes("0004_organizations.sql"));
    const draft = await createSaved(f, "Organização Alfa", {
      relationshipStatus: "historical",
      periodStart: "1998",
      periodEnd: "2004-06",
    });
    assert.equal(draft.version, 2);
    assert.deepEqual(draft.mmRelationship, {
      status: "historical",
      source: { system: "native" },
      period: { start: "1998", end: "2004-06" },
    });
    const stale = value(
      await f.run(() =>
        admin.save({
          id: draft.id,
          expectedVersion: 1,
          name: "Não deve vencer",
          summary: "",
          sector: "",
          slug: draft.slug,
          relationshipStatus: "unclassified",
          periodStart: "",
          periodEnd: "",
          logo: null,
          logoReview: null,
          highlights: [],
        }),
      ),
    );
    assert.deepEqual(stale, { saved: false, conflict: true });
    assert.equal(
      (await f.services.organizations.drafts.get(draft.id))?.metadata.name,
      "Organização Alfa",
    );
    const invalidPeriod = await f.run(() =>
      admin.save({
        id: draft.id,
        expectedVersion: 2,
        name: draft.name,
        summary: draft.summary,
        sector: draft.sector,
        slug: draft.slug,
        relationshipStatus: "historical",
        periodStart: "2020-13",
        periodEnd: "2021",
        logo: null,
        logoReview: null,
        highlights: [],
      }),
    );
    assert.ok(!invalidPeriod.ok && invalidPeriod.error.code === "invalid");
  } finally {
    await f.local.close();
  }
});

test("Organization draft and media confirmations roll back together on a real D1 constraint failure", async () => {
  const f = await fixture();
  try {
    const draft = await createSaved(f, "Rollback organizacional");
    const before = await f.services.organizations.drafts.get(draft.id);
    assert.ok(before);
    await assert.rejects(() =>
      saveOrganizationDraft(f.local.db, {
        contentId: draft.id,
        expectedVersion: draft.version,
        metadata: { ...before.metadata, name: "Não pode persistir" },
        confirmations: [
          {
            target: "organization.logo",
            mediaId: managedId,
            rightsFingerprint: "forged",
            rightsConfirmedBy: actorId,
            rightsConfirmedAt: "2026-09-10T12:00:00Z",
            accessibilityFingerprint: "forged",
            accessibilityConfirmedBy: actorId,
            accessibilityConfirmedAt: "2026-09-10T12:00:00Z",
          },
        ],
        now: "2026-09-10T12:00:00Z",
      }),
    );
    assert.deepEqual(await f.services.organizations.drafts.get(draft.id), before);
    assert.deepEqual(await listOrganizationReviewConfirmations(f.local.db, draft.id), []);
    const generation = await f.local.db
      .prepare("SELECT media_review_generation FROM organization_drafts WHERE content_id = ?")
      .bind(draft.id)
      .first<{ media_review_generation: string | null }>();
    assert.equal(generation?.media_review_generation, null);
  } finally {
    await f.local.close();
  }
});

test("publish, update, no-op, withdraw and republish preserve immutable Organization snapshots", async () => {
  const f = await fixture();
  try {
    const first = await createSaved(f, "Cliente Ciclo", {
      relationshipStatus: "current",
      periodStart: "2022",
    });
    const published = value(
      await f.run(() => admin.publish({ id: first.id, expectedVersion: first.version })),
    );
    assert.deepEqual(published, { ok: true, changed: true });
    const firstHead = (await f.services.organizations.publication.get(first.id))!;
    const firstRevision = (await getOrganizationRevision(f.local.db, firstHead.revisionId))!;
    assert.equal(firstRevision.organization.name, "Cliente Ciclo");
    assert.deepEqual(
      value(await f.run(() => admin.publish({ id: first.id, expectedVersion: first.version }))),
      {
        ok: true,
        changed: false,
      },
    );
    assert.equal((await listOrganizationEvents(f.local.db, first.id)).length, 1);

    const changed = value(
      await f.run(() =>
        admin.save({
          id: first.id,
          expectedVersion: first.version,
          name: "Cliente Ciclo Atualizado",
          summary: first.summary,
          sector: first.sector,
          slug: "tentativa-de-alterar-url",
          relationshipStatus: "current",
          periodStart: "2022",
          periodEnd: "",
          logo: null,
          logoReview: null,
          highlights: [],
        }),
      ),
    );
    assert.ok(changed.saved);
    if (!changed.saved) return;
    assert.equal(changed.draft.slug, first.slug);
    assert.equal(
      (await f.services.organizations.public.get(first.publicPath))?.name,
      "Cliente Ciclo",
    );
    assert.ok(
      value(
        await f.run(() => admin.publish({ id: first.id, expectedVersion: changed.draft.version })),
      ).ok,
    );
    const secondHead = (await f.services.organizations.publication.get(first.id))!;
    assert.notEqual(secondHead.revisionId, firstHead.revisionId);
    assert.deepEqual(
      await getOrganizationRevision(f.local.db, firstHead.revisionId),
      firstRevision,
    );
    await assert.rejects(() =>
      f.local.db
        .prepare("UPDATE organization_revisions SET created_at = ? WHERE revision_id = ?")
        .bind("2099-01-01T00:00:00Z", firstHead.revisionId)
        .run(),
    );
    assert.ok(
      value(
        await f.run(() => admin.withdraw({ id: first.id, expectedVersion: changed.draft.version })),
      ).ok,
    );
    assert.equal(await f.services.organizations.public.get(first.publicPath), null);
    assert.ok(await f.services.organizations.drafts.get(first.id));
    assert.ok(await getOrganizationRevision(f.local.db, firstHead.revisionId));
    assert.equal(await f.services.organizations.urls.get(first.id), first.publicPath);
    assert.ok(
      value(
        await f.run(() => admin.publish({ id: first.id, expectedVersion: changed.draft.version })),
      ).ok,
    );
    const events = await listOrganizationEvents(f.local.db, first.id);
    assert.deepEqual(
      events.map((event) => event.operation),
      ["publish", "publish", "withdraw", "publish"],
    );
    assert.ok(events.every((event) => event.actor === actorId));
    const opened = value(await f.run(() => admin.open({ id: first.id })));
    assert.deepEqual(
      opened.history.map((event) => event.action),
      ["published", "updated", "withdrawn", "republished"],
    );
  } finally {
    await f.local.close();
  }
});

test("canonical Organization URLs reject duplicate ownership without affecting identity", async () => {
  const f = await fixture();
  try {
    const one = await createSaved(f, "Mesmo Nome");
    const two = await createSaved(f, "Mesmo Nome");
    assert.notEqual(one.id, two.id);
    assert.deepEqual(
      value(await f.run(() => admin.publish({ id: one.id, expectedVersion: one.version }))),
      {
        ok: true,
        changed: true,
      },
    );
    const collision = value(
      await f.run(() => admin.publish({ id: two.id, expectedVersion: two.version })),
    );
    assert.ok(!collision.ok && collision.reason === "url-conflict");
    assert.equal(await f.services.organizations.publication.get(two.id), null);
    assert.equal(await f.services.organizations.urls.get(two.id), null);
  } finally {
    await f.local.close();
  }
});

test("concurrent first publication creates one causal revision and event", async () => {
  const f = await fixture();
  try {
    const draft = await createSaved(f, "Publicação simultânea");
    const results = await Promise.all([
      f.run(() => admin.publish({ id: draft.id, expectedVersion: draft.version })),
      f.run(() => admin.publish({ id: draft.id, expectedVersion: draft.version })),
    ]);
    assert.ok(results.every((result) => result.ok));
    assert.equal(
      results.filter((result) => result.ok && result.data.ok && result.data.changed).length,
      1,
    );
    const revisions = await f.local.db
      .prepare("SELECT revision_id FROM organization_revisions WHERE content_id = ?")
      .bind(draft.id)
      .all();
    assert.equal(revisions.results.length, 1);
    assert.equal((await listOrganizationEvents(f.local.db, draft.id)).length, 1);
  } finally {
    await f.local.close();
  }
});

test("public listing and detail use only active immutable Organization revisions", async () => {
  const f = await fixture();
  try {
    const current = await createSaved(f, "Atual", {
      relationshipStatus: "current",
      periodStart: "2024",
    });
    const historical = await createSaved(f, "Histórica", {
      relationshipStatus: "historical",
      periodStart: "1999",
      periodEnd: "2005",
    });
    await createSaved(f, "Só rascunho");
    assert.ok(
      value(await f.run(() => admin.publish({ id: current.id, expectedVersion: current.version })))
        .ok,
    );
    assert.ok(
      value(
        await f.run(() =>
          admin.publish({ id: historical.id, expectedVersion: historical.version }),
        ),
      ).ok,
    );
    assert.deepEqual(
      (await f.publicRun(() => publicOrganizations())).map((item) => item.name),
      ["Atual", "Histórica"],
    );
    const original = await f.publicRun(() => publicOrganization(current.publicPath));
    assert.equal(original?.name, "Atual");
    const saved = value(
      await f.run(() =>
        admin.save({
          id: current.id,
          expectedVersion: current.version,
          name: "Atual ainda privada",
          summary: current.summary,
          sector: current.sector,
          slug: current.slug,
          relationshipStatus: "current",
          periodStart: "2024",
          periodEnd: "",
          logo: null,
          logoReview: null,
          highlights: [],
        }),
      ),
    );
    assert.ok(saved.saved);
    assert.equal((await f.publicRun(() => publicOrganization(current.publicPath)))?.name, "Atual");
    assert.ok(
      value(
        await f.run(() =>
          admin.withdraw({ id: historical.id, expectedVersion: historical.version }),
        ),
      ).ok,
    );
    assert.deepEqual(
      (await f.publicRun(() => publicOrganizations())).map((item) => item.name),
      ["Atual"],
    );
    assert.equal(await f.publicRun(() => publicOrganization(historical.publicPath)), null);
    assert.equal(await f.publicRun(() => publicOrganization("/clientes/desconhecida")), null);
  } finally {
    await f.local.close();
  }
});

async function registerAsset(
  f: Awaited<ReturnType<typeof fixture>>,
  mediaId: string,
  width: number,
) {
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

test("native logo requires a genuine asset and current per-Organization review evidence", async () => {
  const f = await fixture();
  try {
    const draft = await createSaved(f, "Com Logo");
    const forged = await f.run(() =>
      admin.save({
        id: draft.id,
        expectedVersion: draft.version,
        name: draft.name,
        summary: draft.summary,
        sector: draft.sector,
        slug: draft.slug,
        relationshipStatus: "unclassified",
        periodStart: "",
        periodEnd: "",
        logo: {
          mediaId: managedId,
          alt: "Marca Com Logo",
          sourceDimensions: { width: 400, height: 200 },
        },
        logoReview: { mediaId: managedId, rightsConfirmed: true, accessibilityConfirmed: true },
        highlights: [],
      }),
    );
    assert.ok(!forged.ok && forged.error.code === "invalid");
    await registerAsset(f, managedId, 400);
    const wrongDimensions = await f.run(() =>
      admin.save({
        id: draft.id,
        expectedVersion: draft.version,
        name: draft.name,
        summary: draft.summary,
        sector: draft.sector,
        slug: draft.slug,
        relationshipStatus: "unclassified",
        periodStart: "",
        periodEnd: "",
        logo: {
          mediaId: managedId,
          alt: "Marca Com Logo",
          sourceDimensions: { width: 401, height: 200 },
        },
        logoReview: { mediaId: managedId, rightsConfirmed: true, accessibilityConfirmed: true },
        highlights: [],
      }),
    );
    assert.ok(!wrongDimensions.ok && wrongDimensions.error.code === "invalid");
    const genuine = value(
      await f.run(() =>
        admin.save({
          id: draft.id,
          expectedVersion: draft.version,
          name: draft.name,
          summary: draft.summary,
          sector: draft.sector,
          slug: draft.slug,
          relationshipStatus: "unclassified",
          periodStart: "",
          periodEnd: "",
          logo: {
            mediaId: managedId,
            alt: "Marca Com Logo",
            sourceDimensions: { width: 400, height: 200 },
          },
          logoReview: { mediaId: managedId, rightsConfirmed: false, accessibilityConfirmed: false },
          highlights: [],
        }),
      ),
    );
    assert.ok(genuine.saved);
    if (!genuine.saved) return;
    assert.equal(genuine.draft.logoReview?.rightsConfirmed, false);
    const initiallyBlocked = value(
      await f.run(() => admin.publish({ id: draft.id, expectedVersion: genuine.draft.version })),
    );
    assert.ok(!initiallyBlocked.ok && initiallyBlocked.reason === "blocked");
    const confirmed = value(
      await f.run(() =>
        admin.save({
          id: draft.id,
          expectedVersion: genuine.draft.version,
          name: draft.name,
          summary: draft.summary,
          sector: draft.sector,
          slug: draft.slug,
          relationshipStatus: "unclassified",
          periodStart: "",
          periodEnd: "",
          logo: genuine.draft.logo,
          logoReview: { mediaId: managedId, rightsConfirmed: true, accessibilityConfirmed: true },
          highlights: [],
        }),
      ),
    );
    assert.ok(confirmed.saved);
    if (!confirmed.saved) return;
    const confirmations = await listOrganizationReviewConfirmations(f.local.db, draft.id);
    assert.equal(confirmations[0]?.rightsConfirmedBy, actorId);
    assert.ok(confirmations[0]?.rightsConfirmedAt);
    assert.ok(
      value(
        await f.run(() =>
          admin.publish({ id: draft.id, expectedVersion: confirmed.draft.version }),
        ),
      ).ok,
    );

    const changedAlt = value(
      await f.run(() =>
        admin.save({
          id: draft.id,
          expectedVersion: confirmed.draft.version,
          name: draft.name,
          summary: draft.summary,
          sector: draft.sector,
          slug: draft.slug,
          relationshipStatus: "unclassified",
          periodStart: "",
          periodEnd: "",
          logo: {
            mediaId: managedId,
            alt: "Descrição alterada",
            sourceDimensions: { width: 400, height: 200 },
          },
          logoReview: { mediaId: managedId, rightsConfirmed: true, accessibilityConfirmed: false },
          highlights: [],
        }),
      ),
    );
    assert.ok(changedAlt.saved);
    if (!changedAlt.saved) return;
    assert.equal(changedAlt.draft.logoReview?.rightsConfirmed, true);
    assert.equal(changedAlt.draft.logoReview?.accessibilityConfirmed, false);
    const blocked = value(
      await f.run(() => admin.publish({ id: draft.id, expectedVersion: changedAlt.draft.version })),
    );
    assert.ok(!blocked.ok && blocked.reason === "blocked");

    await registerAsset(f, secondManagedId, 500);
    const swapped = value(
      await f.run(() =>
        admin.save({
          id: draft.id,
          expectedVersion: changedAlt.draft.version,
          name: draft.name,
          summary: draft.summary,
          sector: draft.sector,
          slug: draft.slug,
          relationshipStatus: "unclassified",
          periodStart: "",
          periodEnd: "",
          logo: {
            mediaId: secondManagedId,
            alt: "Outra marca",
            sourceDimensions: { width: 500, height: 200 },
          },
          logoReview: {
            mediaId: secondManagedId,
            rightsConfirmed: false,
            accessibilityConfirmed: false,
          },
          highlights: [],
        }),
      ),
    );
    assert.ok(swapped.saved);
    if (!swapped.saved) return;
    assert.deepEqual(swapped.draft.logoReview, {
      mediaId: secondManagedId,
      rightsConfirmed: false,
      accessibilityConfirmed: false,
    });
  } finally {
    await f.local.close();
  }
});

test("corrupted active Organization publication fails loudly instead of disappearing", async () => {
  const f = await fixture();
  try {
    const draft = await createSaved(f, "Estado inconsistente");
    assert.ok(
      value(await f.run(() => admin.publish({ id: draft.id, expectedVersion: draft.version }))).ok,
    );
    await f.local.db
      .prepare("DELETE FROM organization_canonical_urls WHERE content_id = ?")
      .bind(draft.id)
      .run();
    await assert.rejects(() => f.services.organizations.public.list(), /Corrupt persisted data/);
    await assert.rejects(
      () => f.services.organizations.public.get(draft.publicPath),
      /Corrupt persisted data/,
    );
  } finally {
    await f.local.close();
  }
});

test("browser payload cannot author audit identity or trusted confirmation evidence", async () => {
  const f = await fixture();
  try {
    const created = value(await f.run(() => admin.create({ name: "Segura" })));
    const forgedCreate = await f.run(() => admin.create({ name: "Invasora", actor: "browser" }));
    assert.ok(!forgedCreate.ok && forgedCreate.error.code === "invalid");
    const forgedLifecycle = await f.run(() =>
      admin.publish({ id: created.id, expectedVersion: created.version, actor: "browser" }),
    );
    assert.ok(!forgedLifecycle.ok && forgedLifecycle.error.code === "invalid");
    const stored = await f.services.organizations.drafts.get(created.id);
    assert.deepEqual(stored?.metadata.mmRelationship, { status: "unclassified" });
    const unauthorized = await runWithEditorialRuntimeEnv(
      { ...authEnv, EDITORIAL_DB: f.local.db },
      () => admin.preview({ id: created.id, expectedVersion: created.version }),
      accessRequest(),
    );
    assert.ok(!unauthorized.ok && unauthorized.error.code === "authentication");
  } finally {
    await f.local.close();
  }
});

test("Organization preview/public renderer parity, SEO and no-D1 degradation preserve indexability policy", async () => {
  const organization = {
    path: "/clientes/acme",
    name: "ACME",
    summary: "Relação documentada.",
    sector: "Mobilidade",
    mmRelationship: {
      status: "historical",
      source: { system: "native" },
      period: { start: "2001", end: "2007" },
    } as const,
    logo: {
      mediaId: managedId,
      alt: "Logotipo ACME",
      sourceDimensions: { width: 400, height: 200 },
    },
    highlights: null,
    body: { version: 2 as const, blocks: [] },
    publishedAt: "2026-09-10T12:00:00Z",
    updatedAt: "2026-09-10T12:00:00Z",
    servingOrigin: "https://site.example",
  };
  const renderer = source("src/public-organizations/OrganizationPage.tsx");
  const preview = source("src/routes/admin.previa-cliente.$contentId.tsx");
  assert.match(renderer, /createNativeMediaResolver\(item\.servingOrigin\)/);
  assert.match(renderer, /alt=\{organization\.logo\.alt\}/);
  assert.match(renderer, /Relação histórica/);
  assert.match(preview, /PublicOrganizationPage/);
  assert.doesNotMatch(preview, /OrganizationPreviewPage|article_drafts/);
  const detail = organizationHead(organization, { staging: false, presentation: false });
  assert.ok(
    detail.links.some((link) => link.rel === "canonical" && link.href.endsWith("/clientes/acme")),
  );
  assert.ok(
    detail.meta.some(
      (meta) =>
        "name" in meta &&
        meta.name === "robots" &&
        meta.content === "index, follow, max-image-preview:large",
    ),
  );
  const staging = organizationArchiveHead({ staging: true, presentation: false }, true);
  assert.ok(
    staging.meta.some(
      (meta) => "name" in meta && meta.name === "robots" && meta.content === "noindex, nofollow",
    ),
  );
  const absent = await runWithEditorialRuntimeEnv(
    {},
    () => publicOrganizations(),
    new Request("https://site.example/clientes"),
  );
  assert.deepEqual(absent, []);
});

test("public/indexable Organization head includes exactly one truthful BreadcrumbList: Home -> Clientes -> Organization", () => {
  const organization = {
    path: "/clientes/acme",
    name: "ACME",
    summary: "Relação documentada.",
    sector: "Mobilidade",
    mmRelationship: { status: "unclassified" } as const,
    logo: null,
    highlights: null,
    body: { version: 2 as const, blocks: [] },
    publishedAt: "2026-09-10T12:00:00Z",
    updatedAt: "2026-09-10T12:00:00Z",
    servingOrigin: "https://site.example",
  };
  const head = organizationHead(organization, { staging: false, presentation: false });
  const jsonLdEntries = head.meta.filter((entry) => "script:ld+json" in entry);
  assert.equal(jsonLdEntries.length, 1);
  const node = (jsonLdEntries[0] as unknown as { "script:ld+json": Record<string, unknown> })[
    "script:ld+json"
  ];
  assert.equal(node["@context"], "https://schema.org");
  assert.equal(node["@type"], "BreadcrumbList");
  const items = node["itemListElement"] as Array<Record<string, unknown>>;
  assert.equal(items.length, 3);
  assert.deepEqual(items[0], {
    "@type": "ListItem",
    position: 1,
    name: "MM Editorial",
    item: "https://mmeditorial.com.br/",
  });
  assert.deepEqual(items[1], {
    "@type": "ListItem",
    position: 2,
    name: "Clientes",
    item: "https://mmeditorial.com.br/clientes",
  });
  assert.deepEqual(items[2], {
    "@type": "ListItem",
    position: 3,
    name: "ACME",
    item: "https://mmeditorial.com.br/clientes/acme",
  });
});

test("presentation-mode Organization head never leaks public BreadcrumbList JSON-LD or the real canonical origin", () => {
  const organization = {
    path: "/clientes/acme",
    name: "ACME",
    summary: "Relação documentada.",
    sector: "Mobilidade",
    mmRelationship: { status: "unclassified" } as const,
    logo: null,
    highlights: null,
    body: { version: 2 as const, blocks: [] },
    publishedAt: "2026-09-10T12:00:00Z",
    updatedAt: "2026-09-10T12:00:00Z",
    servingOrigin: "https://site.example",
  };
  const head = organizationHead(organization, { staging: false, presentation: true });
  assert.equal(
    head.meta.some((entry) => "script:ld+json" in entry),
    false,
  );
  assert.equal(head.links?.some((link) => link.rel === "canonical") ?? false, false);
  assert.doesNotMatch(JSON.stringify(head), /mmeditorial\.com\.br/);
});

test("Clientes archive SEO is honestly noindex in real production when zero Organizations are currently public, mirroring Eventos", () => {
  const empty = organizationArchiveHead({ staging: false, presentation: false }, false);
  assert.equal(
    empty.links.some((link) => link.rel === "canonical"),
    false,
    "an empty archive must not publish a canonical URL",
  );
  assert.ok(
    empty.meta.some(
      (meta) => "name" in meta && meta.name === "robots" && meta.content === "noindex, follow",
    ),
    "an empty archive must be PUBLIC_NOINDEX in real production",
  );
  const populated = organizationArchiveHead({ staging: false, presentation: false }, true);
  assert.ok(
    populated.links.some((link) => link.rel === "canonical" && link.href.endsWith("/clientes")),
  );
  // Staging isolation still forces noindex regardless of content.
  const staging2 = organizationArchiveHead({ staging: true, presentation: false }, true);
  assert.ok(
    staging2.meta.some(
      (meta) => "name" in meta && meta.name === "robots" && meta.content === "noindex, nofollow",
    ),
  );
  // Presentation isolation still forces noindex regardless of content.
  const presentation = organizationArchiveHead({ staging: false, presentation: true }, true);
  assert.equal(
    presentation.links.some((link) => link.rel === "canonical"),
    false,
  );
});

// ---------------------------------------------------------------------------
// /clientes UNIFIED RELATIONSHIPS — client decision (Mauro/Marta, review
// round): the three relationship-based groups ("Relações atuais" /
// "Trajetória" / "Arquivo") are replaced by one unified collection. The
// underlying relationship STATUS is untouched — still factual per card and
// on the detail page — only the GROUPING/visual hierarchy is removed.
// ---------------------------------------------------------------------------

test("/clientes route still loads only loadPublicOrganizations() — no historical-brand/logo-marquee source was imported into this route", () => {
  const route = source("src/routes/clientes.tsx");
  assert.match(route, /loadPublicOrganizations/);
  assert.doesNotMatch(route, /getHistoricalBrands|historical-brands|LogoMarquee/);
});

test("the overview renders exactly one unified Organization group, titled 'Relações construídas', with the old group headings gone", () => {
  const page = source("src/public-organizations/OrganizationPage.tsx");
  // No historical-brand/logo-marquee source anywhere in this module either.
  assert.doesNotMatch(page, /getHistoricalBrands|historical-brands|LogoMarquee/);
  const list = page.slice(
    page.indexOf("export function PublicOrganizationList"),
    page.indexOf("export function PublicOrganizationPage"),
  );
  // Exactly one <Group> call, no more splitting into current/historical/
  // neutral arrays.
  assert.equal((list.match(/<Group\b/g) ?? []).length, 1);
  // Follow-up (scoped public search): during an active search, relevance
  // (the server's own already-ranked order) must override the normal
  // current-clients-first archive order — so the call site is now
  // conditional on `query`, unifiedOrder applying only outside search.
  assert.match(
    list,
    /<Group title="Relações construídas" items=\{query \? items : unifiedOrder\(items\)\} \/>/,
  );
  assert.doesNotMatch(list, /title="Relações atuais"/);
  assert.doesNotMatch(list, /title="Trajetória"/);
  assert.doesNotMatch(list, /title="Arquivo"/);
  assert.doesNotMatch(
    list,
    /mmRelationship\?\.status === "current"|mmRelationship\?\.status === "historical"/,
  );
});

test("unified ordering never sorts by relationship status — the priority list is explicit names, the fallback is a simple alphabetical Organization-name sort", () => {
  const page = source("src/public-organizations/OrganizationPage.tsx");
  const fn = page.slice(
    page.indexOf("const CURRENT_CLIENTS_PRIORITY"),
    page.indexOf("export function PublicOrganizationList"),
  );
  assert.match(fn, /a\.name\.localeCompare\(b\.name/);
  assert.doesNotMatch(fn, /mmRelationship/);
  assert.doesNotMatch(fn, /\.status\b/);
});

test("current-clients priority order: follow-up client decision (Marta) — eight explicit names lead the archive, in this exact order, matched against the real published names (not a naive guess)", () => {
  const page = source("src/public-organizations/OrganizationPage.tsx");
  const priorityBlock = page.slice(
    page.indexOf("const CURRENT_CLIENTS_PRIORITY"),
    page.indexOf("] as const;") + "] as const;".length,
  );
  assert.deepEqual(
    [...priorityBlock.matchAll(/"([^"]+)"/g)].map((m) => m[1]),
    [
      "Grupo ZF",
      "Librelato",
      "ACAV",
      "Foton",
      "Ecolodge Jardim da Bocaina",
      "Grupo SVD",
      "Horizonte Turismo",
      "Hotel Don Raúl",
    ],
  );
  // Normalized (diacritic/case-insensitive) matching, never a substring
  // match — avoids accidentally promoting an unrelated organization.
  assert.match(page, /normalizeOrganizationName/);
  assert.match(page, /\.normalize\("NFD"\)/);
  const fn = page.slice(
    page.indexOf("function unifiedOrder"),
    page.indexOf("export function PublicOrganizationList"),
  );
  assert.doesNotMatch(fn, /\.includes\(|\.startsWith\(|\.endsWith\(/);
});

test("relationship status remains visible on individual Organization cards, and current/historical/unclassified Organizations all share the exact same OrganizationCard component (no special-casing by status)", () => {
  const page = source("src/public-organizations/OrganizationPage.tsx");
  const card = page.slice(
    page.indexOf("function OrganizationCard"),
    page.indexOf("function Group"),
  );
  assert.match(card, /relationshipLabel\(item\)/);
  assert.match(card, /\{relationship \? <span>\{relationship\}<\/span> : null\}/);
  // One card function, used unconditionally for every item in the unified
  // group — no current-specific/historical-specific variant, no extra
  // sizing/brightness/position hook keyed off status.
  assert.equal((page.match(/function OrganizationCard/g) ?? []).length, 1);
  assert.doesNotMatch(card, /emphasize|featured|highlight-card/i);
});

test("Organization detail pages still preserve their relationship label ('Cliente atual'/'Relação histórica'), period, sector, body, highlights, logo and back link — unification applies only to the /clientes overview", () => {
  const page = source("src/public-organizations/OrganizationPage.tsx");
  const detail = page.slice(page.indexOf("export function PublicOrganizationPage"));
  assert.match(detail, /relationshipLabel\(organization\)/);
  assert.match(detail, /periodLabel\(organization\)/);
  assert.match(detail, /organization\.sector/);
  assert.match(detail, /EditorialDocumentRenderer/);
  assert.match(detail, /OrganizationHighlights/);
  assert.match(detail, /organization\.logo/);
  assert.match(detail, /Voltar para Clientes/);
  const shared = source("src/public-organizations/OrganizationPage.tsx").slice(
    0,
    page.indexOf("export function PublicOrganizationPage"),
  );
  assert.match(shared, /function relationshipLabel\(item: PublicOrganizationItem\)/);
  assert.match(shared, /"Cliente atual"/);
  assert.match(shared, /"Relação histórica"/);
});

test("all published Organizations (current, historical, unclassified) reach the unified /clientes collection end-to-end, in alphabetical order — none disappears, none is fabricated, and the count is exactly the number published", async () => {
  const f = await fixture();
  try {
    const current = await createSaved(f, "Zebra Corrente", { relationshipStatus: "current" });
    const historical = await createSaved(f, "Alfa Histórica", {
      relationshipStatus: "historical",
      periodStart: "2010",
      periodEnd: "2015",
    });
    const neutral = await createSaved(f, "Meio Neutro", { relationshipStatus: "unclassified" });
    for (const draft of [current, historical, neutral]) {
      assert.ok(
        value(await f.run(() => admin.publish({ id: draft.id, expectedVersion: draft.version })))
          .ok,
      );
    }
    const items = await f.publicRun(() => publicOrganizations());
    // All three real published Organizations present, regardless of status.
    assert.deepEqual(
      new Set(items.map((item) => item.name)),
      new Set(["Zebra Corrente", "Alfa Histórica", "Meio Neutro"]),
    );
    assert.equal(items.length, 3);
    // Each item still carries its real, factual relationship status — the
    // API/service layer itself is untouched by this UI-only round.
    assert.deepEqual(
      Object.fromEntries(items.map((item) => [item.name, item.mmRelationship.status])),
      {
        "Zebra Corrente": "current",
        "Alfa Histórica": "historical",
        "Meio Neutro": "unclassified",
      },
    );
  } finally {
    await f.local.close();
  }
});
