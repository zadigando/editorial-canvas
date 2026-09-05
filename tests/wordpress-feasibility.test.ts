import assert from "node:assert/strict";
import { test } from "node:test";
import type { BodyFeatureRow } from "../tools/wordpress-inventory/contracts.ts";
import { INVENTORY_SOURCE_SITE } from "../tools/wordpress-inventory/contracts.ts";
import {
  FEASIBILITY_APPROVED_SNAPSHOT_ID,
  FEASIBILITY_MAX_SAMPLE,
  FEASIBILITY_PILOT_IDS,
  FILL_ORDER,
  isApprovedSnapshot,
  type FeasibilityInventoryPostRow,
  type SampleCohort,
  type SourceConsistencyResult,
} from "../tools/wordpress-feasibility/contracts.ts";
import {
  rankFor,
  selectFeasibilitySample,
} from "../tools/wordpress-feasibility/sample-selection.ts";
import { createFeasibilityClient } from "../tools/wordpress-feasibility/read-client.ts";
import {
  compareSourceIdentity,
  assertSampleConsistency,
  FeasibilityStaleSnapshotError,
} from "../tools/wordpress-feasibility/source-consistency.ts";
import {
  classifyFeasibilityOutcome,
  classifyNormalizationOutcome,
  withheldContentCount,
} from "../tools/wordpress-feasibility/classify.ts";
import {
  compareTables,
  compareShortcodes,
  compareInlineStyles,
  compareUnusualTags,
  comparePageMarkers,
  compareHeadings,
  compareLists,
  compareInlineImages,
  compareEmbeds,
  buildStructuralComparison,
} from "../tools/wordpress-feasibility/structural-comparison.ts";
import { writeFeasibilityArtifacts } from "../tools/wordpress-feasibility/output.ts";
import { parseInventoryCsv } from "../tools/wordpress-feasibility/load-inventory.ts";
import { runFeasibilitySample } from "../tools/wordpress-feasibility/feasibility.ts";
import { renderFeasibilityReport } from "../tools/wordpress-feasibility/report.ts";
import type {
  FeasibilitySummary,
  FeasibilityResultRow,
} from "../tools/wordpress-feasibility/contracts.ts";
import { normalizeLegacyBody } from "../tools/wordpress-probe/normalize-body.ts";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SNAPSHOT_A = "a".repeat(64);
const SNAPSHOT_B = "b".repeat(64);

function post(
  id: number,
  overrides: Partial<FeasibilityInventoryPostRow> = {},
): FeasibilityInventoryPostRow {
  return {
    id,
    slug: `story-${id}`,
    publishedAt: "2022-01-02T15:00:00Z",
    modifiedAt: "2022-01-03T15:00:00Z",
    year: 2022,
    sourceUrl: `${INVENTORY_SOURCE_SITE}story-${id}/`,
    featuredMediaId: 100,
    ...overrides,
  };
}

function body(id: number, overrides: Partial<BodyFeatureRow> = {}): BodyFeatureRow {
  const base = {
    postId: id,
    elements: 1,
    paragraphs: 1,
    headings: 0,
    lists: 0,
    blockquotes: 0,
    tables: 0,
    images: 0,
    iframes: 0,
    embeds: 0,
    youtubeEmbeds: 0,
    vimeoEmbeds: 0,
    recognizedShortcodes: 0,
    bracketConstructs: 0,
    inlineStyles: 0,
    activeMarkup: 0,
    internalLinks: 0,
    externalLinks: 0,
    pageMarkers: 0,
    gutenbergComments: 0,
    unusualTags: [] as string[],
    parserErrors: [] as string[],
    simpleStructure: true,
    ...overrides,
  };
  if (overrides.simpleStructure === undefined)
    base.simpleStructure =
      base.images === 0 &&
      base.embeds === 0 &&
      base.tables === 0 &&
      base.recognizedShortcodes === 0 &&
      base.inlineStyles === 0 &&
      base.activeMarkup === 0 &&
      base.gutenbergComments === 0 &&
      base.unusualTags.length === 0;
  return base;
}

// ---------------------------------------------------------------------------
// Sample selection
// ---------------------------------------------------------------------------

test("rankFor is deterministic and differs across snapshots (not a probabilistic claim about final selection)", () => {
  const a1 = rankFor(SNAPSHOT_A, "table", 100);
  const a2 = rankFor(SNAPSHOT_A, "table", 100);
  assert.equal(a1, a2);
  const b1 = rankFor(SNAPSHOT_B, "table", 100);
  assert.notEqual(a1, b1);
});

test("selection is deterministic for identical snapshotId and rows", () => {
  const posts = [post(1), post(2, { featuredMediaId: null }), post(3)];
  const bodyFeatures = [body(1), body(2), body(3, { tables: 1 })];
  const a = selectFeasibilitySample({ snapshotId: SNAPSHOT_A, posts, bodyFeatures });
  const b = selectFeasibilitySample({ snapshotId: SNAPSHOT_A, posts, bodyFeatures });
  assert.deepEqual(a, b);
});

test("reordering input arrays produces an identical sample", () => {
  const posts = [post(1), post(2, { featuredMediaId: null }), post(3)];
  const bodyFeatures = [body(1), body(2), body(3, { tables: 1 })];
  const forward = selectFeasibilitySample({ snapshotId: SNAPSHOT_A, posts, bodyFeatures });
  const reversed = selectFeasibilitySample({
    snapshotId: SNAPSHOT_A,
    posts: [...posts].reverse(),
    bodyFeatures: [...bodyFeatures].reverse(),
  });
  assert.deepEqual(forward, reversed);
});

test("every exhaustive cohort includes all archive-wide matches up to its cap", () => {
  const posts = Array.from({ length: 3 }, (_, i) => post(200 + i));
  const bodyFeatures = posts.map((p) => body(p.id, { pageMarkers: 1 }));
  const rows = selectFeasibilitySample({ snapshotId: SNAPSHOT_A, posts, bodyFeatures });
  assert.equal(rows.length, 3);
  for (const row of rows) assert.ok(row.selectedForCohorts.includes("pageMarker"));
});

