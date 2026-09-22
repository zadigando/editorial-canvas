import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import type { AdminResult } from "../src/admin/contracts.ts";
import type { CaseDraftView } from "../src/admin/case-contracts.ts";
import { createCaseAdminOperations } from "../src/server/editorial/admin/case-operations.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { publicCase, publicCases } from "../src/server/editorial/public-cases.ts";
import { saveCaseDraft } from "../src/server/editorial/persistence/cases.ts";
import { createMediaAsset } from "../src/server/editorial/persistence/media-assets.ts";
import { caseRevisionContentSchema } from "../src/server/editorial/validation/case.ts";
import { caseArchiveHead, caseHead } from "../src/public-cases/seo.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { accessRequest, authEnv, signAccess, testAuth } from "./helpers/access-auth.ts";

const admin = createCaseAdminOperations(testAuth.requireEditorialContext);
const actorId = `cloudflare-access:${authEnv.EDITORIAL_ACCESS_ISSUER}#test-subject-a`;
const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
function value<T>(result: AdminResult<T>): T {
  assert.ok(result.ok, JSON.stringify(result));
  return result.data;
}

async function fixture() {
  const local = await withEphemeralLocalD1();
  const request = accessRequest(await signAccess());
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

async function organization(f: Awaited<ReturnType<typeof fixture>>, name = "Organização do Case") {
  return f.services.organizations.drafts.create({
    contentId: crypto.randomUUID(),
    metadata: {
      name,
      slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      mmRelationship: { status: "unclassified" },
    },
    now: "2026-09-10T10:00:00Z",
  });
}

const narrative = (text = "Uma narrativa substantiva sobre o trabalho realizado.") => ({
  version: 2 as const,
  blocks: [{ type: "paragraph" as const, content: [{ type: "text" as const, text }] }],
});

async function savedCase(f: Awaited<ReturnType<typeof fixture>>, title = "Case Alfa") {
  const org = await organization(f);
  const created = value(await f.run(() => admin.create({ title })));
  const saved = value(
    await f.run(() =>
      admin.save({
        id: created.id,
        expectedVersion: created.version,
        title,
        summary: "Resumo editorial",
        slug: created.slug,
        year: "2026",
        primaryOrganizationId: org.contentId,
        cover: null,
        document: narrative(),
        mediaReview: [],
      }),
    ),
  );
  assert.ok(saved.saved);
  return { org, draft: saved.saved ? saved.draft : created };
}

test("real 0005 migration supports optimistic Case drafts and atomic review rollback", async () => {
  const f = await fixture();
  try {
    assert.ok(f.local.migrations.applied.includes("0005_cases.sql"));
    const { draft } = await savedCase(f);
    const stale = value(
      await f.run(() =>
        admin.save({
          id: draft.id,
          expectedVersion: 1,
          title: "Perdido",
          summary: "",
          slug: draft.slug,
          year: "",
          primaryOrganizationId: null,
          cover: null,
          document: narrative("Não vence"),
          mediaReview: [],
        }),
      ),
    );
    assert.deepEqual(stale, { saved: false, conflict: true });
    const before = await f.services.cases.drafts.get(draft.id);
    assert.ok(before);
    await assert.rejects(() =>
      saveCaseDraft(f.local.db, {
        contentId: draft.id,
        expectedVersion: draft.version,
        metadata: { ...before.metadata, title: "Não persiste" },
        document: before.document,
        confirmations: [
          {
            target: "case.cover",
            mediaId: `native-image:${"f".repeat(64)}`,
            rightsFingerprint: "x",
            rightsConfirmedBy: actorId,
            rightsConfirmedAt: "2026-09-10T11:00:00Z",
            accessibilityFingerprint: "x",
            accessibilityConfirmedBy: actorId,
            accessibilityConfirmedAt: "2026-09-10T11:00:00Z",
          },
        ],
        now: "2026-09-10T11:00:00Z",
      }),
    );
    assert.deepEqual(await f.services.cases.drafts.get(draft.id), before);
    assert.deepEqual(await f.services.cases.reviews.list(draft.id), []);
  } finally {
    await f.local.close();
  }
});

test("Case lifecycle publishes immutable Organization snapshots, updates, withdraws and republishes", async () => {
  const f = await fixture();
  try {
    const { org, draft } = await savedCase(f);
    assert.deepEqual(
      value(await f.run(() => admin.publish({ id: draft.id, expectedVersion: draft.version }))),
      { ok: true, changed: true },
    );
    const head = await f.services.cases.publication.get(draft.id);
    assert.ok(head);
    const revision = await f.services.cases.revisions.get(head.revisionId);
    assert.equal(revision?.organizations[0]?.displayName, org.metadata.name);
    assert.deepEqual(
      value(await f.run(() => admin.publish({ id: draft.id, expectedVersion: draft.version }))),
      { ok: true, changed: false },
    );
    const renamed = await f.services.organizations.drafts.save({
      contentId: org.contentId,
      expectedVersion: org.version,
      metadata: { ...org.metadata, name: "Nome novo privado" },
      confirmations: [],
      now: "2026-09-10T12:00:00Z",
    });
    assert.ok(renamed.ok);
    assert.equal(
      (await f.publicRun(() => publicCase(draft.publicPath)))?.organizations[0]?.displayName,
      "Organização do Case",
    );
    const changed = value(
      await f.run(() =>
        admin.save({
          id: draft.id,
          expectedVersion: draft.version,
          title: "Case Alfa atualizado",
          summary: draft.summary,
          slug: draft.slug,
          year: draft.year,
          primaryOrganizationId: org.contentId,
          cover: null,
          document: draft.document,
          mediaReview: [],
        }),
      ),
    );
    assert.ok(changed.saved);
    if (!changed.saved) return;
    assert.equal((await f.publicRun(() => publicCase(draft.publicPath)))?.title, "Case Alfa");
    assert.ok(
      value(
        await f.run(() => admin.publish({ id: draft.id, expectedVersion: changed.draft.version })),
      ).ok,
    );
    assert.equal(
      (await f.publicRun(() => publicCase(draft.publicPath)))?.title,
      "Case Alfa atualizado",
    );
    assert.ok(
      value(
        await f.run(() => admin.withdraw({ id: draft.id, expectedVersion: changed.draft.version })),
      ).ok,
    );
    assert.equal(await f.publicRun(() => publicCase(draft.publicPath)), null);
    assert.ok(await f.services.cases.drafts.get(draft.id));
    assert.ok(await f.services.cases.revisions.get(head.revisionId));
    assert.ok(
      value(
        await f.run(() => admin.publish({ id: draft.id, expectedVersion: changed.draft.version })),
      ).ok,
    );
    const opened = value(await f.run(() => admin.open({ id: draft.id })));
    assert.deepEqual(
      opened.history.map((item) => item.action),
      ["published", "updated", "withdrawn", "republished"],
    );
    assert.ok(
      (await f.services.cases.publication.events(draft.id)).every(
        (event) => event.actor === actorId,
      ),
    );
  } finally {
    await f.local.close();
  }
});

test("Case persistence rejects a nonexistent Organization without creating entity or public state", async () => {
  const f = await fixture();
  try {
    const contentId = crypto.randomUUID();
    const nonexistentOrganizationId = crypto.randomUUID();
    await assert.rejects(
      () =>
        f.services.cases.drafts.create({
          contentId,
          metadata: {
            title: "Case com organização inexistente",
            summary: "Draft inválido que referencia uma identidade inexistente.",
            slug: "case-com-organizacao-inexistente",
            year: "2026",
            organizationRefs: [
              { organizationId: nonexistentOrganizationId, role: "operation-client" },
            ],
            eventIds: [],
          },
          document: narrative(),
          now: "2026-09-10T10:00:00Z",
        }),
      /Case Organization root does not exist/,
    );
    assert.equal(await f.services.cases.drafts.get(contentId), null);
    const rootCount = await f.local.db
      .prepare("SELECT COUNT(*) AS count FROM cases WHERE content_id = ?")
      .bind(contentId)
      .first<{ count: number }>();
    assert.equal(rootCount?.count, 0);
    const revisionCount = await f.local.db
      .prepare("SELECT COUNT(*) AS count FROM case_revisions WHERE content_id = ?")
      .bind(contentId)
      .first<{ count: number }>();
    assert.equal(revisionCount?.count, 0);
    assert.equal(await f.services.cases.publication.get(contentId), null);
    assert.deepEqual(await f.services.cases.publication.events(contentId), []);
  } finally {
    await f.local.close();
  }
});

test("Case revision validation binds Organization snapshots to canonical references", () => {
  const revision = {
    case: {
      type: "case" as const,
      title: "Case de validação",
      organizationRefs: [{ organizationId: "organization-a", role: "operation-client" }],
      eventIds: [],
      revision: {
        identity: {
          contentId: "case-validation",
          revisionId: "case-revision-validation",
        },
        provenance: { system: "native" as const },
        availability: "active" as const,
      },
    },
    document: narrative(),
    organizations: [
      {
        organizationId: "organization-a",
        role: "operation-client",
        displayName: "Organização correta",
        publicPath: null,
      },
    ],
  };
  assert.equal(caseRevisionContentSchema.safeParse(revision).success, true);
  assert.equal(
    caseRevisionContentSchema.safeParse({
      ...revision,
      organizations: [{ ...revision.organizations[0], organizationId: "organization-b" }],
    }).success,
    false,
  );
});

test("Case URL ownership and composite revision/head integrity reject collisions and cross-Case links", async () => {
  const f = await fixture();
  try {
    const one = await savedCase(f, "Mesmo Case");
    const two = await savedCase(f, "Mesmo Case");
    assert.ok(
      value(
        await f.run(() => admin.publish({ id: one.draft.id, expectedVersion: one.draft.version })),
      ).ok,
    );
    const collision = value(
      await f.run(() => admin.publish({ id: two.draft.id, expectedVersion: two.draft.version })),
    );
    assert.ok(!collision.ok && collision.reason === "url-conflict", JSON.stringify(collision));
    const head = await f.services.cases.publication.get(one.draft.id);
    assert.ok(head);
    await assert.rejects(() =>
      f.local.db
        .prepare(
          "INSERT INTO case_publication_head (content_id, revision_id, published_at) VALUES (?, ?, ?)",
        )
        .bind(two.draft.id, head.revisionId, "2026-09-10T13:00:00Z")
        .run(),
    );
    await assert.rejects(() =>
      f.local.db
        .prepare("UPDATE case_revisions SET created_at = ? WHERE revision_id = ?")
        .bind("2099-01-01", head.revisionId)
        .run(),
    );
  } finally {
    await f.local.close();
  }
});

test("public Case list/detail expose only active revision state and no mock fallback", async () => {
  const f = await fixture();
  try {
    const published = await savedCase(f, "Case público");
    await savedCase(f, "Case privado");
    assert.deepEqual(await f.publicRun(() => publicCases()), []);
    assert.ok(
      value(
        await f.run(() =>
          admin.publish({ id: published.draft.id, expectedVersion: published.draft.version }),
        ),
      ).ok,
    );
    const list = await f.publicRun(() => publicCases());
    assert.deepEqual(
      list.map((item) => item.title),
      ["Case público"],
    );
    const detail = await f.publicRun(() => publicCase(published.draft.publicPath));
    assert.equal(detail?.document.blocks.length, 1);
    assert.equal(await f.publicRun(() => publicCase("/cases/inexistente")), null);
    assert.ok(!source("src/routes/cases.tsx").includes("mockCases"));
  } finally {
    await f.local.close();
  }
});

test("corrupted active Case publication fails loudly instead of becoming a private-looking 404", async () => {
  const f = await fixture();
  try {
    const { draft } = await savedCase(f, "Case inconsistente");
    assert.ok(
      value(await f.run(() => admin.publish({ id: draft.id, expectedVersion: draft.version }))).ok,
    );
    await f.local.db
      .prepare("DELETE FROM case_canonical_urls WHERE content_id = ?")
      .bind(draft.id)
      .run();
    await assert.rejects(() => f.services.cases.public.list(), /Corrupt persisted data/);
    await assert.rejects(
      () => f.services.cases.public.get(draft.publicPath),
      /Corrupt persisted data/,
    );
  } finally {
    await f.local.close();
  }
});

test("public Case reads reject Organization snapshots that do not match the immutable Case", async () => {
  const f = await fixture();
  try {
    const { draft } = await savedCase(f, "Case com atribuição inconsistente");
    assert.ok(
      value(await f.run(() => admin.publish({ id: draft.id, expectedVersion: draft.version }))).ok,
    );
    const head = await f.services.cases.publication.get(draft.id);
    assert.ok(head);
    const corruptRevisionId = crypto.randomUUID();
    const corruptPublishedAt = "2026-09-10T18:00:00Z";
    await f.local.db.batch([
      f.local.db
        .prepare(
          `INSERT INTO case_revisions
           (revision_id, content_id, case_json, document_json, organization_snapshots_json,
            content_fingerprint, created_at)
           SELECT ?, content_id,
             json_set(case_json, '$.revision.identity.revisionId', ?), document_json,
             json_set(organization_snapshots_json, '$[0].organizationId', 'organization-other'),
             content_fingerprint, ?
           FROM case_revisions WHERE revision_id = ?`,
        )
        .bind(corruptRevisionId, corruptRevisionId, corruptPublishedAt, head.revisionId),
      f.local.db
        .prepare(
          "UPDATE case_publication_head SET revision_id = ?, published_at = ? WHERE content_id = ?",
        )
        .bind(corruptRevisionId, corruptPublishedAt, draft.id),
      f.local.db
        .prepare(
          `INSERT INTO case_publication_events
           (content_id, revision_id, operation, actor, occurred_at)
           VALUES (?, ?, 'publish', ?, ?)`,
        )
        .bind(draft.id, corruptRevisionId, actorId, corruptPublishedAt),
    ]);
    await assert.rejects(() => f.services.cases.public.list(), /Corrupt persisted data/);
    await assert.rejects(
      () => f.services.cases.public.get(draft.publicPath),
      /Corrupt persisted data/,
    );
  } finally {
    await f.local.close();
  }
});

test("Case media requires genuine dimensions and trusted per-usage confirmations", async () => {
  const f = await fixture();
  const mediaId = `native-image:${"a".repeat(64)}`;
  try {
    const { org, draft } = await savedCase(f, "Case visual");
    const forged = await f.run(() =>
      admin.save({
        id: draft.id,
        expectedVersion: draft.version,
        title: draft.title,
        summary: draft.summary,
        slug: draft.slug,
        year: draft.year,
        primaryOrganizationId: org.contentId,
        cover: { mediaId, alt: "Capa", sourceDimensions: { width: 600, height: 400 } },
        document: draft.document,
        mediaReview: [
          { target: "case.cover", mediaId, rightsConfirmed: true, accessibilityConfirmed: true },
        ],
      }),
    );
    assert.ok(!forged.ok && forged.error.code === "invalid");
    await createMediaAsset(f.local.db, {
      mediaId,
      objectKey: `native/${"a".repeat(64)}`,
      contentHash: "a".repeat(64),
      mimeType: "image/png",
      byteSize: 123,
      width: 600,
      height: 400,
      uploadedBy: actorId,
      now: "2026-09-10T14:00:00Z",
    });
    const wrong = await f.run(() =>
      admin.save({
        id: draft.id,
        expectedVersion: draft.version,
        title: draft.title,
        summary: draft.summary,
        slug: draft.slug,
        year: draft.year,
        primaryOrganizationId: org.contentId,
        cover: { mediaId, alt: "Capa", sourceDimensions: { width: 601, height: 400 } },
        document: draft.document,
        mediaReview: [],
      }),
    );
    assert.ok(!wrong.ok);
    const saved = value(
      await f.run(() =>
        admin.save({
          id: draft.id,
          expectedVersion: draft.version,
          title: draft.title,
          summary: draft.summary,
          slug: draft.slug,
          year: draft.year,
          primaryOrganizationId: org.contentId,
          cover: { mediaId, alt: "Capa", sourceDimensions: { width: 600, height: 400 } },
          document: draft.document,
          mediaReview: [
            {
              target: "case.cover",
              mediaId,
              rightsConfirmed: false,
              accessibilityConfirmed: false,
            },
          ],
        }),
      ),
    );
    assert.ok(saved.saved);
    if (!saved.saved) return;
    const blocked = value(
      await f.run(() => admin.publish({ id: draft.id, expectedVersion: saved.draft.version })),
    );
    assert.ok(!blocked.ok && blocked.reason === "blocked");
    const confirmed = value(
      await f.run(() =>
        admin.save({
          id: draft.id,
          expectedVersion: saved.draft.version,
          title: draft.title,
          summary: draft.summary,
          slug: draft.slug,
          year: draft.year,
          primaryOrganizationId: org.contentId,
          cover: saved.draft.cover,
          document: draft.document,
          mediaReview: [
            { target: "case.cover", mediaId, rightsConfirmed: true, accessibilityConfirmed: true },
          ],
        }),
      ),
    );
    assert.ok(confirmed.saved);
    if (!confirmed.saved) return;
    assert.equal((await f.services.cases.reviews.list(draft.id))[0]?.rightsConfirmedBy, actorId);
    assert.ok(
      value(
        await f.run(() =>
          admin.publish({ id: draft.id, expectedVersion: confirmed.draft.version }),
        ),
      ).ok,
    );
  } finally {
    await f.local.close();
  }
});

test("Case Admin/public route tree uses reachable non-nested detail routes", () => {
  const tree = source("src/routeTree.gen.ts");
  const list = source("src/components/admin/CaseList.tsx");
  assert.ok(existsSync(new URL("../src/routes/admin.cases_.$contentId.tsx", import.meta.url)));
  assert.ok(!existsSync(new URL("../src/routes/admin.cases.$contentId.tsx", import.meta.url)));
  const start = tree.indexOf("const AdminCasesContentIdRoute =");
  const end = tree.indexOf("const AdminClientesContentIdRoute =", start);
  assert.ok(start >= 0 && end > start);
  const route = tree.slice(start, end);
  assert.match(route, /path: '\/cases\/\$contentId'/);
  assert.match(route, /getParentRoute: \(\) => AdminRoute/);
  assert.doesNotMatch(route, /AdminCasesRoute/);
  assert.equal(list.match(/\/admin\/cases\/\$contentId/g)?.length, 2);
  assert.match(tree, /'\/cases\/\$slug'/);
  assert.match(tree, /'\/admin\/previa-case\/\$contentId'/);
  const persistence = source("src/server/editorial/persistence/cases.ts");
  assert.match(persistence, /PUBLIC_CASE_LIST_LIMIT = 50/);
  assert.match(persistence, /CASE_ADMIN_LIST_LIMIT = 100/);
  assert.match(persistence, /ORDER BY event_id DESC, content_id ASC LIMIT \?/);
  assert.match(persistence, /ORDER BY MAX\(d\.updated_at,[\s\S]*LIMIT \?/);
});

test("Case preview is exact-version private, public D1 is optional, and SEO preserves environment policy", async () => {
  const f = await fixture();
  try {
    const { draft } = await savedCase(f, "Case SEO");
    const preview = value(
      await f.run(() => admin.preview({ id: draft.id, version: draft.version })),
    );
    assert.equal(preview.document.blocks.length, 1);
    const unauthorized = await runWithEditorialRuntimeEnv(
      { ...authEnv, EDITORIAL_DB: f.local.db },
      () => admin.preview({ id: draft.id, version: draft.version }),
      accessRequest(),
    );
    assert.ok(!unauthorized.ok && unauthorized.error.code === "authentication");
    const forgedActor = await f.run(() =>
      admin.publish({
        id: draft.id,
        expectedVersion: draft.version,
        actor: "browser",
      }),
    );
    assert.ok(!forgedActor.ok && forgedActor.error.code === "invalid");
    const saved = value(
      await f.run(() =>
        admin.save({
          id: draft.id,
          expectedVersion: draft.version,
          title: draft.title,
          summary: draft.summary,
          slug: draft.slug,
          year: draft.year,
          primaryOrganizationId: draft.organizationRefs[0]?.organizationId ?? null,
          cover: null,
          document: narrative("Versão nova"),
          mediaReview: [],
        }),
      ),
    );
    assert.ok(saved.saved);
    const expired = await f.run(() => admin.preview({ id: draft.id, version: draft.version }));
    assert.ok(!expired.ok && expired.error.code === "preview-expired");
    assert.deepEqual(
      await runWithEditorialRuntimeEnv(
        {},
        () => publicCases(),
        new Request("https://site.example/cases"),
      ),
      [],
    );
    const archive = caseArchiveHead({ staging: false, presentation: false }, true);
    assert.ok(archive.links.some((link) => link.href.endsWith("/cases")));
    const staging = caseArchiveHead({ staging: true, presentation: false }, true);
    assert.ok(
      staging.meta.some(
        (meta) => "name" in meta && meta.name === "robots" && meta.content === "noindex, nofollow",
      ),
    );
    const detail = caseHead(
      {
        path: "/cases/seo",
        title: "Case SEO",
        summary: "Resumo",
        year: null,
        cover: null,
        organizations: [],
        document: narrative(),
        publishedAt: "2026-09-10T10:00:00Z",
        updatedAt: "2026-09-10T10:00:00Z",
        servingOrigin: "https://candidate.example",
      },
      { staging: false, presentation: false },
    );
    assert.ok(detail.links.some((link) => link.href.endsWith("/cases/seo")));
  } finally {
    await f.local.close();
  }
});

test("public/indexable Case head includes exactly one truthful BreadcrumbList: Home -> Cases -> Case", () => {
  const item = {
    path: "/cases/seo",
    title: "Case SEO",
    summary: "Resumo",
    year: null,
    cover: null,
    organizations: [],
    document: narrative(),
    publishedAt: "2026-09-10T10:00:00Z",
    updatedAt: "2026-09-10T10:00:00Z",
    servingOrigin: "https://candidate.example",
  };
  const head = caseHead(item, { staging: false, presentation: false });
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
    name: "Cases",
    item: "https://mmeditorial.com.br/cases",
  });
  assert.deepEqual(items[2], {
    "@type": "ListItem",
    position: 3,
    name: "Case SEO",
    item: "https://mmeditorial.com.br/cases/seo",
  });
});

