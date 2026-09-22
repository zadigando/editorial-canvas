import assert from "node:assert/strict";
import { test } from "node:test";
import { HOME_CASES_LIMIT } from "../src/public-home/contracts.ts";
import {
  getHomeCaseCuration,
  saveHomeCaseCuration,
} from "../src/server/editorial/persistence/home-case-curation.ts";
import { getHomeCuratedCases } from "../src/server/editorial/persistence/cases.ts";
import { createEditorialServices } from "../src/server/editorial/runtime/index.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";

const now = "2026-09-11T12:00:00Z";
const later = "2026-09-11T13:00:00Z";
const actor = "cloudflare-access:test#curator";

async function fixture() {
  const local = await withEphemeralLocalD1();
  const services = createEditorialServices(local.db);
  return { local, services };
}

async function organization(f: Awaited<ReturnType<typeof fixture>>, id: string) {
  return f.services.organizations.drafts.create({
    contentId: id,
    metadata: { name: id, slug: id, mmRelationship: { status: "unclassified" } },
    now,
  });
}

const narrative = (text = "Narrativa substantiva de case.") => ({
  version: 2 as const,
  blocks: [{ type: "paragraph" as const, content: [{ type: "text" as const, text }] }],
});

/** Creates and, unless publish=false, publishes a Case — content_id === id. */
async function makeCase(
  f: Awaited<ReturnType<typeof fixture>>,
  id: string,
  orgId: string,
  publish = true,
) {
  const draft = await f.services.cases.drafts.create({
    contentId: id,
    metadata: {
      title: id,
      slug: id,
      year: "2026",
      organizationRefs: [{ organizationId: orgId, role: "operation-client" }],
      eventIds: [],
    },
    document: narrative(),
    now,
  });
  if (publish) {
    const result = await f.services.cases.publication.publish(id, draft.version, actor, now);
    assert.deepEqual(result, { ok: true, changed: true });
  }
  return draft;
}

test("default Home Case curation is empty (version 0, no items)", async () => {
  const f = await fixture();
  try {
    const curation = await getHomeCaseCuration(f.local.db);
    assert.equal(curation.version, 0);
    assert.deepEqual(curation.items, []);
  } finally {
    await f.local.close();
  }
});

test("no public Home Cases when curation is empty, even though published Cases exist", async () => {
  const f = await fixture();
  try {
    const org = await organization(f, "org-1");
    await makeCase(f, "case-a", org.contentId);
    await makeCase(f, "case-b", org.contentId);
    const curation = await getHomeCaseCuration(f.local.db);
    assert.deepEqual(curation.items, []);
    const cases = await getHomeCuratedCases(f.local.db, curation.items);
    assert.deepEqual(cases, []);
  } finally {
    await f.local.close();
  }
});

test("selecting 1, 2, then 3 published Cases shows exactly that many, in order", async () => {
  const f = await fixture();
  try {
    const org = await organization(f, "org-1");
    await makeCase(f, "case-a", org.contentId);
    await makeCase(f, "case-b", org.contentId);
    await makeCase(f, "case-c", org.contentId);

    const one = await saveHomeCaseCuration(f.local.db, {
      items: ["case-a"],
      expectedVersion: 0,
      actor,
      now,
    });
    assert.ok(one.ok);
    assert.deepEqual(one.curation.items, ["case-a"]);
    assert.deepEqual(
      (await getHomeCuratedCases(f.local.db, one.curation.items)).map((c) => c.title),
      ["case-a"],
    );

    const two = await saveHomeCaseCuration(f.local.db, {
      items: ["case-a", "case-b"],
      expectedVersion: one.curation.version,
      actor,
      now,
    });
    assert.ok(two.ok);
    assert.deepEqual(two.curation.items, ["case-a", "case-b"]);

    const three = await saveHomeCaseCuration(f.local.db, {
      items: ["case-c", "case-a", "case-b"],
      expectedVersion: two.curation.version,
      actor,
      now,
    });
    assert.ok(three.ok);
    // Explicit curation order preserved publicly — not creation order,
    // not alphabetical, exactly the order the editor chose.
    assert.deepEqual(
      (await getHomeCuratedCases(f.local.db, three.curation.items)).map((c) => c.title),
      ["case-c", "case-a", "case-b"],
    );
  } finally {
    await f.local.close();
  }
});

