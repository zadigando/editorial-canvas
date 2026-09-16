import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { sitemapResponse } from "../src/server/editorial/sitemap.ts";
import { sitemapUrls, SITE_ROUTES } from "../src/seo/sitemap.ts";
import { absoluteUrl, SITE_ORIGIN } from "../src/seo/site.ts";
import type { D1Database } from "../src/server/editorial/db/d1-types.ts";
import {
  createEditorialServices,
  runWithEditorialRuntimeEnv,
} from "../src/server/editorial/runtime/index.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("Clientes/Cases/Releases/Blog stable routes are removed and their sitemap entries are data-aware, matching the existing /eventos pattern", () => {
  const stableRoutes = source("src/seo/sitemap.ts");
  for (const path of ["/clientes", "/cases", "/releases", "/blog"])
    assert.doesNotMatch(stableRoutes, new RegExp(`path:\\s*"${path}"`));
  const runtimeSitemap = source("src/server/editorial/sitemap.ts");
  assert.match(
    runtimeSitemap,
    /organizations\.length \? \["\/clientes", \.\.\.organizations\] : \[\]/,
  );
  assert.match(runtimeSitemap, /cases\.length \? \["\/cases", \.\.\.cases\] : \[\]/);
  assert.match(runtimeSitemap, /releases\.length \? \["\/releases", \.\.\.releases\] : \[\]/);
  assert.match(runtimeSitemap, /blog\.length \? \["\/blog", \.\.\.blog\] : \[\]/);
});

// Mirrors tests/editorial-public-home.test.ts's fixture shape exactly —
// same services composition, same narrative()/now conventions — so this
// suite exercises the real persistence/runtime path the task requires
// ("Reuse existing public-delivery semantics... never invent a second
// publication policy"), not a hand-rolled substitute.
const now = "2026-09-13T10:00:00Z";
const withdrawnAt = "2026-09-13T11:00:00Z";
const trashedAt = "2026-09-13T12:00:00Z";
const deletedAt = "2026-09-13T13:00:00Z";
const narrative = (text = "Narrativa pública imutável.") => ({
  version: 2 as const,
  blocks: [{ type: "paragraph" as const, content: [{ type: "text" as const, text }] }],
});