test("presentation-mode Case head never leaks public BreadcrumbList JSON-LD or the real canonical origin", () => {
  const item = {
    path: "/cases/seo",
    title: "Case SEO",
    summary: "Resumo",
    year: null,
    cover: null,
    organizations: [],
    document: narrative(),
    publishedAt: "2026-09-10T10:00:00Z",
    updatedAt: "2026-09-10T10:00:00Z",
    servingOrigin: "https://candidate.example",
  };
  const head = caseHead(item, { staging: false, presentation: true });
  assert.equal(head.meta?.some((entry) => "script:ld+json" in entry) ?? false, false);
  assert.equal(head.links?.some((link) => link.rel === "canonical") ?? false, false);
  assert.doesNotMatch(JSON.stringify(head), /mmeditorial\.com\.br/);
});

// ============================ ROUTE HEAD COMPOSITION (SEO Slice 3) ============================
// src/routes/cases_.$slug.tsx previously replaced caseHead()'s entire
// `links` array with just its own stylesheet link, silently dropping the
// canonical <link> (and, after Slice 2, the BreadcrumbList's absence from
// `links` was moot, but the canonical drop was real). An executable .tsx
// route file cannot itself be imported under this repo's plain Node test
// runner (?url CSS imports/JSX are unsupported outside Vite), so the merge
// is reproduced here exactly as the route now performs it, and a
// source-text assertion below confirms the route file actually contains
// this exact pattern rather than a silent copy that could drift.

