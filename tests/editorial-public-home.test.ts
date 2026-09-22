import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { PublicArticleItem } from "../src/public-editorial/contracts.ts";
import { composePublicHome, recoverPublicHome } from "../src/public-home/compose.ts";
import {
  EMPTY_PUBLIC_HOME_PROJECTION,
  HOME_ARTICLES_LIMIT,
  HOME_CASES_LIMIT,
  HOME_CURRENT_ORGANIZATIONS_LIMIT,
} from "../src/public-home/contracts.ts";
import { publicHome, publicHomeResponse } from "../src/server/editorial/public-home.ts";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";

const now = "2026-09-11T12:00:00Z";
const narrative = (text = "Narrativa pública imutável.") => ({
  version: 2 as const,
  blocks: [{ type: "paragraph" as const, content: [{ type: "text" as const, text }] }],
});

async function fixture() {
  const local = await withEphemeralLocalD1();
  const services = createEditorialServices(local.db);
  return {
    local,
    services,
    publicRun: <T>(operation: () => T, db: D1Database = local.db) =>
      runWithEditorialRuntimeEnv(
        { EDITORIAL_DB: db },
        operation,
        new Request("https://site.example/"),
      ),
  };
}

async function organization(
  f: Awaited<ReturnType<typeof fixture>>,
  id: string,
  status: "current" | "historical" | "unclassified",
  publish = true,
) {
  const mmRelationship =
    status === "unclassified"
      ? ({ status } as const)
      : ({ status, source: { system: "native" as const } } as const);
  const draft = await f.services.organizations.drafts.create({
    contentId: id,
    metadata: { name: id, slug: id, mmRelationship },
    now,
  });
  if (publish)
    assert.deepEqual(
      await f.services.organizations.publication.publish(id, draft.version, "trusted", now),
      { ok: true, changed: true },
    );
  return draft;
}

async function publishedCase(
  f: Awaited<ReturnType<typeof fixture>>,
  id: string,
  organizationId: string,
) {
  const draft = await f.services.cases.drafts.create({
    contentId: id,
    metadata: {
      title: id,
      summary: `Resumo de ${id}`,
      slug: id,
      year: "2026",
      organizationRefs: [{ organizationId, role: "operation-client" }],
      eventIds: [],
    },
    document: narrative(),
    now,
  });
  assert.deepEqual(await f.services.cases.publication.publish(id, draft.version, "trusted", now), {
    ok: true,
    changed: true,
  });
  return draft;
}

async function article(
  f: Awaited<ReturnType<typeof fixture>>,
  id: string,
  kind: "release" | "editorial",
  publish = true,
) {
  const draft = await f.services.drafts.create({
    contentId: id,
    kind,
    metadata: {
      title: id,
      summary: `Resumo de ${id}`,
      organizationRefs: [],
      caseIds: [],
      eventIds: [],
      taxonomyRefs: [],
    },
    document: narrative(),
    now,
  });
  if (publish)
    assert.deepEqual(await f.services.lifecycle.publish(id, draft.version, "trusted", now), {
      ok: true,
      changed: true,
    });
  return draft;
}

