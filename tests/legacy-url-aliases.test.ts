/**
 * SEO Slice 4 — legacy URL migration foundation.
 *
 * Covers Part A (alias persistence, all 4 domains), Part B (alias/primary
 * resolution + one-hop), Part C (publication-safety gating) and Part D/E
 * (HTTP redirect wiring + collision safety in src/server.ts) — the last two
 * via source-text assertions on server.ts's dispatch ordering, since this
 * repo's plain Node test runner cannot import src/server.ts directly (it
 * pulls in "@tanstack/react-start/server-entry", real SSR machinery not
 * resolvable outside a real build — the same constraint already documented
 * in tests/home-abav-microfix.test.ts for .tsx route files).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import { runWithEditorialRuntimeEnv } from "../src/server/editorial/runtime/request-context.ts";
import {
  reserveCanonicalPath,
  reserveArticleLegacyAlias,
} from "../src/server/editorial/persistence/canonical-urls.ts";
import { createArticleDraft } from "../src/server/editorial/persistence/article-drafts.ts";
import { createArticleRevision } from "../src/server/editorial/persistence/article-revisions.ts";
import {
  publishProductionPackage,
  withdrawPublishedArticle,
} from "../src/server/editorial/persistence/publication.ts";
import { assessArticleProduction } from "../src/application/article-production.ts";
import type { ArticleDraftMetadata } from "../src/server/editorial/validation/draft.ts";
import type { ArticleRevisionContent } from "../src/content/domain/article-revision.ts";
import {
  createOrganizationDraft,
  publishOrganization,
  proposedOrganizationSlug,
  reserveOrganizationLegacyAlias,
} from "../src/server/editorial/persistence/organizations.ts";
import {
  createCaseDraft,
  publishCase,
  reserveCaseLegacyAlias,
} from "../src/server/editorial/persistence/cases.ts";
import {
  createEventDraft,
  publishEvent,
  reserveEventLegacyAlias,
} from "../src/server/editorial/persistence/events.ts";
import { resolveCanonicalPath } from "../src/server/editorial/canonical-resolution.ts";
import { resolveLegacyAliasRedirect } from "../src/server/editorial/legacy-redirect.ts";

const now = "2026-09-19T12:00:00Z";
const later = "2026-09-19T13:00:00Z";

let counter = 0;
function freshId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${++counter}`;
}

function metadata(overrides: Partial<ArticleDraftMetadata> = {}): ArticleDraftMetadata {
  return {
    title: "MM inicia parceria com fornecedora nacional",
    summary: "Resumo suficiente para SEO e revisão.",
    organizationRefs: [],
    caseIds: [],
    eventIds: [],
    taxonomyRefs: [],
    ...overrides,
  };
}
function document(text = "Corpo do artigo nativo."): EditorialDocument {
  return { version: 2, blocks: [{ type: "paragraph", content: [{ type: "text", text }] }] };
}

async function assessReady(
  content: ArticleRevisionContent,
  canonicalPath: string,
  authorizedAt: string,
) {
  const article = {
    ...content.article,
    revision: {
      ...content.article.revision,
      authorization: {
        ...content.article.revision.identity,
        approvedAt: authorizedAt,
        publishAt: authorizedAt,
      },
    },
  };
  const input = {
    article,
    body: content.body,
    binding: content.binding,
    snapshot: { articles: [article], organizations: [], cases: [], events: [], terms: [] },
  };
  const options = {
    now: later,
    publicUrl: {
      state: "resolved" as const,
      assemblyId: content.assemblyId,
      canonicalPath,
      disposition: "new-path" as const,
    },
    seoEvidence: { assemblyId: content.assemblyId, datePublished: authorizedAt },
  };
  return assessArticleProduction(input, options);
}

/** Publishes a real Article end-to-end (draft -> revision -> READY -> publish),
 * exactly like tests/editorial-persistence.test.ts's own D18-D19 case — this
 * file never bypasses the real production-readiness boundary. */