const routeCaseFixture = {
  path: "/cases/seo",
  title: "Case SEO",
  summary: "Resumo",
  year: null,
  cover: null,
  organizations: [],
  document: narrative(),
  publishedAt: "2026-09-10T10:00:00Z",
  updatedAt: "2026-09-10T10:00:00Z",
  servingOrigin: "https://candidate.example",
};

test("route composition: public Case detail head keeps caseHead's canonical AND BreadcrumbList, plus the route stylesheet — no duplicate canonical", () => {
  const head = caseHead(routeCaseFixture, { staging: false, presentation: false });
  const composed = {
    ...head,
    links: [...head.links, { rel: "stylesheet", href: "/assets/editorial-document.css" }],
  };
  const canonicals = composed.links.filter((link) => link.rel === "canonical");
  assert.equal(canonicals.length, 1);
  assert.ok(canonicals[0]!.href.endsWith("/cases/seo"));
  assert.ok(composed.links.some((link) => link.rel === "stylesheet"));
  assert.ok(composed.meta.some((entry) => "script:ld+json" in entry));
});

test("route composition: presentation Case detail head keeps the stylesheet but never exposes a canonical or BreadcrumbList", () => {
  const head = caseHead(routeCaseFixture, { staging: false, presentation: true });
  const composed = {
    ...head,
    links: [...(head.links ?? []), { rel: "stylesheet", href: "/assets/editorial-document.css" }],
  };
  assert.equal(
    composed.links.some((link) => link.rel === "canonical"),
    false,
  );
  assert.ok(composed.links.some((link) => link.rel === "stylesheet"));
  assert.equal(composed.meta?.some((entry) => "script:ld+json" in entry) ?? false, false);
});