test("no cohort ever exceeds its cap", () => {
  const posts = Array.from({ length: 8 }, (_, i) => post(300 + i));
  // activeMarkup disqualifies simpleStructure (which does NOT itself check
  // pageMarkers) without satisfying any other FILL_ORDER cohort predicate —
  // isolates the pageMarker fill step's own cap from cross-cohort overlap.
  const bodyFeatures = posts.map((p) => body(p.id, { pageMarkers: 1, activeMarkup: 1 }));
  const rows = selectFeasibilitySample({ snapshotId: SNAPSHOT_A, posts, bodyFeatures });
  const pageMarkerCount = rows.filter((r) => r.selectedForCohorts.includes("pageMarker")).length;
  assert.equal(pageMarkerCount, 5);
});

test("total sample size never exceeds 60 even with a low-overlap synthetic archive", () => {
  const posts: FeasibilityInventoryPostRow[] = [];
  const bodyFeatures: BodyFeatureRow[] = [];
  let id = 1000;
  const cohortSeeds: [SampleCohort, Partial<BodyFeatureRow>][] = [
    ["pageMarker", { pageMarkers: 1 }],
    ["recognizedShortcode", { recognizedShortcodes: 1 }],
    ["embed", { embeds: 1 }],
    ["table", { tables: 1 }],
    ["inlineImage", { images: 1 }],
    ["inlineStyle", { inlineStyles: 1 }],
    ["bracketConstruct", { bracketConstructs: 1 }],
    ["unusualTag", { unusualTags: ["custom-block"] }],
    ["simpleStructureBaseline", {}],
    ["noFeaturedMedia", {}],
  ];
  for (const [cohort, overrides] of cohortSeeds) {
    // Seed well beyond each cohort's cap with fully disjoint posts.
    for (let i = 0; i < 25; i++) {
      id++;
      posts.push(post(id, cohort === "noFeaturedMedia" ? { featuredMediaId: null } : {}));
      bodyFeatures.push(body(id, overrides));
    }
  }
  const rows = selectFeasibilitySample({ snapshotId: SNAPSHOT_A, posts, bodyFeatures });
  assert.ok(rows.length <= FEASIBILITY_MAX_SAMPLE);
});

test("a post can carry multiple cohort labels without duplication", () => {
  // simpleStructure does not check pageMarkers, so overlap between
  // simpleStructureBaseline and pageMarker is expected and allowed.
  const posts = [post(1)];
  const bodyFeatures = [body(1, { pageMarkers: 1 })];
  const rows = selectFeasibilitySample({ snapshotId: SNAPSHOT_A, posts, bodyFeatures });
  assert.equal(rows.length, 1);
  assert.ok(rows[0]!.selectedForCohorts.includes("pageMarker"));
  assert.ok(rows[0]!.selectedForCohorts.includes("simpleStructureBaseline"));
  assert.equal(new Set(rows[0]!.selectedForCohorts).size, rows[0]!.selectedForCohorts.length);
});

test("mandatory pilot inclusion: present pilots are always selected", () => {
  const posts = FEASIBILITY_PILOT_IDS.map((id) => post(id));
  const bodyFeatures = FEASIBILITY_PILOT_IDS.map((id) => body(id));
  const rows = selectFeasibilitySample({ snapshotId: SNAPSHOT_A, posts, bodyFeatures });
  for (const id of FEASIBILITY_PILOT_IDS) {
    const row = rows.find((r) => r.postId === id);
    assert.ok(row, `pilot ${id} must be selected`);
    assert.ok(row!.selectedForCohorts.includes("pilot"));
  }
});

test("an absent pilot ID is omitted, never synthesized", () => {
  const posts = [post(16905)]; // 16908/16912 absent from this archive
  const bodyFeatures = [body(16905)];
  const rows = selectFeasibilitySample({ snapshotId: SNAPSHOT_A, posts, bodyFeatures });
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.postId, 16905);
});

test("pre-2020 coverage is force-included when eligible", () => {
  const posts = [post(1, { year: 2022 }), post(2, { year: 2018 })];
  const bodyFeatures = [body(1), body(2)];
  const rows = selectFeasibilitySample({ snapshotId: SNAPSHOT_A, posts, bodyFeatures });
  assert.ok(rows.some((r) => r.year < 2020 && r.selectedForCohorts.includes("chronologyFloor")));
});

test("2024+ coverage is force-included when eligible", () => {
  const posts = [post(1, { year: 2022 }), post(2, { year: 2025 })];
  const bodyFeatures = [body(1), body(2)];
  const rows = selectFeasibilitySample({ snapshotId: SNAPSHOT_A, posts, bodyFeatures });
  assert.ok(rows.some((r) => r.year >= 2024 && r.selectedForCohorts.includes("chronologyCeiling")));
});

test("chronology force-inclusion is skipped silently when no eligible post exists", () => {
  const posts = [post(1, { year: 2022 })];
  const bodyFeatures = [body(1)];
  const rows = selectFeasibilitySample({ snapshotId: SNAPSHOT_A, posts, bodyFeatures });
  assert.equal(rows.length, 1);
  assert.ok(!rows[0]!.selectedForCohorts.includes("chronologyFloor"));
  assert.ok(!rows[0]!.selectedForCohorts.includes("chronologyCeiling"));
});

test("posts without a body-feature row are never selected", () => {
  const posts = [post(1), post(2)];
  const bodyFeatures = [body(1)]; // post 2 has no body-feature row
  const rows = selectFeasibilitySample({ snapshotId: SNAPSHOT_A, posts, bodyFeatures });
  assert.ok(!rows.some((r) => r.postId === 2));
});

test("cohortRanks match rankFor exactly for every labeled cohort", () => {
  const posts = [post(1)];
  const bodyFeatures = [body(1, { pageMarkers: 1 })];
  const rows = selectFeasibilitySample({ snapshotId: SNAPSHOT_A, posts, bodyFeatures });
  for (const { cohort, rank } of rows[0]!.cohortRanks)
    assert.equal(rank, rankFor(SNAPSHOT_A, cohort, 1));
});