async function fixture() {
  const local = await withEphemeralLocalD1();
  const services = createEditorialServices(local.db);
  return { local, services };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

/** Calls the real runtime route handler through the exact AsyncLocalStorage
 * seam src/server.ts uses (runWithEditorialRuntimeEnv), never invoking
 * sitemapResponse's internals directly — so these tests exercise the whole
 * "is EDITORIAL_DB reachable for this request" path, not a shortcut around it. */
function request(db: D1Database | undefined, path = "/sitemap.xml", method = "GET") {
  const req = new Request(`https://worker.example${path}`, { method });
  const env = db === undefined ? {} : { EDITORIAL_DB: db };
  return runWithEditorialRuntimeEnv(env, () => sitemapResponse(req), req);
}

async function organization(f: Fixture, id: string) {
  const draft = await f.services.organizations.drafts.create({
    contentId: id,
    metadata: { name: id, slug: id, mmRelationship: { status: "unclassified" } },
    now,
  });
  return draft;
}

async function publishOrganization(f: Fixture, id: string) {
  const draft = await organization(f, id);
  assert.deepEqual(
    await f.services.organizations.publication.publish(id, draft.version, "trusted", now),
    { ok: true, changed: true },
  );
  return draft;
}

async function publishedCase(f: Fixture, id: string, organizationId: string) {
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

async function article(f: Fixture, id: string, kind: "release" | "editorial", publish = true) {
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

async function xmlLocs(db: D1Database | undefined, path = "/sitemap.xml"): Promise<string[]> {
  const response = await request(db, path);
  assert.equal(response.status, 200);
  const body = await response.text();
  return [...body.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]!);
}

test("the stable routes are always present and /eventos is never a candidate", async () => {
  const f = await fixture();
  try {
    const locs = await xmlLocs(f.local.db);
    for (const url of sitemapUrls()) assert.ok(locs.includes(url), url);
    assert.ok(!locs.some((url) => url.includes("/eventos")));
    assert.ok(
      !SITE_ROUTES.some(
        (route) => route.path === "/eventos" && locs.includes(absoluteUrl(route.path)),
      ),
    );
  } finally {
    await f.local.close();
  }
});

test("a published Organization appears under /clientes/:slug; draft, withdrawn, trashed and permanently-deleted ones never do", async () => {
  const f = await fixture();
  try {
    const published = await publishOrganization(f, "org-published");
    assert.ok((await xmlLocs(f.local.db)).includes(absoluteUrl("/clientes/org-published")));

    await organization(f, "org-draft");
    assert.ok(!(await xmlLocs(f.local.db)).includes(absoluteUrl("/clientes/org-draft")));

    const withdrawn = await publishOrganization(f, "org-withdrawn");
    await f.services.organizations.publication.withdraw(
      withdrawn.contentId,
      withdrawn.version,
      "trusted",
      withdrawnAt,
    );
    assert.ok(!(await xmlLocs(f.local.db)).includes(absoluteUrl("/clientes/org-withdrawn")));

    const trashedSource = await publishOrganization(f, "org-trashed");
    await f.services.organizations.publication.withdraw(
      trashedSource.contentId,
      trashedSource.version,
      "trusted",
      withdrawnAt,
    );
    assert.deepEqual(
      await f.services.trash.organizations.trash({
        contentId: "org-trashed",
        expectedVersion: trashedSource.version,
        actor: "trusted",
        now: trashedAt,
      }),
      { ok: true, changed: true },
    );
    assert.ok(!(await xmlLocs(f.local.db)).includes(absoluteUrl("/clientes/org-trashed")));

    const deletedSource = await publishOrganization(f, "org-deleted");
    await f.services.organizations.publication.withdraw(
      deletedSource.contentId,
      deletedSource.version,
      "trusted",
      withdrawnAt,
    );
    await f.services.trash.organizations.trash({
      contentId: "org-deleted",
      expectedVersion: deletedSource.version,
      actor: "trusted",
      now: trashedAt,
    });
    assert.deepEqual(
      await f.services.trash.organizations.permanentDelete({
        contentId: "org-deleted",
        expectedVersion: deletedSource.version + 1,
        actor: "trusted",
        now: deletedAt,
        attemptId: "org-deleted-attempt",
      }),
      { ok: true, deleted: true },
    );
    assert.ok(!(await xmlLocs(f.local.db)).includes(absoluteUrl("/clientes/org-deleted")));

    // Published, then still exists even after an unrelated draft/Organization
    // is created later — the published one never disappears by itself.
    assert.ok(
      (await xmlLocs(f.local.db)).includes(absoluteUrl(`/clientes/${published.contentId}`)),
    );
  } finally {
    await f.local.close();
  }
});

test("a published Case appears under /cases/:slug; draft, withdrawn, trashed and permanently-deleted ones never do", async () => {
  const f = await fixture();
  try {
    const org = await publishOrganization(f, "case-org");

    await publishedCase(f, "case-published", org.contentId);
    assert.ok((await xmlLocs(f.local.db)).includes(absoluteUrl("/cases/case-published")));

    await f.services.cases.drafts.create({
      contentId: "case-draft",
      metadata: {
        title: "case-draft",
        slug: "case-draft",
        organizationRefs: [{ organizationId: org.contentId, role: "operation-client" }],
        eventIds: [],
      },
      document: narrative(),
      now,
    });
    assert.ok(!(await xmlLocs(f.local.db)).includes(absoluteUrl("/cases/case-draft")));

    const withdrawn = await publishedCase(f, "case-withdrawn", org.contentId);
    await f.services.cases.publication.withdraw(
      withdrawn.contentId,
      withdrawn.version,
      "trusted",
      withdrawnAt,
    );
    assert.ok(!(await xmlLocs(f.local.db)).includes(absoluteUrl("/cases/case-withdrawn")));

    const trashedSource = await publishedCase(f, "case-trashed", org.contentId);
    await f.services.cases.publication.withdraw(
      trashedSource.contentId,
      trashedSource.version,
      "trusted",
      withdrawnAt,
    );
    await f.services.trash.cases.trash({
      contentId: "case-trashed",
      expectedVersion: trashedSource.version,
      actor: "trusted",
      now: trashedAt,
    });
    assert.ok(!(await xmlLocs(f.local.db)).includes(absoluteUrl("/cases/case-trashed")));

    const deletedSource = await publishedCase(f, "case-deleted", org.contentId);
    await f.services.cases.publication.withdraw(
      deletedSource.contentId,
      deletedSource.version,
      "trusted",
      withdrawnAt,
    );
    await f.services.trash.cases.trash({
      contentId: "case-deleted",
      expectedVersion: deletedSource.version,
      actor: "trusted",
      now: trashedAt,
    });
    assert.deepEqual(
      await f.services.trash.cases.permanentDelete({
        contentId: "case-deleted",
        expectedVersion: deletedSource.version + 1,
        actor: "trusted",
        now: deletedAt,
        attemptId: "case-deleted-attempt",
      }),
      { ok: true, deleted: true },
    );
    assert.ok(!(await xmlLocs(f.local.db)).includes(absoluteUrl("/cases/case-deleted")));
  } finally {
    await f.local.close();
  }
});

test("a published release Article appears under /releases/:slug; draft, withdrawn, trashed and permanently-deleted ones never do", async () => {
  const f = await fixture();
  try {
    await article(f, "release-published", "release");
    assert.ok((await xmlLocs(f.local.db)).includes(absoluteUrl("/releases/release-published")));

    await article(f, "release-draft", "release", false);
    assert.ok(!(await xmlLocs(f.local.db)).includes(absoluteUrl("/releases/release-draft")));

    const withdrawn = await article(f, "release-withdrawn", "release");
    await f.services.lifecycle.withdraw(
      withdrawn.contentId,
      withdrawn.version,
      "trusted",
      withdrawnAt,
    );
    assert.ok(!(await xmlLocs(f.local.db)).includes(absoluteUrl("/releases/release-withdrawn")));

    const trashedSource = await article(f, "release-trashed", "release");
    await f.services.lifecycle.withdraw(
      trashedSource.contentId,
      trashedSource.version,
      "trusted",
      withdrawnAt,
    );
    await f.services.trash.articles.trash({
      contentId: "release-trashed",
      expectedVersion: trashedSource.version,
      actor: "trusted",
      now: trashedAt,
    });
    assert.ok(!(await xmlLocs(f.local.db)).includes(absoluteUrl("/releases/release-trashed")));

    const deletedSource = await article(f, "release-deleted", "release");
    await f.services.lifecycle.withdraw(
      deletedSource.contentId,
      deletedSource.version,
      "trusted",
      withdrawnAt,
    );
    await f.services.trash.articles.trash({
      contentId: "release-deleted",
      expectedVersion: deletedSource.version,
      actor: "trusted",
      now: trashedAt,
    });
    assert.deepEqual(
      await f.services.trash.articles.permanentDelete({
        contentId: "release-deleted",
        expectedVersion: deletedSource.version + 1,
        actor: "trusted",
        now: deletedAt,
        attemptId: "release-deleted-attempt",
      }),
      { ok: true, deleted: true },
    );
    assert.ok(!(await xmlLocs(f.local.db)).includes(absoluteUrl("/releases/release-deleted")));
  } finally {
    await f.local.close();
  }
});

test("a published editorial Article appears under /blog/:slug (the second Article kind, proving no kind is hardcoded to one root)", async () => {
  const f = await fixture();
  try {
    await article(f, "blog-published", "editorial");
    const locs = await xmlLocs(f.local.db);
    assert.ok(locs.includes(absoluteUrl("/blog/blog-published")));
    assert.ok(!locs.includes(absoluteUrl("/releases/blog-published")));
  } finally {
    await f.local.close();
  }
});

test("a canonical path reserved for an Article that was never published never appears (stale reservation without a live entity)", async () => {
  const f = await fixture();
  try {
    const draft = await f.services.drafts.create({
      contentId: "reserved-only",
      kind: "release",
      metadata: {
        title: "reserved-only",
        summary: "Resumo",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
      document: narrative(),
      now,
    });
    // A reservation with no corresponding publication_head row — the exact
    // shape an admin's "set a custom slug before publishing" action would
    // leave behind. The sitemap's projection selects FROM the head table,
    // so a canonical-only row can never surface here by construction.
    await f.services.urls.reserve(draft.contentId, "/releases/reserved-only", now);
    assert.ok(!(await xmlLocs(f.local.db)).includes(absoluteUrl("/releases/reserved-only")));
  } finally {
    await f.local.close();
  }
});

test("a withdrawn entity's full history (revisions + publication events) persists but the entity is absent from the sitemap", async () => {
  // Distinct from "trashed"/"permanently-deleted" above: this entity is
  // none of those — it is simply withdrawn, with a real revision and a
  // real publish+withdraw event pair still on record. Proves eligibility
  // is keyed on publication_head existing right now, not on "has it ever
  // been published."
  const f = await fixture();
  try {
    const draft = await article(f, "withdrawn-history", "editorial");
    await f.services.lifecycle.withdraw(draft.contentId, draft.version, "trusted", withdrawnAt);
    const events = await f.services.revisions.list(draft.contentId);
    assert.ok(events.length >= 1);
    assert.ok(!(await xmlLocs(f.local.db)).includes(absoluteUrl("/blog/withdrawn-history")));
  } finally {
    await f.local.close();
  }
});

test("the combined sitemap has no duplicate URLs and a fixed group order: stable, then Organizations, Cases, Releases, Blog, each archive path first (once non-empty) followed by its detail paths sorted by path", async () => {
  const f = await fixture();
  try {
    await publishOrganization(f, "org-b");
    await publishOrganization(f, "org-a");
    const orgA = "org-a";
    await publishedCase(f, "case-b", orgA);
    await publishedCase(f, "case-a", orgA);
    await article(f, "release-b", "release");
    await article(f, "release-a", "release");
    await article(f, "blog-b", "editorial");
    await article(f, "blog-a", "editorial");

    const locs = await xmlLocs(f.local.db);
    assert.equal(new Set(locs).size, locs.length, "no duplicate URLs");

    const stableCount = sitemapUrls().length;
    const stableSlice = locs.slice(0, stableCount);
    assert.deepEqual(stableSlice, sitemapUrls());

    // Each group is data-aware: its own archive URL leads the group, only
    // because the group is non-empty here — exactly like /eventos.
    const organizationsSlice = locs.slice(stableCount, stableCount + 3);
    assert.deepEqual(organizationsSlice, [
      absoluteUrl("/clientes"),
      absoluteUrl("/clientes/org-a"),
      absoluteUrl("/clientes/org-b"),
    ]);
    const casesSlice = locs.slice(stableCount + 3, stableCount + 6);
    assert.deepEqual(casesSlice, [
      absoluteUrl("/cases"),
      absoluteUrl("/cases/case-a"),
      absoluteUrl("/cases/case-b"),
    ]);
    const releasesSlice = locs.slice(stableCount + 6, stableCount + 9);
    assert.deepEqual(releasesSlice, [
      absoluteUrl("/releases"),
      absoluteUrl("/releases/release-a"),
      absoluteUrl("/releases/release-b"),
    ]);
    const blogSlice = locs.slice(stableCount + 9, stableCount + 12);
    assert.deepEqual(blogSlice, [
      absoluteUrl("/blog"),
      absoluteUrl("/blog/blog-a"),
      absoluteUrl("/blog/blog-b"),
    ]);
  } finally {
    await f.local.close();
  }
});

test("empty Clientes/Cases/Releases/Blog archives are not advertised in the sitemap; each becomes eligible only once it has a currently-public item, mirroring Eventos", async () => {
  const f = await fixture();
  try {
    const emptyLocs = await xmlLocs(f.local.db);
    for (const archive of ["/clientes", "/cases", "/releases", "/blog"])
      assert.ok(!emptyLocs.includes(absoluteUrl(archive)), `${archive} must be absent when empty`);

    const org = await publishOrganization(f, "sitemap-org");
    assert.ok((await xmlLocs(f.local.db)).includes(absoluteUrl("/clientes")));

    await publishedCase(f, "sitemap-case", org.contentId);
    assert.ok((await xmlLocs(f.local.db)).includes(absoluteUrl("/cases")));

    await article(f, "sitemap-release", "release");
    assert.ok((await xmlLocs(f.local.db)).includes(absoluteUrl("/releases")));

    await article(f, "sitemap-blog", "editorial");
    assert.ok((await xmlLocs(f.local.db)).includes(absoluteUrl("/blog")));
  } finally {
    await f.local.close();
  }
});

test("every sitemap URL is absolute on SITE_ORIGIN — never a worker.example/staging/localhost host", async () => {
  const f = await fixture();
  try {
    await publishOrganization(f, "origin-org");
    await article(f, "origin-article", "release");
    const locs = await xmlLocs(f.local.db);
    assert.ok(locs.length > 0);
    for (const url of locs) assert.match(url, new RegExp(`^${SITE_ORIGIN}/`));
    assert.ok(!locs.some((url) => url.includes("worker.example")));
  } finally {
    await f.local.close();
  }
});

test("an absent EDITORIAL_DB binding still serves a valid 200 sitemap containing only the stable routes", async () => {
  const response = await request(undefined);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "application/xml; charset=utf-8");
  const body = await response.text();
  const locs = [...body.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]!);
  assert.deepEqual(locs, sitemapUrls());
});

test("a present-but-broken EDITORIAL_DB binding fails closed with 503, never a misleadingly successful partial sitemap", async () => {
  const broken: D1Database = {
    prepare() {
      throw new Error("simulated catastrophic D1 failure");
    },
    batch() {
      throw new Error("simulated catastrophic D1 failure");
    },
    exec() {
      throw new Error("simulated catastrophic D1 failure");
    },
  } as unknown as D1Database;
  const response = await request(broken);
  assert.equal(response.status, 503);
  const body = await response.text();
  assert.equal(body, "");
  assert.doesNotMatch(body, /catastrophic|Error|stack/i);
});

test("sitemap-only projections are never capped at the 50/100-item archive-list limits", async () => {
  const f = await fixture();
  try {
    const org = await publishOrganization(f, "bulk-org");
    const total = 60;
    for (let index = 0; index < total; index += 1) {
      await publishedCase(f, `bulk-case-${String(index).padStart(3, "0")}`, org.contentId);
    }
    const locs = await xmlLocs(f.local.db);
    const caseUrls = locs.filter((url) => url.startsWith(absoluteUrl("/cases/bulk-case-")));
    assert.equal(
      caseUrls.length,
      total,
      "expected every published Case, uncapped by PUBLIC_CASE_LIST_LIMIT (50)",
    );
  } finally {
    await f.local.close();
  }
});

test("GET returns a body, HEAD returns no body with the same headers, other methods are rejected with 405 + Allow", async () => {
  const getResponse = await request(undefined, "/sitemap.xml", "GET");
  assert.equal(getResponse.status, 200);
  assert.ok((await getResponse.text()).length > 0);

  const headResponse = await request(undefined, "/sitemap.xml", "HEAD");
  assert.equal(headResponse.status, 200);
  assert.equal(headResponse.headers.get("Content-Type"), "application/xml; charset=utf-8");
  assert.equal(await headResponse.text(), "");

  const postResponse = await request(undefined, "/sitemap.xml", "POST");
  assert.equal(postResponse.status, 405);
  assert.equal(postResponse.headers.get("Allow"), "GET, HEAD");
});

test("the response always sets Cache-Control: no-store, matching this codebase's policy for live publication state", async () => {
  const response = await request(undefined);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("the dynamic sitemap is valid, well-formed XML with one <url>/<loc> pair per URL and no fabricated lastmod", async () => {
  const f = await fixture();
  try {
    await publishOrganization(f, "wellformed-org");
    const response = await request(f.local.db);
    const xml = await response.text();
    assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n/);
    assert.equal((xml.match(/<urlset\b/g) ?? []).length, 1);
    assert.equal((xml.match(/<\/urlset>/g) ?? []).length, 1);
    const urlOpen = (xml.match(/<url>/g) ?? []).length;
    const locCount = (xml.match(/<loc>/g) ?? []).length;
    assert.equal(urlOpen, locCount);
    assert.doesNotMatch(xml, /<lastmod>|<changefreq>|<priority>/);
  } finally {
    await f.local.close();
  }
});