test("route composition: cases_.$slug.tsx source preserves caseHead's links additively, never replaces them outright", () => {
  const route = source("src/routes/cases_.$slug.tsx");
  assert.match(route, /links:\s*\[\.\.\.head\.links,\s*\{\s*rel:\s*"stylesheet"/);
  // Guards specifically against the fixed bug's exact shape reappearing:
  // a `links:` array literal built ONLY from a stylesheet entry, with no
  // spread of the builder's own links anywhere in the same head() body.
  assert.doesNotMatch(route, /links:\s*\[\{\s*rel:\s*"stylesheet",\s*href:\s*documentCss\s*\}\]/);
});

test("Cases archive SEO is honestly noindex in real production when zero Cases are currently public, mirroring Eventos", () => {
  const empty = caseArchiveHead({ staging: false, presentation: false }, false);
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
  const populated = caseArchiveHead({ staging: false, presentation: false }, true);
  assert.ok(
    populated.links.some((link) => link.rel === "canonical" && link.href.endsWith("/cases")),
  );
  // Staging isolation still forces noindex regardless of content (same rule
  // buildPageMeta already applies to every environment, not content-aware).
  const staging = caseArchiveHead({ staging: true, presentation: false }, true);
  assert.ok(
    staging.meta.some(
      (meta) => "name" in meta && meta.name === "robots" && meta.content === "noindex, nofollow",
    ),
  );
  // Presentation isolation still forces noindex regardless of content.
  const presentation = caseArchiveHead({ staging: false, presentation: true }, true);
  assert.equal(
    presentation.links.some((link) => link.rel === "canonical"),
    false,
  );
});

test("Case presentation shares native resolver and canonical document renderer", () => {
  const page = source("src/public-cases/CasePage.tsx");
  assert.match(page, /createNativeMediaResolver\(item\.servingOrigin\)/);
  assert.match(page, /<EditorialDocumentRenderer[\s\S]*document=\{item\.document\}/);
  assert.match(page, /organization\.publicPath/);
  assert.match(page, /item\.cover\.sourceDimensions\.width/);
});

// ---------------------------------------------------------------------------
// Home Case curation — Admin surface (persistence-layer behavior itself is
// covered exhaustively in tests/home-case-curation.test.ts). These tests
// exercise the same real authenticated-editorial-context/http-shaped path
// as every other admin Case operation above.
// ---------------------------------------------------------------------------

test("Admin Home Case curation read/write goes through the same authenticated editorial context as every other Case admin operation", async () => {
  const f = await fixture();
  try {
    const { org, draft } = await savedCase(f, "Case Curável");
    // listArticleCaseOptions (reused for the "eligible to add" list) also
    // requires the related Organization to be currently published, not
    // just the Case itself — publish it too, or the Case would never
    // appear as eligible regardless of curation logic.
    await f.services.organizations.publication.publish(
      org.contentId,
      org.version,
      "trusted",
      "2026-09-10T10:00:00Z",
    );
    assert.ok(
      value(await f.run(() => admin.publish({ id: draft.id, expectedVersion: draft.version }))).ok,
    );

    // Unauthenticated read is rejected the same way admin.preview is above.
    const unauthenticated = await runWithEditorialRuntimeEnv(
      { ...authEnv, EDITORIAL_DB: f.local.db },
      () => admin.homeCuration(),
      accessRequest(),
    );
    assert.ok(!unauthenticated.ok && unauthenticated.error.code === "authentication");

    // Authenticated read returns the current (empty) curation and lists the
    // published Case as eligible to add.
    const empty = value(await f.run(() => admin.homeCuration()));
    assert.equal(empty.version, 0);
    assert.deepEqual(empty.selected, []);
    assert.deepEqual(
      empty.eligible.map((item) => item.id),
      [draft.id],
    );

    // A client-supplied actor/timestamp cannot be smuggled in: the save
    // input schema is strict and has no actor/now field at all, exactly
    // like lifecycleInput's forgedActor case above.
    const forged = await f.run(() =>
      admin.saveHomeCuration({ items: [draft.id], expectedVersion: 0, actor: "browser" }),
    );
    assert.ok(!forged.ok && forged.error.code === "invalid");

    const saved = value(
      await f.run(() => admin.saveHomeCuration({ items: [draft.id], expectedVersion: 0 })),
    );
    assert.ok(saved.saved);
    assert.equal(saved.saved && saved.curation.version, 1);
    assert.deepEqual(saved.saved ? saved.curation.selected.map((item) => item.id) : [], [draft.id]);
    assert.deepEqual(saved.saved ? saved.curation.eligible : [], []);

    // The read reflects the just-saved selection.
    const after = value(await f.run(() => admin.homeCuration()));
    assert.deepEqual(
      after.selected.map((item) => item.id),
      [draft.id],
    );
  } finally {
    await f.local.close();
  }
});

test("Admin Home Case curation save rejects an unpublished Case and reports a stale-version conflict distinctly", async () => {
  const f = await fixture();
  try {
    const { draft: draftDraft } = await savedCase(f, "Case Rascunho");
    const unpublished = await f.run(() =>
      admin.saveHomeCuration({ items: [draftDraft.id], expectedVersion: 0 }),
    );
    assert.ok(unpublished.ok);
    assert.ok(!unpublished.ok || unpublished.data.saved === false);
    assert.ok(
      unpublished.ok &&
        unpublished.data.saved === false &&
        unpublished.data.reason === "ineligible",
    );

    const { draft } = await savedCase(f, "Case Publicado");
    assert.ok(
      value(await f.run(() => admin.publish({ id: draft.id, expectedVersion: draft.version }))).ok,
    );
    const first = value(
      await f.run(() => admin.saveHomeCuration({ items: [draft.id], expectedVersion: 0 })),
    );
    assert.ok(first.saved);

    // Stale expectedVersion is rejected distinctly from an ineligible Case.
    const stale = await f.run(() => admin.saveHomeCuration({ items: [], expectedVersion: 0 }));
    assert.ok(stale.ok);
    assert.ok(
      stale.ok &&
        stale.data.saved === false &&
        stale.data.reason === "conflict" &&
        stale.data.currentVersion === 1,
    );
  } finally {
    await f.local.close();
  }
});

test("Case with narrative and zero Organizations publishes with zero Organization references/snapshots and reads publicly with organizations: []", async () => {
  const f = await fixture();
  try {
    const title = "Case Sem Organização";
    const created = value(await f.run(() => admin.create({ title })));
    const saved = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: created.version,
          title,
          summary: "Resumo editorial",
          slug: created.slug,
          year: "2026",
          primaryOrganizationId: null,
          cover: null,
          document: narrative(),
          mediaReview: [],
        }),
      ),
    );
    assert.ok(saved.saved);
    if (!saved.saved) return;
    const draft = saved.draft;
    assert.deepEqual(draft.organizationRefs, []);
    assert.deepEqual(
      value(await f.run(() => admin.publish({ id: draft.id, expectedVersion: draft.version }))),
      { ok: true, changed: true },
    );
    const head = await f.services.cases.publication.get(draft.id);
    assert.ok(head);
    const revision = await f.services.cases.revisions.get(head.revisionId);
    assert.deepEqual(revision?.case.organizationRefs, []);
    assert.deepEqual(revision?.organizations, []);
    const publicItem = await f.publicRun(() => publicCase(draft.publicPath));
    assert.ok(publicItem);
    assert.deepEqual(publicItem?.organizations, []);
  } finally {
    await f.local.close();
  }
});