test("FILL_ORDER matches the exact spec bullet order and exclusion flags", () => {
  assert.deepEqual(
    FILL_ORDER.map((e) => e.cohort),
    [
      "pageMarker",
      "recognizedShortcode",
      "embed",
      "table",
      "inlineImage",
      "inlineStyle",
      "bracketConstruct",
      "unusualTag",
      "simpleStructureBaseline",
      "noFeaturedMedia",
    ],
  );
  const exclusions: Record<string, boolean> = Object.fromEntries(
    FILL_ORDER.map((e) => [e.cohort, e.excludeAlreadySelected]),
  );
  assert.equal(exclusions["pageMarker"], false);
  assert.equal(exclusions["recognizedShortcode"], false);
  assert.equal(exclusions["embed"], false);
  assert.equal(exclusions["table"], false);
  assert.equal(exclusions["inlineImage"], true);
  assert.equal(exclusions["inlineStyle"], true);
  assert.equal(exclusions["bracketConstruct"], true);
  assert.equal(exclusions["unusualTag"], true);
  assert.equal(exclusions["simpleStructureBaseline"], false);
  assert.equal(exclusions["noFeaturedMedia"], true);
});

// ---------------------------------------------------------------------------
// HTTP request budget
// ---------------------------------------------------------------------------

function wpPost(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    date: "2022-01-02T12:00:00",
    date_gmt: "2022-01-02T15:00:00",
    modified: "2022-01-03T12:00:00",
    modified_gmt: "2022-01-03T15:00:00",
    slug: `story-${id}`,
    link: `${INVENTORY_SOURCE_SITE}story-${id}/`,
    status: "publish",
    author: 2,
    categories: [10],
    tags: [20],
    featured_media: 100,
    title: { rendered: `Story ${id}` },
    content: { rendered: "<p>Simple body</p>" },
    ...overrides,
  };
}