async function publishedArticle(db: D1Database, canonicalPath: string) {
  const contentId = freshId("article");
  const revisionId = freshId("revision");
  const draft = await createArticleDraft(db, {
    contentId,
    kind: "release",
    metadata: metadata(),
    document: document(),
    now,
  });
  const revision = await createArticleRevision(db, {
    contentId,
    revisionId,
    kind: draft.kind,
    metadata: draft.metadata,
    document: draft.document,
    now: later,
  });
  const readyResult = await assessReady(revision, canonicalPath, later);
  assert.equal(readyResult.state, "READY");
  const outcome = await publishProductionPackage(db, contentId, readyResult, "editor-1", later);
  assert.equal(outcome.ok, true);
  return contentId;
}

async function publishedOrganization(db: D1Database, slug: string) {
  const contentId = freshId("org");
  const name = `Organização ${slug}`;
  const draft = await createOrganizationDraft(db, {
    contentId,
    metadata: {
      name,
      slug: proposedOrganizationSlug(slug),
      mmRelationship: { status: "unclassified" },
    },
    now,
  });
  const outcome = await publishOrganization(db, contentId, draft.version, "editor-1", later);
  assert.deepEqual(outcome, { ok: true, changed: true });
  return contentId;
}

async function publishedCase(db: D1Database, slug: string) {
  const contentId = freshId("case");
  const clientId = await publishedOrganization(db, `cliente-do-${slug}`);
  const draft = await createCaseDraft(db, {
    contentId,
    metadata: {
      title: `Case ${slug}`,
      slug,
      organizationRefs: [{ organizationId: clientId, role: "operation-client" }],
      eventIds: [],
    },
    document: document("Narrativa substantiva do case, com detalhes suficientes."),
    now,
  });
  const outcome = await publishCase(db, contentId, draft.version, "editor-1", later);
  assert.deepEqual(outcome, { ok: true, changed: true });
  return contentId;
}

async function publishedEvent(db: D1Database, slug: string) {
  const contentId = freshId("event");
  const draft = await createEventDraft(db, {
    contentId,
    metadata: {
      title: `Evento ${slug}`,
      slug,
      occurrence: { precision: "year" as const, start: "2026" },
      organizationRefs: [],
    },
    document: document(),
    now,
  });
  const outcome = await publishEvent(db, contentId, draft.version, "editor-1", later);
  assert.deepEqual(outcome, { ok: true, changed: true });
  return contentId;
}

/** Mirrors src/server.ts's own runWithEditorialRuntimeEnv(env, fn, request)
 * call so resolveLegacyAliasRedirect/publicX() see exactly the ambient
 * context they'd see in the real request-dispatch seam. `method` defaults
 * to GET; resolveLegacyAliasRedirect itself never reads request.method (the
 * method gate lives only in server.ts's dispatch), so passing HEAD here
 * exercises the exact same ambient ecosystem a real HEAD request would. */
function withRequest<T>(
  db: D1Database,
  pathname: string,
  fn: () => Promise<T>,
  method: string = "GET",
): Promise<T> {
  const req = new Request(`https://mm.example${pathname}`, { method });
  return runWithEditorialRuntimeEnv({ EDITORIAL_DB: db }, fn, req);
}

// ======================= A. ALIAS PERSISTENCE =======================