test("rejects more than HOME_CASES_LIMIT (3) selections", async () => {
  const f = await fixture();
  try {
    const org = await organization(f, "org-1");
    for (const id of ["case-a", "case-b", "case-c", "case-d"]) await makeCase(f, id, org.contentId);
    const result = await saveHomeCaseCuration(f.local.db, {
      items: ["case-a", "case-b", "case-c", "case-d"],
      expectedVersion: 0,
      actor,
      now,
    });
    assert.equal(result.ok, false);
    assert.equal(result.ok === false && result.reason, "invalid");
    assert.equal(HOME_CASES_LIMIT, 3);
    const curation = await getHomeCaseCuration(f.local.db);
    assert.deepEqual(curation.items, []);
  } finally {
    await f.local.close();
  }
});

test("rejects duplicate Case IDs in the same selection", async () => {
  const f = await fixture();
  try {
    const org = await organization(f, "org-1");
    await makeCase(f, "case-a", org.contentId);
    const result = await saveHomeCaseCuration(f.local.db, {
      items: ["case-a", "case-a"],
      expectedVersion: 0,
      actor,
      now,
    });
    assert.equal(result.ok, false);
    assert.equal(result.ok === false && result.reason, "invalid");
  } finally {
    await f.local.close();
  }
});

test("rejects selecting a Case that does not exist", async () => {
  const f = await fixture();
  try {
    const result = await saveHomeCaseCuration(f.local.db, {
      items: ["case-nonexistent"],
      expectedVersion: 0,
      actor,
      now,
    });
    assert.equal(result.ok, false);
    assert.equal(result.ok === false && result.reason, "ineligible");
    assert.deepEqual(result.ok === false && "invalidIds" in result ? result.invalidIds : [], [
      "case-nonexistent",
    ]);
  } finally {
    await f.local.close();
  }
});

test("rejects newly selecting an unpublished (draft) Case", async () => {
  const f = await fixture();
  try {
    const org = await organization(f, "org-1");
    await makeCase(f, "case-draft", org.contentId, false);
    const result = await saveHomeCaseCuration(f.local.db, {
      items: ["case-draft"],
      expectedVersion: 0,
      actor,
      now,
    });
    assert.equal(result.ok, false);
    assert.equal(result.ok === false && result.reason, "ineligible");
  } finally {
    await f.local.close();
  }
});

test("unselected published Cases never auto-fill even when curated count is below the limit", async () => {
  const f = await fixture();
  try {
    const org = await organization(f, "org-1");
    await makeCase(f, "case-a", org.contentId);
    await makeCase(f, "case-b", org.contentId);
    await makeCase(f, "case-c", org.contentId);
    const result = await saveHomeCaseCuration(f.local.db, {
      items: ["case-a"],
      expectedVersion: 0,
      actor,
      now,
    });
    assert.ok(result.ok);
    const cases = await getHomeCuratedCases(f.local.db, result.curation.items);
    assert.deepEqual(
      cases.map((c) => c.title),
      ["case-a"],
    );
  } finally {
    await f.local.close();
  }
});

test("withdrawing a selected Case removes it from Home with no automatic replacement", async () => {
  const f = await fixture();
  try {
    const org = await organization(f, "org-1");
    const draftA = await makeCase(f, "case-a", org.contentId);
    await makeCase(f, "case-b", org.contentId);
    const result = await saveHomeCaseCuration(f.local.db, {
      items: ["case-a", "case-b"],
      expectedVersion: 0,
      actor,
      now,
    });
    assert.ok(result.ok);
    assert.deepEqual(
      (await getHomeCuratedCases(f.local.db, result.curation.items)).map((c) => c.title),
      ["case-a", "case-b"],
    );

    await f.services.cases.publication.withdraw("case-a", draftA.version, actor, now);
    const afterWithdraw = await getHomeCaseCuration(f.local.db);
    // The curation relation itself is untouched — the reference is
    // preserved so republishing restores it naturally...
    assert.deepEqual(afterWithdraw.items, ["case-a", "case-b"]);
    // ...but the PUBLIC resolution silently drops the withdrawn one, with
    // no other Case promoted to fill its place.
    assert.deepEqual(
      (await getHomeCuratedCases(f.local.db, afterWithdraw.items)).map((c) => c.title),
      ["case-b"],
    );
  } finally {
    await f.local.close();
  }
});