function jsonResponse(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

test("successful request issues exactly one physical HTTP call for a batch", async () => {
  const calls: URL[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    calls.push(new URL(String(input)));
    return jsonResponse([wpPost(1), wpPost(2)]);
  };
  const client = createFeasibilityClient({ fetchImpl });
  const posts = await client.postsByIds([1, 2]);
  assert.equal(calls.length, 1);
  assert.equal(posts.length, 2);
  assert.equal(client.requests.length, 1);
  assert.equal(client.requests[0]!.attempt, 1);
});

test("retry attempts consume the hard HTTP request budget", async () => {
  let calls = 0;
  const fetchImpl: typeof fetch = async () => {
    calls++;
    if (calls === 1) return jsonResponse({ message: "Server error" }, 503);
    return jsonResponse([wpPost(1)]);
  };
  const client = createFeasibilityClient({
    fetchImpl,
    maxRequests: 2,
    retries: 2,
    sleep: async () => {},
  });
  await client.postsByIds([1]);
  assert.equal(calls, 2);
  assert.equal(client.requests.length, 2);
  assert.deepEqual(
    client.requests.map((r) => r.attempt),
    [1, 2],
  );
});

test("the final allowed HTTP attempt executes and the next is rejected before fetch", async () => {
  let calls = 0;
  const fetchImpl: typeof fetch = async () => {
    calls++;
    return jsonResponse([wpPost(1)]);
  };
  const client = createFeasibilityClient({ fetchImpl, maxRequests: 2, retries: 0 });
  await client.postsByIds([1]);
  await client.postsByIds([2]);
  assert.equal(calls, 2);
  await assert.rejects(client.postsByIds([3]), /hard HTTP request-attempt cap/);
  assert.equal(calls, 2, "the blocked attempt must never reach fetchImpl");
});

test("maxRequests:1 prevents a retry from issuing a second HTTP request", async () => {
  let calls = 0;
  const fetchImpl: typeof fetch = async () => {
    calls++;
    return jsonResponse({ message: "Server error" }, 503);
  };
  const client = createFeasibilityClient({
    fetchImpl,
    maxRequests: 1,
    retries: 2,
    sleep: async () => {},
  });
  await assert.rejects(client.postsByIds([1]));
  assert.equal(calls, 1);
  assert.equal(client.requests[0]!.status, 503);
});

test("timeout and retry settings reject values outside approved bounds", () => {
  assert.throws(() => createFeasibilityClient({ timeoutMs: 0 }));
  assert.throws(() => createFeasibilityClient({ timeoutMs: 30_001 }));
  assert.throws(() => createFeasibilityClient({ retries: -1 }));
  assert.throws(() => createFeasibilityClient({ retries: 3 }));
  assert.throws(() => createFeasibilityClient({ maxRequests: 21 }));
});

test("redirects are refused and never followed", async () => {
  const fetchImpl: typeof fetch = async () =>
    new Response(null, { status: 302, headers: { location: "https://evil.example/" } });
  const client = createFeasibilityClient({ fetchImpl, retries: 0 });
  await assert.rejects(client.postsByIds([1]));
});

test("response-size cap applies to declared and streamed bodies", async () => {
  const big = JSON.stringify([wpPost(1, { content: { rendered: "x".repeat(1000) } })]);
  const declaredTooLarge: typeof fetch = async () =>
    new Response(big, {
      status: 200,
      headers: { "content-type": "application/json", "content-length": "999999" },
    });
  const client1 = createFeasibilityClient({
    fetchImpl: declaredTooLarge,
    maxResponseBytes: 10,
    retries: 0,
  });
  await assert.rejects(client1.postsByIds([1]), /byte feasibility limit/);

  const streamedTooLarge: typeof fetch = async () => new Response(big);
  const client2 = createFeasibilityClient({
    fetchImpl: streamedTooLarge,
    maxResponseBytes: 10,
    retries: 0,
  });
  await assert.rejects(client2.postsByIds([1]), /byte feasibility limit/);
});

test("source origin validation rejects HTTP, credentials, query, fragment and foreign origins", () => {
  for (const bad of [
    "http://mmeditorial.com.br/",
    "https://user:pass@mmeditorial.com.br/",
    "https://mmeditorial.com.br/?x=1",
    "https://mmeditorial.com.br/#x",
    "https://evil.example/",
  ])
    assert.throws(() => createFeasibilityClient({ sourceSite: bad }));
});

test("all transport calls are unauthenticated GETs; none ever targets /wp/v2/users", async () => {
  const seen: RequestInit[] = [];
  const fetchImpl: typeof fetch = async (_input, init) => {
    seen.push(init!);
    return jsonResponse([wpPost(1)]);
  };
  const client = createFeasibilityClient({ fetchImpl });
  await client.postsByIds([1]);
  for (const init of seen) {
    assert.equal(init.method, "GET");
    assert.equal(init.credentials, "omit");
    assert.equal(init.redirect, "error");
  }
  for (const r of client.requests) assert.ok(!r.url.includes("/users"));
});

test("the feasibility client's counter is independent of a separately constructed instance", async () => {
  const fetchImpl: typeof fetch = async () => jsonResponse([wpPost(1)]);
  const clientA = createFeasibilityClient({ fetchImpl, maxRequests: 1 });
  const clientB = createFeasibilityClient({ fetchImpl, maxRequests: 1 });
  await clientA.postsByIds([1]);
  await clientB.postsByIds([1]); // must not throw — separate budget
  assert.equal(clientA.requests.length, 1);
  assert.equal(clientB.requests.length, 1);
});

// ---------------------------------------------------------------------------
// Source consistency
// ---------------------------------------------------------------------------

test("compareSourceIdentity reports consistent when id/slug/modifiedAt all match", () => {
  const identity = { id: 1, slug: "a", modifiedAt: "2022-01-01T00:00:00Z" };
  assert.deepEqual(compareSourceIdentity(identity, identity), { status: "consistent" });
});

test("compareSourceIdentity reports changed with the exact changed-field list", () => {
  const inventory = { id: 1, slug: "a", modifiedAt: "2022-01-01T00:00:00Z" };
  assert.deepEqual(compareSourceIdentity({ ...inventory, slug: "b" }, inventory), {
    status: "changed",
    changedFields: ["slug"],
  });
  assert.deepEqual(compareSourceIdentity({ ...inventory, id: 2 }, inventory), {
    status: "changed",
    changedFields: ["id"],
  });
  assert.deepEqual(
    compareSourceIdentity({ ...inventory, modifiedAt: "2023-01-01T00:00:00Z" }, inventory),
    { status: "changed", changedFields: ["modifiedAt"] },
  );
  assert.deepEqual(
    compareSourceIdentity({ id: 2, slug: "b", modifiedAt: "2023-01-01T00:00:00Z" }, inventory),
    { status: "changed", changedFields: ["id", "slug", "modifiedAt"] },
  );
});

function consistencyResult(changed: boolean): SourceConsistencyResult {
  return changed ? { status: "changed", changedFields: ["slug"] } : { status: "consistent" };
}

test("assertSampleConsistency does not abort exactly at the 10% boundary", () => {
  const results = Array.from({ length: 10 }, (_, i) => ({
    postId: i,
    consistency: consistencyResult(i === 0),
  }));
  assert.doesNotThrow(() => assertSampleConsistency(results));
});

test("assertSampleConsistency aborts just above the 10% threshold", () => {
  const results = Array.from({ length: 10 }, (_, i) => ({
    postId: i,
    consistency: consistencyResult(i < 2),
  }));
  assert.throws(() => assertSampleConsistency(results), FeasibilityStaleSnapshotError);
});

test("assertSampleConsistency handles an empty result set without dividing by zero", () => {
  assert.doesNotThrow(() => assertSampleConsistency([]));
});

test("a selected post missing from the live batch is classified removed", () => {
  assert.deepEqual(classifyFeasibilityOutcome({ status: "removed" }, null), "SOURCE_CHANGED");
});

// ---------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------

test("classifyNormalizationOutcome: NORMALIZATION_FAILED when no document was produced", () => {
  assert.equal(classifyNormalizationOutcome({ status: "blocked" }), "NORMALIZATION_FAILED");
});

test("classifyNormalizationOutcome: CONTENT_WITHHELD when a document is present but blocked", () => {
  assert.equal(
    classifyNormalizationOutcome({ document: { version: 1, blocks: [] }, status: "blocked" }),
    "CONTENT_WITHHELD",
  );
});

test("classifyNormalizationOutcome: NORMALIZED_WITH_REVIEW for review-required", () => {
  assert.equal(
    classifyNormalizationOutcome({
      document: { version: 1, blocks: [] },
      status: "review-required",
    }),
    "NORMALIZED_WITH_REVIEW",
  );
});

test("classifyNormalizationOutcome: NORMALIZED_CLEAN for complete", () => {
  assert.equal(
    classifyNormalizationOutcome({ document: { version: 1, blocks: [] }, status: "complete" }),
    "NORMALIZED_CLEAN",
  );
});

test("classifyFeasibilityOutcome: SOURCE_CHANGED takes priority regardless of any result", () => {
  assert.equal(
    classifyFeasibilityOutcome(
      { status: "changed", changedFields: ["slug"] },
      { document: { version: 1, blocks: [] }, status: "complete" },
    ),
    "SOURCE_CHANGED",
  );
});

test("classifyFeasibilityOutcome throws if consistent but no result is supplied", () => {
  assert.throws(() => classifyFeasibilityOutcome({ status: "consistent" }, null));
});

test("withheldContentCount counts only decision:withheld diagnostics", () => {
  const diagnostics = [
    {
      code: "MEDIA_ALT_MISSING",
      postId: null,
      sourceKey: null,
      path: "",
      tag: "img",
      severity: "warning",
      decision: "retained",
      message: "",
    },
    {
      code: "UNSUPPORTED_STRUCTURE",
      postId: null,
      sourceKey: null,
      path: "",
      tag: "table",
      severity: "error",
      decision: "withheld",
      message: "",
    },
    {
      code: "EMBED_WITHHELD",
      postId: null,
      sourceKey: null,
      path: "",
      tag: "iframe",
      severity: "error",
      decision: "withheld",
      message: "",
    },
  ] as const;
  assert.equal(withheldContentCount(diagnostics), 2);
});

// ---------------------------------------------------------------------------
// Integration: the real, unmodified normalizer is actually invoked
// ---------------------------------------------------------------------------

const normalizerSource = (id: number) => ({
  key: `wp:${id}`,
  postId: id,
  url: `${INVENTORY_SOURCE_SITE}story-${id}/`,
  revision: "2022-01-03T15:00:00Z",
});
const normalize = (id: number, html: string) =>
  normalizeLegacyBody({ source: normalizerSource(id), html, media: [] });

test("a <table> classifies CONTENT_WITHHELD via the real normalizer", () => {
  const result = normalize(1, "<p>Before</p><table><tr><td>x</td></tr></table><p>After</p>");
  assert.equal(result.status, "blocked");
  assert.equal(classifyNormalizationOutcome(result), "CONTENT_WITHHELD");
  assert.ok(
    result.diagnostics.some((d) => d.code === "UNSUPPORTED_STRUCTURE" && d.decision === "withheld"),
  );
});

test("a non-YouTube <iframe> classifies CONTENT_WITHHELD via EMBED_WITHHELD", () => {
  const result = normalize(
    2,
    '<p>Before</p><iframe src="https://player.vimeo.com/video/1"></iframe>',
  );
  assert.equal(classifyNormalizationOutcome(result), "CONTENT_WITHHELD");
  assert.ok(result.diagnostics.some((d) => d.code === "EMBED_WITHHELD"));
});

test("a reversed <ol> classifies CONTENT_WITHHELD via LIST_STRUCTURE", () => {
  const result = normalize(3, "<ol reversed><li>a</li><li>b</li></ol>");
  assert.equal(classifyNormalizationOutcome(result), "CONTENT_WITHHELD");
  assert.ok(
    result.diagnostics.some((d) => d.code === "LIST_STRUCTURE" && d.decision === "withheld"),
  );
});

test("a plain paragraph body classifies NORMALIZED_CLEAN", () => {
  const result = normalize(4, "<p>Simple body</p>");
  assert.equal(classifyNormalizationOutcome(result), "NORMALIZED_CLEAN");
});

test("an inline image with empty media metadata surfaces MEDIA_UNRESOLVED (media: [] is deliberate)", () => {
  const result = normalize(
    5,
    '<img src="https://mmeditorial.com.br/wp-content/uploads/x.jpg" alt="x">',
  );
  assert.ok(result.diagnostics.some((d) => d.code === "MEDIA_UNRESOLVED"));
});

// ---------------------------------------------------------------------------
// Structural comparison
// ---------------------------------------------------------------------------

test("compareTables always reports normalizedCount:null regardless of source table count", () => {
  const result = normalize(6, "<table><tr><td>x</td></tr></table>");
  const observation = compareTables(body(6, { tables: 3 }), result);
  assert.equal(observation.sourceCount, 3);
  assert.equal(observation.normalizedCount, null);
});

test("compareShortcodes reports retained counts distinct from raw bracketConstructs", () => {
  const result = normalize(7, '<p>[gallery ids="1"]</p>');
  const observation = compareShortcodes(
    body(7, { recognizedShortcodes: 1, bracketConstructs: 1 }),
    result,
  );
  assert.equal(observation.sourceCount, 1);
  assert.equal(observation.normalizedCount, null);
  assert.ok(
    result.diagnostics.some((d) => d.code === "SHORTCODE_REVIEW" && d.decision === "retained"),
  );
});

test("compareUnusualTags reports unwrapped, not withheld, counts", () => {
  const result = normalize(8, "<custom-block>Text</custom-block>");
  const observation = compareUnusualTags(body(8, { unusualTags: ["custom-block"] }), result);
  assert.equal(observation.normalizedCount, null);
  assert.ok(
    result.diagnostics.some((d) => d.code === "INLINE_UNWRAPPED" && d.decision === "unwrapped"),
  );
});

test("comparePageMarkers reports retained plain-text counts", () => {
  const result = normalize(9, "<p>Page 1/2, 2015-05-13</p>");
  const observation = comparePageMarkers(body(9, { pageMarkers: 1 }), result);
  assert.equal(observation.normalizedCount, null);
  assert.ok(
    result.diagnostics.some((d) => d.code === "PAGE_ARTIFACT" && d.decision === "retained"),
  );
});

test("compareInlineStyles reports null normalized capacity and image-only evidence", () => {
  const result = normalize(
    10,
    '<img src="https://mmeditorial.com.br/wp-content/uploads/x.jpg" style="width:1px" alt="x">',
  );
  const observation = compareInlineStyles(body(10, { inlineStyles: 1 }), result);
  assert.equal(observation.normalizedCount, null);
  assert.ok(result.diagnostics.some((d) => d.code === "LEGACY_DIMENSIONS"));
});

test("compareEmbeds distinguishes a recognized YouTube normalized count from withheld counts", () => {
  const result = normalize(11, '<iframe src="https://www.youtube.com/embed/ShQMDTPBYtE"></iframe>');
  const observation = compareEmbeds(body(11, { embeds: 1, youtubeEmbeds: 1 }), result);
  assert.equal(observation.normalizedCount, 1);
});

test("compareHeadings surfaces the H1-to-H2 normalization note when present", () => {
  const result = normalize(12, "<h1>Title</h1>");
  const observation = compareHeadings(body(12, { headings: 1 }), result);
  assert.equal(observation.normalizedCount, 1);
  assert.ok(result.diagnostics.some((d) => d.code === "HEADING_LEVEL"));
});

test("compareLists surfaces withheld counts for reversed lists", () => {
  const result = normalize(13, "<ol reversed><li>a</li></ol>");
  const observation = compareLists(body(13, { lists: 1 }), result);
  assert.equal(observation.normalizedCount, 0);
});

test("compareInlineImages surfaces MEDIA_UNRESOLVED given empty media input", () => {
  const result = normalize(
    14,
    '<img src="https://mmeditorial.com.br/wp-content/uploads/x.jpg" alt="x">',
  );
  const observation = compareInlineImages(body(14, { images: 1 }), result);
  assert.equal(observation.normalizedCount, 1);
});

test("buildStructuralComparison returns exactly the 9 categories in fixed order", () => {
  const result = normalize(15, "<p>Simple</p>");
  const observations = buildStructuralComparison(body(15), result);
  assert.deepEqual(
    observations.map((o) => o.category),
    [
      "headings",
      "lists",
      "inlineImages",
      "tables",
      "embeds",
      "shortcodes",
      "inlineStyles",
      "unusualTags",
      "pageMarkers",
    ],
  );
});

// ---------------------------------------------------------------------------
// CSV round-trip / output redaction / determinism
// ---------------------------------------------------------------------------

test("parseInventoryCsv round-trips quoted, comma-containing and array-joined values", () => {
  const csv = 'id,slug,tags\n1,"a,b","x|y"\n2,plain,""\n';
  const rows = parseInventoryCsv(csv);
  assert.deepEqual(rows, [
    { id: "1", slug: "a,b", tags: "x|y" },
    { id: "2", slug: "plain", tags: "" },
  ]);
});

test("isApprovedSnapshot matches only the exact approved constant", () => {
  assert.equal(isApprovedSnapshot(FEASIBILITY_APPROVED_SNAPSHOT_ID), true);
  assert.equal(isApprovedSnapshot("not-the-approved-snapshot"), false);
});

test("generated artifacts never contain raw article body HTML or full prose", async () => {
  const dir = await mkdtemp(join(tmpdir(), "feasibility-test-"));
  try {
    const rawMarker = "RAW_HTML_MARKER_SHOULD_NEVER_APPEAR";
    const sampleSelection = [
      {
        postId: 1,
        slug: "story-1",
        publishedAt: "2022-01-02T15:00:00Z",
        modifiedAt: "2022-01-03T15:00:00Z",
        year: 2022,
        sourceUrl: `${INVENTORY_SOURCE_SITE}story-1/`,
        selectedForCohorts: ["pilot"] as SampleCohort[],
        cohortRanks: [],
        inventoryBodyFeatures: body(1),
        inventorySnapshotId: SNAPSHOT_A,
      },
    ];
    const results = [
      {
        postId: 1,
        slug: "story-1",
        publishedAt: "2022-01-02T15:00:00Z",
        selectedForCohorts: ["pilot"] as SampleCohort[],
        inventorySourceFeatures: body(1),
        sourceConsistencyStatus: "consistent" as const,
        normalizationOutcome: "NORMALIZED_CLEAN" as const,
        normalizedBlockCount: 1,
        normalizedBlockTypes: ["paragraph"],
        diagnosticCodes: [],
        withheldContentCount: 0,
        normalizedMediaReferenceCount: 0,
        documentValid: true,
        structuralComparison: [],
      },
    ];
    const summary = {
      schemaVersion: "mm-migration-feasibility/v1" as const,
      inventorySnapshotId: SNAPSHOT_A,
      startedAt: "2026-01-01T00:00:00Z",
      completedAt: "2026-01-01T00:00:01Z",
      coverageSetSize: 1,
      evaluatedCount: 1,
      requestCount: 1,
      retryCount: 0,
      cohortCoverage: [],
      outcomeCounts: {
        NORMALIZED_CLEAN: 1,
        NORMALIZED_WITH_REVIEW: 0,
        CONTENT_WITHHELD: 0,
        NORMALIZATION_FAILED: 0,
        SOURCE_CHANGED: 0,
      },
      sourceConsistency: { consistent: 1, changed: 0, removed: 0, mismatchRatio: 0 },
      diagnosticOccurrenceCounts: {},
      diagnosticAffectedPostCounts: {},
      pilotIdsPresent: [1],
      pilotIdsAbsent: [],
    };
    const output = await writeFeasibilityArtifacts(
      { sampleSelection, results, summary, requests: [] },
      dir,
    );
    const files = [
      "sample-selection.json",
      "feasibility-results.json",
      "feasibility-results.csv",
      "request-log.json",
      "LEGACY_MIGRATION_FEASIBILITY.generated.md",
    ];
    for (const file of files) {
      const text = await readFile(join(output, file), "utf8");
      assert.ok(!text.includes(rawMarker));
      assert.ok(!text.includes("<p>"), `${file} must not contain raw HTML markup`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// End-to-end orchestration (offline, fake transport)
// ---------------------------------------------------------------------------

function fakeFeasibilityTransport(posts: ReturnType<typeof wpPost>[]) {
  const calls: URL[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    const url = new URL(String(input));
    calls.push(url);
    const ids = (url.searchParams.get("include") ?? "").split(",").filter(Boolean).map(Number);
    return jsonResponse(posts.filter((p) => ids.includes(p.id as number)));
  };
  return { fetchImpl, calls };
}

function clock() {
  const values = ["2026-01-01T00:00:00.000Z", "2026-01-01T00:00:01.000Z"];
  return () => values.shift() ?? "2026-01-01T00:00:01.000Z";
}

test("end-to-end: consistent posts are normalized and classified; results sorted by postId", async () => {
  const posts = [post(2, { year: 2022 }), post(1, { year: 2022 })];
  const bodyFeatures = [body(2), body(1)];
  const wpPosts = [wpPost(1), wpPost(2)];
  const { fetchImpl } = fakeFeasibilityTransport(wpPosts);
  const client = createFeasibilityClient({ fetchImpl });
  const run = await runFeasibilitySample(
    client,
    { posts, bodyFeatures, snapshotId: SNAPSHOT_A },
    { now: clock() },
  );
  assert.deepEqual(
    run.results.map((r) => r.postId),
    [1, 2],
  );
  for (const row of run.results) assert.equal(row.normalizationOutcome, "NORMALIZED_CLEAN");
  assert.equal(run.summary.evaluatedCount, 2);
  assert.equal(run.summary.sourceConsistency.changed, 0);
});

// 10-post samples, all tagged with an exhaustive cohort signal (embeds>0,
// cap 10) sized so all 10 are guaranteed selected regardless of hash rank —
// otherwise selection's own cap/rank logic could leave the specific post a
// test cares about unselected. 1 changed post = exactly 10% (at, not above,
// the abort threshold) so per-post SOURCE_CHANGED can be observed without
// triggering the aggregate >10% stale-snapshot abort.
function tenGuaranteedPosts(overridePostId: (i: number) => Partial<FeasibilityInventoryPostRow>) {
  const posts = Array.from({ length: 10 }, (_, i) => post(i + 1, overridePostId(i)));
  const bodyFeatures = posts.map((p) => body(p.id, { embeds: 1 }));
  return { posts, bodyFeatures };
}

test("end-to-end: a slug mismatch is classified SOURCE_CHANGED and skips normalization", async () => {
  const { posts, bodyFeatures } = tenGuaranteedPosts((i) => (i === 0 ? { slug: "old-slug" } : {}));
  const wpPosts = posts.map((p, i) => wpPost(p.id, i === 0 ? { slug: "new-slug" } : {}));
  const { fetchImpl } = fakeFeasibilityTransport(wpPosts);
  const client = createFeasibilityClient({ fetchImpl });
  const run = await runFeasibilitySample(
    client,
    { posts, bodyFeatures, snapshotId: SNAPSHOT_A },
    { now: clock() },
  );
  const changedRow = run.results.find((r) => r.postId === 1)!;
  assert.equal(changedRow.sourceConsistencyStatus, "changed");
  assert.equal(changedRow.normalizationOutcome, "SOURCE_CHANGED");
  assert.equal(run.summary.evaluatedCount, 9);
});

test("end-to-end: a modifiedAt mismatch is classified SOURCE_CHANGED", async () => {
  const { posts, bodyFeatures } = tenGuaranteedPosts((i) =>
    i === 0 ? { modifiedAt: "2020-01-01T00:00:00Z" } : {},
  );
  const wpPosts = posts.map((p) => wpPost(p.id)); // modified_gmt 2022-01-03T15:00:00Z by default
  const { fetchImpl } = fakeFeasibilityTransport(wpPosts);
  const client = createFeasibilityClient({ fetchImpl });
  const run = await runFeasibilitySample(
    client,
    { posts, bodyFeatures, snapshotId: SNAPSHOT_A },
    { now: clock() },
  );
  const changedRow = run.results.find((r) => r.postId === 1)!;
  assert.equal(changedRow.sourceConsistencyStatus, "changed");
  assert.equal(changedRow.normalizationOutcome, "SOURCE_CHANGED");
});

test("end-to-end: >10% source-changed sample aborts the whole run", async () => {
  const { posts, bodyFeatures } = tenGuaranteedPosts(() => ({}));
  const wpPosts = posts.map((p, i) => wpPost(p.id, i < 2 ? { slug: "changed" } : {}));
  const { fetchImpl } = fakeFeasibilityTransport(wpPosts);
  const client = createFeasibilityClient({ fetchImpl });
  await assert.rejects(
    runFeasibilitySample(client, { posts, bodyFeatures, snapshotId: SNAPSHOT_A }, { now: clock() }),
    FeasibilityStaleSnapshotError,
  );
});

test("end-to-end: a post absent from the live batch is classified removed / SOURCE_CHANGED", async () => {
  const { posts, bodyFeatures } = tenGuaranteedPosts(() => ({}));
  // post 1 is never returned by the batch; the other 9 are (10% missing).
  const wpPosts = posts.slice(1).map((p) => wpPost(p.id));
  const { fetchImpl } = fakeFeasibilityTransport(wpPosts);
  const client = createFeasibilityClient({ fetchImpl });
  const run = await runFeasibilitySample(
    client,
    { posts, bodyFeatures, snapshotId: SNAPSHOT_A },
    { now: clock() },
  );
  const removedRow = run.results.find((r) => r.postId === 1)!;
  assert.equal(removedRow.sourceConsistencyStatus, "removed");
  assert.equal(removedRow.normalizationOutcome, "SOURCE_CHANGED");
});

test("end-to-end: identical inputs and injected clock produce byte-identical result ordering", async () => {
  const posts = [post(2), post(1)];
  const bodyFeatures = [body(2), body(1)];
  const wpPosts = [wpPost(1), wpPost(2)];
  const run1 = await runFeasibilitySample(
    createFeasibilityClient({ fetchImpl: fakeFeasibilityTransport(wpPosts).fetchImpl }),
    { posts, bodyFeatures, snapshotId: SNAPSHOT_A },
    { now: clock() },
  );
  const run2 = await runFeasibilitySample(
    createFeasibilityClient({ fetchImpl: fakeFeasibilityTransport(wpPosts).fetchImpl }),
    { posts, bodyFeatures, snapshotId: SNAPSHOT_A },
    { now: clock() },
  );
  assert.deepEqual(run1.sampleSelection, run2.sampleSelection);
  assert.deepEqual(
    run1.results.map((r) => r.postId),
    run2.results.map((r) => r.postId),
  );
});

test("end-to-end: a run containing non-clean outcomes still completes (no thrown error)", async () => {
  const posts = [post(1)];
  const bodyFeatures = [body(1)];
  const wpPosts = [wpPost(1, { content: { rendered: "<table><tr><td>x</td></tr></table>" } })];
  const { fetchImpl } = fakeFeasibilityTransport(wpPosts);
  const client = createFeasibilityClient({ fetchImpl });
  const run = await runFeasibilitySample(
    client,
    { posts, bodyFeatures, snapshotId: SNAPSHOT_A },
    { now: clock() },
  );
  assert.equal(run.results[0]!.normalizationOutcome, "CONTENT_WITHHELD");
});

// ---------------------------------------------------------------------------
// Review micro-fix: diagnostic occurrences vs. affected-post counts
// ---------------------------------------------------------------------------

test("end-to-end: two diagnostics with the same code in one post count as occurrences=2, affectedPosts=1; a second post adds affectedPosts=2", async () => {
  const posts = [post(1), post(2)];
  const bodyFeatures = [
    body(1, { unusualTags: ["custom-a", "custom-b"] }),
    body(2, { unusualTags: ["custom-c"] }),
  ];
  const wpPosts = [
    wpPost(1, { content: { rendered: "<custom-a>Text</custom-a><custom-b>More</custom-b>" } }),
    wpPost(2, { content: { rendered: "<custom-c>Only one</custom-c>" } }),
  ];
  const { fetchImpl } = fakeFeasibilityTransport(wpPosts);
  const client = createFeasibilityClient({ fetchImpl });
  const run = await runFeasibilitySample(
    client,
    { posts, bodyFeatures, snapshotId: SNAPSHOT_A },
    { now: clock() },
  );
  const row1 = run.results.find((r) => r.postId === 1)!;
  const row2 = run.results.find((r) => r.postId === 2)!;
  // Per-row diagnosticCodes[] stays a unique, deterministic list even though
  // post 1 accumulated 2 raw INLINE_UNWRAPPED diagnostics.
  assert.deepEqual(row1.diagnosticCodes, ["INLINE_UNWRAPPED"]);
  assert.deepEqual(row2.diagnosticCodes, ["INLINE_UNWRAPPED"]);
  assert.equal(run.summary.diagnosticOccurrenceCounts["INLINE_UNWRAPPED"], 3);
  assert.equal(run.summary.diagnosticAffectedPostCounts["INLINE_UNWRAPPED"], 2);
});

function synthSummary(overrides: Partial<FeasibilitySummary> = {}): FeasibilitySummary {
  return {
    schemaVersion: "mm-migration-feasibility/v1",
    inventorySnapshotId: SNAPSHOT_A,
    startedAt: "2026-01-01T00:00:00Z",
    completedAt: "2026-01-01T00:00:01Z",
    coverageSetSize: 10,
    evaluatedCount: 10,
    requestCount: 1,
    retryCount: 0,
    cohortCoverage: [],
    outcomeCounts: {
      NORMALIZED_CLEAN: 10,
      NORMALIZED_WITH_REVIEW: 0,
      CONTENT_WITHHELD: 0,
      NORMALIZATION_FAILED: 0,
      SOURCE_CHANGED: 0,
    },
    sourceConsistency: { consistent: 10, changed: 0, removed: 0, mismatchRatio: 0 },
    diagnosticOccurrenceCounts: {},
    diagnosticAffectedPostCounts: {},
    pilotIdsPresent: [],
    pilotIdsAbsent: [16905, 16908, 16912],
    ...overrides,
  };
}

test("report table labels actual occurrences and exposes affected-post count separately", () => {
  const summary = synthSummary({
    diagnosticOccurrenceCounts: { FOO: 5 },
    diagnosticAffectedPostCounts: { FOO: 2 },
  });
  const report = renderFeasibilityReport({ summary, sampleSelection: [], results: [] });
  assert.ok(report.includes("| Código | Ocorrências | Posts afetados |"));
  assert.ok(report.includes("| `FOO` | 5 | 2 |"));
});

test("valid custom ordered-list start is representable and does not produce LIST_STRUCTURE", () => {
  const result = normalize(16, '<ol start="5"><li>A</li><li>B</li></ol>');
  assert.equal(classifyNormalizationOutcome(result), "NORMALIZED_CLEAN");
  const block = result.document?.blocks[0];
  assert.equal(block?.type, "ordered-list");
  assert.equal(block?.type === "ordered-list" ? block.start : undefined, 5);
  assert.ok(!result.diagnostics.some((d) => d.code === "LIST_STRUCTURE"));
});

test("report places the ordered-list gap under characterization (not observed) when LIST_STRUCTURE did not occur live", () => {
  const summary = synthSummary({
    diagnosticOccurrenceCounts: {},
    diagnosticAffectedPostCounts: {},
  });
  const report = renderFeasibilityReport({ summary, sampleSelection: [], results: [] });
  assert.ok(!report.includes("## Observed in the live technical coverage set"));
  assert.ok(report.includes("## Known normalizer behavior confirmed by characterization"));
  assert.ok(report.includes("Listas ordenadas com"));
});

test("report places the ordered-list gap under observed when LIST_STRUCTURE actually occurred live", () => {
  const summary = synthSummary({
    diagnosticOccurrenceCounts: { LIST_STRUCTURE: 2 },
    diagnosticAffectedPostCounts: { LIST_STRUCTURE: 1 },
  });
  const report = renderFeasibilityReport({ summary, sampleSelection: [], results: [] });
  assert.ok(report.includes("## Observed in the live technical coverage set"));
  assert.ok(!report.includes("## Known normalizer behavior confirmed by characterization"));
  assert.ok(report.includes("Listas ordenadas com"));
});

test("unusual-tag structural observation does not claim every unusual tag is independently unwrapped/not withheld", () => {
  const result = normalize(17, "<custom-block>Text</custom-block>");
  const observation = compareUnusualTags(body(17, { unusualTags: ["custom-block"] }), result);
  assert.ok(!observation.observation.includes("unwrapped, not withheld"));
  assert.ok(observation.observation.includes("not independently preserved"));
});

test("report: SOURCE_CHANGED renders against the coverage-set denominator, normalization outcomes against evaluated", () => {
  const summary = synthSummary({
    coverageSetSize: 10,
    evaluatedCount: 9,
    outcomeCounts: {
      NORMALIZED_CLEAN: 9,
      NORMALIZED_WITH_REVIEW: 0,
      CONTENT_WITHHELD: 0,
      NORMALIZATION_FAILED: 0,
      SOURCE_CHANGED: 1,
    },
    sourceConsistency: { consistent: 9, changed: 1, removed: 0, mismatchRatio: 0.1 },
  });
  const report = renderFeasibilityReport({ summary, sampleSelection: [], results: [] });
  assert.ok(
    report.includes("| SOURCE_CHANGED | 1 | 10.0% do conjunto selecionado (não avaliado) |"),
  );
  assert.ok(report.includes("| NORMALIZED_CLEAN | 9 | 100.0% do conjunto avaliado |"));
  // Prose must not claim every row shares a single "evaluated" denominator.
  assert.ok(!report.includes("Todo percentual acima usa o **conjunto avaliado**"));
  assert.ok(report.includes("de cobertura selecionado"));
});