test("A1. registering a legacy alias for an Article with a primary path succeeds and is idempotent on repeat", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("article");
    await ctx.db
      .prepare("INSERT INTO articles (content_id, kind, created_at) VALUES (?, 'release', ?)")
      .bind(contentId, now)
      .run();
    await reserveCanonicalPath(ctx.db, contentId, "/releases/parceria-nacional", now);

    const first = await reserveArticleLegacyAlias(ctx.db, contentId, "/mm-comunica-parceria", now);
    assert.deepEqual(first, { ok: true, canonicalPath: "/mm-comunica-parceria" });
    const second = await reserveArticleLegacyAlias(
      ctx.db,
      contentId,
      "/mm-comunica-parceria",
      later,
    );
    assert.deepEqual(second, { ok: true, canonicalPath: "/mm-comunica-parceria" });

    const rows = await ctx.db
      .prepare("SELECT is_primary FROM canonical_urls WHERE canonical_path = ?")
      .bind("/mm-comunica-parceria")
      .first<{ is_primary: number }>();
    assert.equal(rows?.is_primary, 0);
    const primaryStillOwns = await ctx.db
      .prepare("SELECT content_id, is_primary FROM canonical_urls WHERE canonical_path = ?")
      .bind("/releases/parceria-nacional")
      .first<{ content_id: string; is_primary: number }>();
    assert.equal(primaryStillOwns?.content_id, contentId);
    assert.equal(primaryStillOwns?.is_primary, 1);
  } finally {
    await ctx.close();
  }
});

test("A2. registering a legacy alias for a path already owned by a DIFFERENT article is rejected as a conflict", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const ownerA = freshId("article");
    const ownerB = freshId("article");
    for (const id of [ownerA, ownerB])
      await ctx.db
        .prepare("INSERT INTO articles (content_id, kind, created_at) VALUES (?, 'release', ?)")
        .bind(id, now)
        .run();
    await reserveCanonicalPath(ctx.db, ownerA, "/releases/artigo-a", now);
    await reserveCanonicalPath(ctx.db, ownerB, "/releases/artigo-b", now);
    await reserveArticleLegacyAlias(ctx.db, ownerA, "/velho-caminho", now);

    const result = await reserveArticleLegacyAlias(ctx.db, ownerB, "/velho-caminho", later);
    assert.deepEqual(result, { ok: false, reason: "conflict", ownedBy: ownerA });
  } finally {
    await ctx.close();
  }
});

test("A3. reserveOrganizationLegacyAlias rejects an unsafe path (query string) before touching the database", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("org");
    await ctx.db
      .prepare("INSERT INTO organizations (content_id, created_at) VALUES (?, ?)")
      .bind(contentId, now)
      .run();
    await assert.rejects(() =>
      reserveOrganizationLegacyAlias(ctx.db, contentId, "/clientes/antigo?ref=old", now),
    );
    const rows = await ctx.db
      .prepare("SELECT COUNT(*) as n FROM organization_canonical_urls WHERE content_id = ?")
      .bind(contentId)
      .first<{ n: number }>();
    assert.equal(rows?.n, 0);
  } finally {
    await ctx.close();
  }
});

test("A4. reserveCaseLegacyAlias refuses to register an alias before the Case has a primary canonical path", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("case");
    await ctx.db
      .prepare("INSERT INTO cases (content_id, created_at) VALUES (?, ?)")
      .bind(contentId, now)
      .run();
    const result = await reserveCaseLegacyAlias(ctx.db, contentId, "/case-antigo", now);
    assert.deepEqual(result, { ok: false, reason: "no-primary" });
  } finally {
    await ctx.close();
  }
});

test("A5. a legacy alias path already used as an ORGANIZATION's primary path cannot be stolen by an Article alias (cross-table collision)", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const orgId = await publishedOrganization(ctx.db, "concorrente");
    const articleId = freshId("article");
    await ctx.db
      .prepare("INSERT INTO articles (content_id, kind, created_at) VALUES (?, 'release', ?)")
      .bind(articleId, now)
      .run();
    await reserveCanonicalPath(ctx.db, articleId, "/releases/outro-artigo", now);

    const result = await reserveArticleLegacyAlias(
      ctx.db,
      articleId,
      "/clientes/concorrente",
      later,
    );
    assert.deepEqual(result, { ok: false, reason: "conflict", ownedBy: orgId });
  } finally {
    await ctx.close();
  }
});