test("republishing a withdrawn-but-still-curated Case restores it publicly in its original position", async () => {
  const f = await fixture();
  try {
    const org = await organization(f, "org-1");
    const draftA = await makeCase(f, "case-a", org.contentId);
    await makeCase(f, "case-b", org.contentId);
    const result = await saveHomeCaseCuration(f.local.db, {
      items: ["case-a", "case-b"],
      expectedVersion: 0,
      actor,
      now,
    });
    assert.ok(result.ok);
    await f.services.cases.publication.withdraw("case-a", draftA.version, actor, now);
    await f.services.cases.publication.publish("case-a", draftA.version, actor, later);
    const curation = await getHomeCaseCuration(f.local.db);
    assert.deepEqual(
      (await getHomeCuratedCases(f.local.db, curation.items)).map((c) => c.title),
      ["case-a", "case-b"],
    );
  } finally {
    await f.local.close();
  }
});

test("saving curation while a previously-selected Case is withdrawn is still allowed (kept for restore)", async () => {
  const f = await fixture();
  try {
    const org = await organization(f, "org-1");
    const draftA = await makeCase(f, "case-a", org.contentId);
    await makeCase(f, "case-b", org.contentId);
    const first = await saveHomeCaseCuration(f.local.db, {
      items: ["case-a", "case-b"],
      expectedVersion: 0,
      actor,
      now,
    });
    assert.ok(first.ok);
    await f.services.cases.publication.withdraw("case-a", draftA.version, actor, now);
    // Re-saving the SAME (unchanged) set, including the now-withdrawn
    // "case-a", must not be rejected — only a NEWLY added id needs a live
    // public head.
    const resaved = await saveHomeCaseCuration(f.local.db, {
      items: ["case-b", "case-a"],
      expectedVersion: first.curation.version,
      actor,
      now,
    });
    assert.ok(resaved.ok);
    assert.deepEqual(resaved.curation.items, ["case-b", "case-a"]);
  } finally {
    await f.local.close();
  }
});

test("draft edits to a selected published Case do not affect what Home shows until publication", async () => {
  const f = await fixture();
  try {
    const org = await organization(f, "org-1");
    const draftA = await makeCase(f, "case-a", org.contentId);
    const result = await saveHomeCaseCuration(f.local.db, {
      items: ["case-a"],
      expectedVersion: 0,
      actor,
      now,
    });
    assert.ok(result.ok);
    const save = await f.services.cases.drafts.save({
      contentId: "case-a",
      expectedVersion: draftA.version,
      metadata: {
        title: "Título ainda não publicado",
        slug: "case-a",
        year: "2026",
        organizationRefs: [{ organizationId: org.contentId, role: "operation-client" }],
        eventIds: [],
      },
      document: narrative("Mudança de rascunho, não publicada."),
      confirmations: [],
      now,
    });
    assert.ok(save.ok);
    const cases = await getHomeCuratedCases(f.local.db, result.curation.items);
    assert.deepEqual(
      cases.map((c) => c.title),
      ["case-a"],
    );
  } finally {
    await f.local.close();
  }
});

test("saving curation is atomic: a stale expectedVersion changes nothing", async () => {
  const f = await fixture();
  try {
    const org = await organization(f, "org-1");
    await makeCase(f, "case-a", org.contentId);
    await makeCase(f, "case-b", org.contentId);
    const first = await saveHomeCaseCuration(f.local.db, {
      items: ["case-a"],
      expectedVersion: 0,
      actor,
      now,
    });
    assert.ok(first.ok);
    const stale = await saveHomeCaseCuration(f.local.db, {
      items: ["case-b"],
      expectedVersion: 0,
      actor,
      now,
    });
    assert.equal(stale.ok, false);
    assert.equal(stale.ok === false && stale.reason, "stale-version");
    assert.equal(stale.ok === false && "currentVersion" in stale ? stale.currentVersion : -1, 1);
    // Unchanged — the stale attempt left no trace.
    const curation = await getHomeCaseCuration(f.local.db);
    assert.deepEqual(curation.items, ["case-a"]);
  } finally {
    await f.local.close();
  }
});

test("saving an empty selection clears the whole Home Cases section", async () => {
  const f = await fixture();
  try {
    const org = await organization(f, "org-1");
    await makeCase(f, "case-a", org.contentId);
    const first = await saveHomeCaseCuration(f.local.db, {
      items: ["case-a"],
      expectedVersion: 0,
      actor,
      now,
    });
    assert.ok(first.ok);
    const cleared = await saveHomeCaseCuration(f.local.db, {
      items: [],
      expectedVersion: first.curation.version,
      actor,
      now,
    });
    assert.ok(cleared.ok);
    assert.deepEqual(cleared.curation.items, []);
    assert.deepEqual(await getHomeCuratedCases(f.local.db, cleared.curation.items), []);
  } finally {
    await f.local.close();
  }
});