test("Home public projection uses immutable heads and excludes non-current, draft and withdrawn records", async () => {
  const f = await fixture();
  try {
    const current = await organization(f, "org-current", "current");
    await organization(f, "org-historical", "historical");
    await organization(f, "org-draft", "current", false);
    const withdrawnOrganization = await organization(f, "org-withdrawn", "current");
    await f.services.organizations.publication.withdraw(
      withdrawnOrganization.contentId,
      withdrawnOrganization.version,
      "trusted",
      now,
    );

    const liveCase = await publishedCase(f, "case-live", current.contentId);
    // "Published" and "selected for Home" are separate concepts now — a
    // Case only reaches home.cases once explicitly curated.
    assert.ok(
      (
        await f.services.cases.homeCuration.save({
          items: [liveCase.contentId],
          expectedVersion: 0,
          actor: "trusted",
          now,
        })
      ).ok,
    );
    const withdrawnCase = await publishedCase(f, "case-withdrawn", current.contentId);
    await f.services.cases.publication.withdraw(
      withdrawnCase.contentId,
      withdrawnCase.version,
      "trusted",
      now,
    );
    await f.services.cases.drafts.create({
      contentId: "case-draft",
      metadata: {
        title: "case-draft",
        slug: "case-draft",
        organizationRefs: [{ organizationId: current.contentId, role: "operation-client" }],
        eventIds: [],
      },
      document: narrative(),
      now,
    });

    const liveArticle = await article(f, "article-live", "release");
    await article(f, "article-live-blog", "editorial");
    await article(f, "article-draft", "editorial", false);
    const withdrawnArticle = await article(f, "article-withdrawn", "editorial");
    await f.services.lifecycle.withdraw(
      withdrawnArticle.contentId,
      withdrawnArticle.version,
      "trusted",
      now,
    );

    const changedOrganization = await f.services.organizations.drafts.save({
      contentId: current.contentId,
      expectedVersion: current.version,
      metadata: {
        ...current.metadata,
        name: "Nome privado não publicado",
        mmRelationship: { status: "historical", source: { system: "native" } },
      },
      confirmations: [],
      now,
    });
    assert.ok(changedOrganization.ok);
    const changedCase = await f.services.cases.drafts.save({
      contentId: liveCase.contentId,
      expectedVersion: liveCase.version,
      metadata: { ...liveCase.metadata, title: "Case privado não publicado" },
      document: narrative("Mudança privada."),
      confirmations: [],
      now,
    });
    assert.ok(changedCase.ok);
    const changedArticle = await f.services.drafts.save({
      contentId: liveArticle.contentId,
      expectedVersion: liveArticle.version,
      metadata: { ...liveArticle.metadata, title: "Artigo privado não publicado" },
      document: narrative("Mudança privada."),
      now,
    });
    assert.ok(changedArticle.ok);

    const home = await f.publicRun(() => publicHome());
    assert.deepEqual(
      home.currentOrganizations.map((item) => item.name),
      ["org-current"],
    );
    assert.deepEqual(
      home.cases.map((item) => item.title),
      ["case-live"],
    );
    assert.deepEqual(
      home.articles.map((item) => item.title),
      ["article-live-blog", "article-live"],
    );
    assert.equal(home.articles[0]?.href, "/blog/article-live-blog");
    assert.equal(home.articles[0]?.linkable, true);
  } finally {
    await f.local.close();
  }
});

test("Home lifecycle follows each current publication head across withdrawal and republication", async () => {
  const f = await fixture();
  try {
    const org = await organization(f, "org-cycle", "current");
    const caseDraft = await publishedCase(f, "case-cycle", org.contentId);
    assert.ok(
      (
        await f.services.cases.homeCuration.save({
          items: [caseDraft.contentId],
          expectedVersion: 0,
          actor: "trusted",
          now,
        })
      ).ok,
    );
    const articleDraft = await article(f, "article-cycle", "editorial");
    assert.deepEqual(
      (await f.publicRun(() => publicHome())).articles.map((item) => item.title),
      ["article-cycle"],
    );
    await f.services.organizations.publication.withdraw(org.contentId, org.version, "trusted", now);
    await f.services.cases.publication.withdraw(
      caseDraft.contentId,
      caseDraft.version,
      "trusted",
      now,
    );
    await f.services.lifecycle.withdraw(
      articleDraft.contentId,
      articleDraft.version,
      "trusted",
      now,
    );
    const withdrawn = await f.publicRun(() => publicHome());
    assert.deepEqual(withdrawn.currentOrganizations, []);
    assert.deepEqual(withdrawn.cases, []);
    assert.deepEqual(withdrawn.articles, []);

    await f.services.organizations.publication.publish(org.contentId, org.version, "trusted", now);
    await f.services.cases.publication.publish(
      caseDraft.contentId,
      caseDraft.version,
      "trusted",
      now,
    );
    await f.services.lifecycle.publish(
      articleDraft.contentId,
      articleDraft.version,
      "trusted",
      now,
    );
    const republished = await f.publicRun(() => publicHome());
    assert.deepEqual(
      republished.currentOrganizations.map((item) => item.name),
      ["org-cycle"],
    );
    assert.deepEqual(
      republished.cases.map((item) => item.title),
      ["case-cycle"],
    );
    assert.deepEqual(
      republished.articles.map((item) => item.title),
      ["article-cycle"],
    );
  } finally {
    await f.local.close();
  }
});