test("Case without narrative is still blocked even with zero Organizations, and the message no longer claims an Organization is mandatory", async () => {
  const f = await fixture();
  try {
    const title = "Case Sem Narrativa";
    const created = value(await f.run(() => admin.create({ title })));
    const saved = value(
      await f.run(() =>
        admin.save({
          id: created.id,
          expectedVersion: created.version,
          title,
          summary: "",
          slug: created.slug,
          year: "",
          primaryOrganizationId: null,
          cover: null,
          document: { version: 2, blocks: [] },
          mediaReview: [],
        }),
      ),
    );
    assert.ok(saved.saved);
    if (!saved.saved) return;
    const draft = saved.draft;
    const result = value(
      await f.run(() => admin.publish({ id: draft.id, expectedVersion: draft.version })),
    );
    assert.ok(!result.ok && result.reason === "blocked", JSON.stringify(result));
    if (result.ok) return;
    assert.doesNotMatch(result.message, /organiza/i);
  } finally {
    await f.local.close();
  }
});

test("Case with a valid Organization still publishes as before, preserving its immutable Organization snapshot", async () => {
  const f = await fixture();
  try {
    const { org, draft } = await savedCase(f, "Case Com Organização");
    assert.deepEqual(
      value(await f.run(() => admin.publish({ id: draft.id, expectedVersion: draft.version }))),
      { ok: true, changed: true },
    );
    const head = await f.services.cases.publication.get(draft.id);
    assert.ok(head);
    const revision = await f.services.cases.revisions.get(head.revisionId);
    assert.deepEqual(revision?.case.organizationRefs, [
      { organizationId: org.contentId, role: "operation-client" },
    ]);
    assert.equal(revision?.organizations[0]?.organizationId, org.contentId);
    assert.equal(revision?.organizations[0]?.displayName, org.metadata.name);
  } finally {
    await f.local.close();
  }
});