// ======================= B. ALIAS RESOLUTION =======================

test("B6. a primary path resolves as kind 'primary', never 'alias' — content_id alone would lose this distinction", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = await publishedOrganization(ctx.db, "primaria");
    const match = await resolveCanonicalPath(ctx.db, "/clientes/primaria");
    assert.deepEqual(match, {
      kind: "primary",
      domain: "organization",
      contentId,
      canonicalPath: "/clientes/primaria",
    });
  } finally {
    await ctx.close();
  }
});

test("B7. a registered alias resolves as kind 'alias' with the CURRENT primary path attached", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = await publishedCase(ctx.db, "case-atual");
    await reserveCaseLegacyAlias(ctx.db, contentId, "/antigo/case-atual", now);
    const match = await resolveCanonicalPath(ctx.db, "/antigo/case-atual");
    assert.deepEqual(match, {
      kind: "alias",
      domain: "case",
      contentId,
      primaryPath: "/cases/case-atual",
    });
  } finally {
    await ctx.close();
  }
});

test("B8. two distinct aliases for the same content both resolve directly to the current primary — never alias-to-alias", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = await publishedEvent(ctx.db, "evento-unificado");
    await reserveEventLegacyAlias(ctx.db, contentId, "/velho-evento-1", now);
    await reserveEventLegacyAlias(ctx.db, contentId, "/velho-evento-2", now);
    const first = await resolveCanonicalPath(ctx.db, "/velho-evento-1");
    const second = await resolveCanonicalPath(ctx.db, "/velho-evento-2");
    assert.equal(first.kind, "alias");
    assert.equal(second.kind, "alias");
    if (first.kind === "alias" && second.kind === "alias") {
      assert.equal(first.primaryPath, "/eventos/evento-unificado");
      assert.equal(second.primaryPath, "/eventos/evento-unificado");
    }
  } finally {
    await ctx.close();
  }
});

test("B9. a completely unknown path matches no table and resolves as 'none'", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const match = await resolveCanonicalPath(ctx.db, "/nunca-existiu");
    assert.deepEqual(match, { kind: "none" });
  } finally {
    await ctx.close();
  }
});

// ================ C/D. REDIRECT RESOLUTION (publication-safety) ================

test("C10. resolveLegacyAliasRedirect returns the primary path for an alias of a genuinely PUBLISHED Article", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = await publishedArticle(ctx.db, "/releases/parceria-publica");
    await reserveArticleLegacyAlias(ctx.db, contentId, "/2019/parceria-antiga", now);
    const target = await withRequest(ctx.db, "/2019/parceria-antiga", () =>
      resolveLegacyAliasRedirect("/2019/parceria-antiga"),
    );
    assert.equal(target, "/releases/parceria-publica");
  } finally {
    await ctx.close();
  }
});

test("C11. resolveLegacyAliasRedirect returns null for a path that IS the primary — a primary must never redirect to itself", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    await publishedArticle(ctx.db, "/releases/eu-mesmo");
    const target = await withRequest(ctx.db, "/releases/eu-mesmo", () =>
      resolveLegacyAliasRedirect("/releases/eu-mesmo"),
    );
    assert.equal(target, null);
  } finally {
    await ctx.close();
  }
});

test("C12. resolveLegacyAliasRedirect returns null for a path with no match anywhere", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const target = await withRequest(ctx.db, "/isso-nao-existe", () =>
      resolveLegacyAliasRedirect("/isso-nao-existe"),
    );
    assert.equal(target, null);
  } finally {
    await ctx.close();
  }
});

test("C13. resolveLegacyAliasRedirect resolves a published Organization alias through the domain-specific PUBLIC_LOOKUP entry", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = await publishedOrganization(ctx.db, "org-publica");
    await reserveOrganizationLegacyAlias(ctx.db, contentId, "/parceiros/org-publica", now);
    const target = await withRequest(ctx.db, "/parceiros/org-publica", () =>
      resolveLegacyAliasRedirect("/parceiros/org-publica"),
    );
    assert.equal(target, "/clientes/org-publica");
  } finally {
    await ctx.close();
  }
});