function publicArticle(path: string, updatedAt: string, kind: "release" | "editorial" = "release") {
  return {
    path,
    kind,
    title: path,
    summary: "Resumo",
    publishedAt: updatedAt,
    updatedAt,
    editorialDate: null,
    servingOrigin: "https://site.example",
  } satisfies PublicArticleItem;
}

test("Home composition has explicit small limits and caps articles to HOME_ARTICLES_LIMIT (3), preserving caller order", () => {
  const organizations = Array.from(
    { length: HOME_CURRENT_ORGANIZATIONS_LIMIT + 5 },
    (_, index) => ({
      path: `/clientes/org-${index}`,
      name: `Org ${index}`,
      summary: null,
      sector: null,
      mmRelationship: { status: "current" as const, source: { system: "native" as const } },
      logo: null,
      highlights: null,
      publishedAt: now,
      updatedAt: now,
    }),
  );
  const cases = Array.from({ length: HOME_CASES_LIMIT + 5 }, (_, index) => ({
    path: `/cases/case-${index}`,
    title: `Case ${index}`,
    summary: null,
    year: null,
    cover: null,
    organizations: [],
    publishedAt: now,
    updatedAt: now,
  }));
  const dates = ["2026-09-01T00:00:00Z", "2026-09-04T00:00:00Z", "2026-09-03T00:00:00Z"];
  // Four candidate articles, one more than HOME_ARTICLES_LIMIT: proves the
  // limit genuinely caps the output rather than merely happening to match
  // a smaller input. composePublicHome never reorders — the D1-authoritative
  // newest-first order is the caller's job (see listRecentPublicArticles's
  // own ORDER BY and the dedicated ordering test below); this only proves
  // the slice itself is a straight prefix of whatever order it receives.
  assert.equal(HOME_ARTICLES_LIMIT, 3);
  const home = composePublicHome({
    organizations,
    cases,
    articles: [
      publicArticle("/blog/a", "2026-09-04T00:00:00Z", "editorial"),
      ...dates.map((date, index) => publicArticle(`/releases/r-${index}`, date)),
    ],
  });
  assert.equal(home.currentOrganizations.length, HOME_CURRENT_ORGANIZATIONS_LIMIT);
  assert.equal(home.cases.length, HOME_CASES_LIMIT);
  assert.equal(home.articles.length, HOME_ARTICLES_LIMIT);
  assert.deepEqual(
    home.articles.map((item) => item.href),
    ["/blog/a", "/releases/r-0", "/releases/r-1"],
  );
});