test("server-owned actor/timestamp: saved curation state records exactly what the caller passed as actor/now, never something a browser payload could smuggle in unvalidated", async () => {
  const f = await fixture();
  try {
    const org = await organization(f, "org-1");
    await makeCase(f, "case-a", org.contentId);
    const result = await saveHomeCaseCuration(f.local.db, {
      items: ["case-a"],
      expectedVersion: 0,
      actor,
      now,
    });
    assert.ok(result.ok);
    assert.equal(result.curation.updatedBy, actor);
    assert.equal(result.curation.updatedAt, now);
  } finally {
    await f.local.close();
  }
});

// ---------------------------------------------------------------------------
// Migration itself: applying 0006 fresh, and upgrading a DB that already
// has 0001-0005 applied (never re-running earlier migrations).
// ---------------------------------------------------------------------------

test("0006 migration applies cleanly on top of an already-migrated 0001-0005 schema, without re-running earlier migrations", async () => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  const { Miniflare } = await import("miniflare");
  const { applyMigrations, loadMigrationsFromDisk } =
    await import("../src/server/editorial/db/migrate.ts");

  const migrationsDir = new URL("../src/server/editorial/db/migrations", import.meta.url).pathname;
  const all = loadMigrationsFromDisk(migrationsDir);
  assert.ok(all.some((m) => m.filename === "0006_home_case_curation.sql"));
  const upTo0005 = all.filter((m) => m.filename <= "0005_cases.sql");
  const upTo0006 = all.filter((m) => m.filename <= "0006_home_case_curation.sql");
  assert.equal(upTo0005.length, 5);

  const persistDir = mkdtempSync(path.join(tmpdir(), "mm-editorial-migration-upgrade-"));
  const mf = new Miniflare({
    modules: true,
    cf: false,
    script: "export default { async fetch() { return new Response('ok'); } }",
    d1Databases: { DB: "mm-editorial-upgrade" },
    d1Persist: persistDir,
  });
  try {
    const db = (await mf.getD1Database("DB")) as unknown as Parameters<typeof applyMigrations>[0];

    // Stage 1: only 0001-0005, exactly what production has today.
    const first = await applyMigrations(db, upTo0005);
    assert.deepEqual(
      first.applied,
      upTo0005.map((m) => m.filename),
    );
    assert.deepEqual(first.skipped, []);
    const hasCurationTable = await db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'home_case_curation'",
      )
      .first();
    assert.equal(hasCurationTable, null);

    // Stage 2: the historical 0001-0006 set — only 0006 should actually
    // apply; 0001-0005 must be skipped (already applied), never re-run.
    const second = await applyMigrations(db, upTo0006);
    assert.deepEqual(second.applied, ["0006_home_case_curation.sql"]);
    assert.deepEqual(
      second.skipped,
      upTo0005.map((m) => m.filename),
    );

    const state = await db
      .prepare("SELECT version, updated_by FROM home_case_curation_state WHERE id = 1")
      .first<{ version: number; updated_by: string }>();
    assert.deepEqual(state, { version: 0, updated_by: "system:migration" });

    // Foreign key / constraint sanity: a curation row for a nonexistent
    // Case, or an out-of-range position, is rejected at the DB level too
    // (defense in depth beneath the application-level validation already
    // covered above).
    await assert.rejects(() =>
      db
        .prepare("INSERT INTO home_case_curation (content_id, position) VALUES (?, ?)")
        .bind("case-does-not-exist", 1)
        .run(),
    );
  } finally {
    await mf.dispose();
    rmSync(persistDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Admin route restoration: the public Home now renders a curated Cases
// section again (client decision, Marta — review round), so the panel that
// manages that curation must be reachable in the Admin again too. It had
// been hidden behind a route-level flag while Home rendered no Cases
// section at all; that flag is gone and the loader/panel are unconditional
// again — none of the underlying component/persistence/operations changed.
// ---------------------------------------------------------------------------

test("Admin Cases route unconditionally loads Home Case curation and renders HomeCaseCurationPanel again", async () => {
  const { readFileSync } = await import("node:fs");
  const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const route = source("src/routes/admin.cases.tsx");
  assert.doesNotMatch(route, /SHOW_HOME_CASE_CURATION/);
  assert.match(route, /getAdminHomeCaseCuration\(\)/);
  assert.match(route, /<HomeCaseCurationPanel initial=\{curation\.data\} \/>/);
  assert.doesNotMatch(route, /Home currently renders no Cases section/);
});