test("Case whose selected Organization is trashed after saving still cannot publish", async () => {
  const f = await fixture();
  try {
    const { org, draft } = await savedCase(f, "Case Organização Removida");
    assert.deepEqual(
      await f.services.trash.organizations.trash({
        contentId: org.contentId,
        expectedVersion: org.version,
        actor: actorId,
        now: "2026-09-10T12:00:00Z",
      }),
      { ok: true, changed: true },
    );
    const result = value(
      await f.run(() => admin.publish({ id: draft.id, expectedVersion: draft.version })),
    );
    assert.ok(!result.ok, JSON.stringify(result));
    assert.equal(await f.services.cases.publication.get(draft.id), null);
  } finally {
    await f.local.close();
  }
});

test("Case editor shows a distinct publish-without-organization warning only when the saved Case has no primary Organization", () => {
  const caseEditor = source("src/components/admin/CaseEditor.tsx");
  assert.match(caseEditor, /hasPrimaryOrganization/);
  assert.match(caseEditor, /publishWithoutOrganization/);
  assert.match(
    caseEditor,
    /saved\.organizationRefs\.some\(\s*\(item\) => item\.role === "operation-client",?\s*\)/,
  );
  assert.match(caseEditor, /Publicar sem organização relacionada\?/);
  assert.match(
    caseEditor,
    /Este case não possui uma organização principal vinculada\. Ele será publicado normalmente, mas ficará sem relação com uma organização no CMS\. Você poderá vincular uma organização depois e publicar uma atualização\./,
  );
  assert.match(caseEditor, /Publicar mesmo assim/);
  assert.match(caseEditor, />\s*Cancelar\s*</);
  // No checkbox and no persisted "warning accepted" flag.
  assert.doesNotMatch(caseEditor, /type="checkbox"/);
  assert.doesNotMatch(caseEditor, /warningAccepted|acknowledg/i);
});
