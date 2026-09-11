import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { StreamItem } from "../src/cms/types.ts";
import type { PublicArticleItem } from "../src/public-editorial/contracts.ts";
import {
  composePublicHome,
  mergeHomeEditorialStream,
  recoverPublicHome,
} from "../src/public-home/compose.ts";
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
    servingOrigin: "https://site.example",
  } satisfies PublicArticleItem;
}

test("Home composition has explicit small limits, stable ordering and presentation-safe canonical deduplication", () => {
  const organizations = Array.from(
    { length: HOME_CURRENT_ORGANIZATIONS_LIMIT + 5 },
    (_, index) => ({
      path: `/clientes/org-${index}`,
      name: `Org ${index}`,
      summary: null,
      sector: null,
      mmRelationship: { status: "current" as const, source: { system: "native" as const } },
      logo: null,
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
    ["/blog/a", "/releases/r-0", "/releases/r-1", "/releases/r-2"],
  );

  const fixture = (id: string, href: string, sample = false): StreamItem => ({
    id,
    kind: "post",
    title: id,
    href,
    variant: "standard",
    order: 0,
    isSampleContent: sample,
  });
  const persistent = [fixture("persistente", "/blog/a")];
  persistent[0]!.linkable = true;
  const fixtures = [
    fixture("duplicado", "/blog/a/"),
    fixture("apresentacao", "/blog/b"),
    fixture("amostra", "/blog/c", true),
  ];
  assert.deepEqual(
    mergeHomeEditorialStream(persistent, fixtures, "none").map((item) => item.id),
    ["persistente"],
  );
  assert.deepEqual(
    mergeHomeEditorialStream(persistent, fixtures, "presentation").map((item) => item.id),
    ["persistente", "apresentacao"],
  );
  assert.deepEqual(
    mergeHomeEditorialStream(persistent, fixtures, "development").map((item) => item.id),
    ["persistente", "apresentacao", "amostra"],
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