test("D14/D15/D16. src/server.ts wires the alias redirect only after all special endpoints, gated to GET/HEAD + 404, as a 301 with preserved query string", () => {
  const source = readFileSync(new URL("../src/server.ts", import.meta.url), "utf8");
  const specialEndpointIndex = source.indexOf(
    "mediaDeliveryEndpoint ||\n            sitemapEndpoint;",
  );
  const redirectBranchIndex = source.indexOf("resolveLegacyAliasRedirect");
  assert.ok(specialEndpointIndex > -1, "isSpecialEndpoint list not found");
  assert.ok(
    redirectBranchIndex > specialEndpointIndex,
    "redirect branch must come after isSpecialEndpoint",
  );
  assert.match(
    source,
    /isRedirectEligibleMethod\s*=\s*request\.method\s*===\s*"GET"\s*\|\|\s*request\.method\s*===\s*"HEAD"/,
  );
  assert.match(
    source,
    /!isSpecialEndpoint\s*&&\s*isRedirectEligibleMethod\s*&&\s*result\.status\s*===\s*404/,
  );
  assert.match(source, /status:\s*301/);
  assert.match(source, /Location:\s*`\$\{target\}\$\{search\}`/);
  assert.match(source, /"Cache-Control":\s*"no-store"/);
  for (const flag of [
    "adminPage",
    "publicEndpoint",
    "publicOrganizationsEndpoint",
    "publicCasesEndpoint",
    "publicEventsEndpoint",
    "publicHomeEndpoint",
    "mediaUploadEndpoint",
    "mediaDeliveryEndpoint",
    "sitemapEndpoint",
  ]) {
    const flagUsage = new RegExp(`isSpecialEndpoint =[\\s\\S]{0,400}${flag}`);
    assert.match(source, flagUsage, `${flag} must be excluded from alias-fallback eligibility`);
  }
});

// ================ D-HEAD. HEAD SUPPORT FOR ALIAS REDIRECTS ================

test("D-HEAD-1/2/3. a published alias redirects identically via GET and HEAD (same target)", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = await publishedArticle(ctx.db, "/releases/parceria-head");
    await reserveArticleLegacyAlias(ctx.db, contentId, "/velho-head", now);

    const viaGet = await withRequest(
      ctx.db,
      "/velho-head",
      () => resolveLegacyAliasRedirect("/velho-head"),
      "GET",
    );
    const viaHead = await withRequest(
      ctx.db,
      "/velho-head",
      () => resolveLegacyAliasRedirect("/velho-head"),
      "HEAD",
    );
    assert.equal(viaGet, "/releases/parceria-head");
    assert.equal(viaHead, "/releases/parceria-head");
    assert.equal(viaGet, viaHead);
  } finally {
    await ctx.close();
  }
});

test("D-HEAD-4. query-string preservation for HEAD is handled by server.ts using the same `${target}${search}` template as GET, not a method-specific branch", () => {
  const source = readFileSync(new URL("../src/server.ts", import.meta.url), "utf8");
  const redirectBlock = source.slice(
    source.indexOf("isRedirectEligibleMethod"),
    source.indexOf("const editorialPage"),
  );
  // Exactly one Location-building call site inside the whole branch — GET
  // and HEAD share it verbatim, so query-string handling can never diverge
  // between the two methods.
  const locationOccurrences = redirectBlock.match(/Location:\s*`\$\{target\}\$\{search\}`/g) ?? [];
  assert.equal(locationOccurrences.length, 1);
});

test("D-HEAD-5. an unknown path resolves to no redirect target regardless of method (GET or HEAD)", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const viaHead = await withRequest(
      ctx.db,
      "/isso-nao-existe-head",
      () => resolveLegacyAliasRedirect("/isso-nao-existe-head"),
      "HEAD",
    );
    assert.equal(viaHead, null);
  } finally {
    await ctx.close();
  }
});