test("Home public composition is fixed-query and configured failures remain distinguishable from absent D1", async () => {
  const f = await fixture();
  try {
    await organization(f, "org-query", "current");
    const original = f.local.db;
    let statements = 0;
    const counted = new Proxy(original, {
      get(target, property, receiver) {
        if (property === "prepare")
          return (...args: Parameters<D1Database["prepare"]>) => {
            statements += 1;
            return target.prepare(...args);
          };
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    assert.equal((await f.publicRun(() => publicHome(), counted)).currentOrganizations.length, 1);
    assert.equal(statements, 6);

    assert.deepEqual(
      await runWithEditorialRuntimeEnv(
        {},
        () => publicHome(),
        new Request("https://site.example/"),
      ),
      EMPTY_PUBLIC_HOME_PROJECTION,
    );
    const failing = new Proxy(original, {
      get(target, property, receiver) {
        if (property === "prepare")
          return () => {
            throw new Error("configured D1 unavailable");
          };
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    await assert.rejects(
      () => f.publicRun(() => publicHome(), failing),
      /configured D1 unavailable/,
    );
    assert.deepEqual(await recoverPublicHome(() => f.publicRun(() => publicHome(), failing)), {
      available: false,
      projection: EMPTY_PUBLIC_HOME_PROJECTION,
    });
    const response = await f.publicRun(
      () => publicHomeResponse(new Request("https://site.example/api/public-home")),
      failing,
    );
    assert.equal(response.status, 503);
  } finally {
    await f.local.close();
  }
});

test("publicHome's article ordering is driven by real publish-event recency, not creation/content-id/title order", async () => {
  const f = await fixture();
  try {
    // Five Articles published in this exact sequence: a, b, c, d, e. Every
    // one of these calls shares the same fixed `now` timestamp on purpose
    // (the same pattern every other test in this file already uses) — if
    // ordering were driven by wall-clock time it would be ambiguous/tied
    // here; it isn't, because the real mechanism is publication_events'
    // AUTOINCREMENT id (causal, insertion-ordered), never occurred_at.
    await article(f, "article-a", "editorial");
    const b = await article(f, "article-b", "release");
    await article(f, "article-c", "editorial");
    await article(f, "article-d", "release");
    await article(f, "article-e", "editorial");

    const initial = await f.publicRun(() => publicHome());
    assert.deepEqual(
      initial.articles.map((item) => item.title),
      ["article-e", "article-d", "article-c"],
    );

    // Withdraw and republish "article-b" — the SECOND article ever
    // published, oldest of the current top-3 group's neighbors, not the
    // newest by content-id/title. Only a real event-recency ordering (not
    // title, not content_id, not creation order) explains it jumping back
    // to first place here.
    await f.services.lifecycle.withdraw(b.contentId, b.version, "trusted", now);
    await f.services.lifecycle.publish(b.contentId, b.version, "trusted", now);

    const afterRepublish = await f.publicRun(() => publicHome());
    assert.deepEqual(
      afterRepublish.articles.map((item) => item.title),
      ["article-b", "article-e", "article-d"],
    );
    assert.equal(afterRepublish.articles.length, HOME_ARTICLES_LIMIT);
  } finally {
    await f.local.close();
  }

  const publicHomeSource = readFileSync(
    new URL("../src/server/editorial/public-home.ts", import.meta.url),
    "utf8",
  );
  assert.match(publicHomeSource, /listRecent\(HOME_ARTICLES_LIMIT\)/);
});

test("Home never treats dev/presentation Article fixtures (e.g. the ZF/Foton entries) as public authorization", async () => {
  const { presentationPosts } = await import("../src/cms/mock/presentation-posts.ts");
  const fixtureTitles = new Set(presentationPosts.map((post) => post.title));
  assert.ok(fixtureTitles.size > 0);

  const f = await fixture();
  try {
    await article(f, "article-real", "editorial");
    const home = await f.publicRun(() => publicHome());
    assert.deepEqual(
      home.articles.map((item) => item.title),
      ["article-real"],
    );
    assert.ok(home.articles.every((item) => !fixtureTitles.has(item.title)));
  } finally {
    await f.local.close();
  }

  // Structural guarantee, not just the one behavioral assertion above: the
  // server-side Home composition never imports the fixture/mock CMS layer
  // at all, so no dev/presentation Article fixture (ZF/Foton included, nor
  // any isSampleContent dev fixture from the same cms/mock tree) can reach
  // "Em circulação" regardless of environment or gating flags.
  const publicHomeSource = readFileSync(
    new URL("../src/server/editorial/public-home.ts", import.meta.url),
    "utf8",
  );
  const composeSource = readFileSync(
    new URL("../src/public-home/compose.ts", import.meta.url),
    "utf8",
  );
  // Real imports/calls only — not prose: both files' own comments name
  // home-stream.ts/presentation-posts.ts/mergeHomeEditorialStream to
  // explain what was intentionally removed and why, so a bare keyword
  // search would false-positive on that documentation.
  assert.doesNotMatch(publicHomeSource, /from ["'][^"']*home-stream/);
  assert.doesNotMatch(publicHomeSource, /from ["'][^"']*presentation-posts/);
  assert.doesNotMatch(composeSource, /from ["'][^"']*home-stream/);
  assert.doesNotMatch(composeSource, /from ["'][^"']*presentation-posts/);
  assert.doesNotMatch(composeSource, /mergeHomeEditorialStream\(/);
  assert.doesNotMatch(composeSource, /export function mergeHomeEditorialStream/);
});

test("Home commercial components expose canonical links, omit empty proof and preserve static-shell recovery", () => {
  const homeRoute = readFileSync(new URL("../src/routes/index.tsx", import.meta.url), "utf8");
  const server = readFileSync(new URL("../src/server.ts", import.meta.url), "utf8");
  const proof = readFileSync(
    new URL("../src/components/editorial/HomeCommercialProof.tsx", import.meta.url),
    "utf8",
  );
  const stream = readFileSync(
    new URL("../src/components/editorial/EditorialStream.tsx", import.meta.url),
    "utf8",
  );
  assert.match(homeRoute, /recoverPublicHome\(loadPublicHome\)/);
  assert.match(server, /publicHomeResponse/);
  assert.equal(proof.match(/if \(!items\.length\) return null/g)?.length, 2);
  assert.match(proof, /href=\{item\.path\}/);
  assert.match(stream, /item\.linkable \?/);
  assert.match(stream, /href=\{item\.href\}/);
  assert.doesNotMatch(homeRoute, /CasesCuration/);
  assert.doesNotMatch(homeRoute, /O sócio atende\.|O sócio escreve\./);
  assert.doesNotMatch(homeRoute, /server\/editorial/);
  assert.doesNotMatch(server, /api\/public-home.*guardAdminRequest/s);
});

test("Home consumes curated Cases from the public Home projection again, and no longer renders the current-client 'O Que Estamos Fazendo Agora' section", () => {
  // Client decision (Marta, review round): "O Que Estamos Fazendo Agora"
  // visually emphasized how small the public current-client roster is —
  // the opposite of the intended proof point. It's replaced by a curated
  // three-Case section reusing the existing HomeCases component/Home Case
  // curation pipeline (services.cases.public.homeCurated(), already
  // covered end-to-end by the "selecting 1, 2, then 3 published Cases..."
  // family of tests in tests/home-case-curation.test.ts) — never
  // latest/first-N/hardcoded Cases.
  const homeRoute = readFileSync(new URL("../src/routes/index.tsx", import.meta.url), "utf8");
  assert.match(homeRoute, /publicProof\.projection\.cases/);
  assert.match(
    homeRoute,
    /import \{ HomeCases \} from "@\/components\/editorial\/HomeCommercialProof"/,
  );
  assert.match(homeRoute, /<HomeCases items=\{cases\} index="03" label="Cases selecionados" \/>/);
  assert.doesNotMatch(homeRoute, /HomeCurrentOrganizations/);
  assert.doesNotMatch(homeRoute, /label="O Que Estamos Fazendo Agora"/);
  // currentOrganizations is still consumed — the logo trajectory marquee
  // ("Marcas na trajetória da MM Editorial") still needs it.
  assert.match(homeRoute, /Marcas na trajetória da MM Editorial/);
  assert.match(homeRoute, /currentOrganizations/);
});

test("HomeCases renders a visible editorial intro (headline + supporting copy) and a Case with zero Organizations omits the metadata line instead of showing filler", () => {
  const proof = readFileSync(
    new URL("../src/components/editorial/HomeCommercialProof.tsx", import.meta.url),
    "utf8",
  );
  const homeCases = proof.slice(proof.indexOf("export function HomeCases"));
  assert.match(homeCases, /Histórias que mostram o trabalho na prática\./);
  assert.match(
    homeCases,
    /Projetos, desafios e experiências que ajudam a contar a trajetória da MM Editorial\./,
  );
  // No generic "Case" filler when both Organization and year are absent —
  // the metadata line is conditionally omitted instead.
  assert.doesNotMatch(homeCases, /\|\| "Case"/);
  assert.match(homeCases, /\{meta \? <p className="meta[^>]*>\{meta\}<\/p> : null\}/);
});

test("a curated Case with zero Organizations reaches the public Home projection with organizations: [] and a real title/path, never blocked or fabricated", async () => {
  const f = await fixture();
  try {
    const draft = await f.services.cases.drafts.create({
      contentId: "case-sem-organizacao",
      metadata: {
        title: "Case Sem Organização",
        slug: "case-sem-organizacao",
        organizationRefs: [],
        eventIds: [],
      },
      document: narrative(),
      now,
    });
    assert.deepEqual(
      await f.services.cases.publication.publish(draft.contentId, draft.version, "trusted", now),
      { ok: true, changed: true },
    );
    assert.ok(
      (
        await f.services.cases.homeCuration.save({
          items: [draft.contentId],
          expectedVersion: 0,
          actor: "trusted",
          now,
        })
      ).ok,
    );
    const home = await f.publicRun(() => publicHome());
    assert.equal(home.cases.length, 1);
    assert.equal(home.cases[0]?.title, "Case Sem Organização");
    assert.deepEqual(home.cases[0]?.organizations, []);
  } finally {
    await f.local.close();
  }
});