test("D-HEAD-6. a withdrawn Article's alias does not redirect via HEAD either", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = await publishedArticle(ctx.db, "/releases/sera-retirado-head");
    await reserveArticleLegacyAlias(ctx.db, contentId, "/velho-retirado-head", now);
    await withdrawPublishedArticle(ctx.db, contentId, "editor-1", later);

    const viaHead = await withRequest(
      ctx.db,
      "/velho-retirado-head",
      () => resolveLegacyAliasRedirect("/velho-retirado-head"),
      "HEAD",
    );
    assert.equal(viaHead, null);
  } finally {
    await ctx.close();
  }
});

// ================ C. PUBLICATION LIFECYCLE GATING ================

test("C17. a DRAFT-only Article's alias never redirects — the article was never published", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = freshId("article");
    await ctx.db
      .prepare("INSERT INTO articles (content_id, kind, created_at) VALUES (?, 'release', ?)")
      .bind(contentId, now)
      .run();
    await reserveCanonicalPath(ctx.db, contentId, "/releases/nunca-publicado", now);
    await reserveArticleLegacyAlias(ctx.db, contentId, "/velho-rascunho", now);

    const target = await withRequest(ctx.db, "/velho-rascunho", () =>
      resolveLegacyAliasRedirect("/velho-rascunho"),
    );
    assert.equal(target, null);
  } finally {
    await ctx.close();
  }
});

test("C18. a WITHDRAWN Article's alias stops redirecting once withdrawn", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = await publishedArticle(ctx.db, "/releases/sera-retirado");
    await reserveArticleLegacyAlias(ctx.db, contentId, "/velho-retirado", now);

    const beforeWithdraw = await withRequest(ctx.db, "/velho-retirado", () =>
      resolveLegacyAliasRedirect("/velho-retirado"),
    );
    assert.equal(beforeWithdraw, "/releases/sera-retirado");

    await withdrawPublishedArticle(ctx.db, contentId, "editor-1", later);
    const afterWithdraw = await withRequest(ctx.db, "/velho-retirado", () =>
      resolveLegacyAliasRedirect("/velho-retirado"),
    );
    assert.equal(afterWithdraw, null);
  } finally {
    await ctx.close();
  }
});

test("C19. an alias whose primary canonical row no longer exists never redirects (orphaned alias)", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = await publishedCase(ctx.db, "sera-removido");
    await reserveCaseLegacyAlias(ctx.db, contentId, "/velho-removido", now);
    // Simulates the primary row disappearing later (e.g. a future permanent
    // delete of the Case) without touching the alias row itself.
    await ctx.db
      .prepare("DELETE FROM case_canonical_urls WHERE canonical_path = ? AND is_primary = 1")
      .bind("/cases/sera-removido")
      .run();

    const match = await resolveCanonicalPath(ctx.db, "/velho-removido");
    assert.deepEqual(match, { kind: "none" });
    const target = await withRequest(ctx.db, "/velho-removido", () =>
      resolveLegacyAliasRedirect("/velho-removido"),
    );
    assert.equal(target, null);
  } finally {
    await ctx.close();
  }
});

test("C20. a published Event's alias redirects correctly (fourth domain, proving PUBLIC_LOOKUP covers all four)", async () => {
  const ctx = await withEphemeralLocalD1();
  try {
    const contentId = await publishedEvent(ctx.db, "evento-publico");
    await reserveEventLegacyAlias(ctx.db, contentId, "/velho-evento-publico", now);
    const target = await withRequest(ctx.db, "/velho-evento-publico", () =>
      resolveLegacyAliasRedirect("/velho-evento-publico"),
    );
    assert.equal(target, "/eventos/evento-publico");
  } finally {
    await ctx.close();
  }
});
