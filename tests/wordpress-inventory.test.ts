import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { analyzeInventoryBody } from "../tools/wordpress-inventory/body-features.ts";
import {
  INVENTORY_MAX_POST_PAGES,
  INVENTORY_MAX_POSTS,
  INVENTORY_SOURCE_SITE,
} from "../tools/wordpress-inventory/contracts.ts";
import {
  InventoryIntegrityError,
  runArchiveInventory,
} from "../tools/wordpress-inventory/inventory.ts";
import { writeInventoryArtifacts } from "../tools/wordpress-inventory/output.ts";
import {
  assertInventorySource,
  createInventoryClient,
} from "../tools/wordpress-inventory/read-client.ts";
import { renderInventoryReport } from "../tools/wordpress-inventory/report.ts";
import { SAMPLE } from "../tools/wordpress-probe/sample.ts";

const at = "2026-09-04T22:00:00.000Z";
const completed = "2026-09-04T22:00:01.000Z";

function post(id: number, year = 2026) {
  return {
    id,
    date: `${year}-01-02T12:00:00`,
    date_gmt: `${year}-01-02T15:00:00`,
    modified: `${year}-01-03T12:00:00`,
    modified_gmt: `${year}-01-03T15:00:00`,
    slug: `story-${id}`,
    link: `${INVENTORY_SOURCE_SITE}story-${id}/`,
    status: "publish",
    author: id % 2 ? 2 : 7,
    categories: id % 2 ? [10] : [10, 11],
    tags: id % 2 ? [20] : [21],
    featured_media: id % 2 ? 100 : 0,
    title: { rendered: `<strong>Story ${id}</strong>` },
    content: {
      rendered:
        id % 2
          ? '<!-- wp:paragraph --><p style="color:red">Text [pro] <a href="/inside/">inside</a></p><img src="x.jpg"><iframe src="https://www.youtube.com/embed/ShQMDTPBYtE"></iframe>'
          : "<p>Simple body</p>",
    },
  };
}

const category = (id: number) => ({
  id,
  name: id === 10 ? "Foton" : "Notícias",
  slug: id === 10 ? "foton" : "noticias",
  taxonomy: "category",
});
const tag = (id: number) => ({ id, name: `Tag ${id}`, slug: `tag-${id}`, taxonomy: "post_tag" });
const media = (id: number, alt = "") => ({
  id,
  mime_type: "image/jpeg",
  source_url: `${INVENTORY_SOURCE_SITE}wp-content/uploads/image-${id}.jpg`,
  alt_text: alt,
  caption: { rendered: "<p>Caption</p>" },
  media_details: { width: 800, height: 600 },
});

function response(data: unknown, headers: Record<string, string> = {}, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function fakeTransport(
  options: {
    posts?: ReturnType<typeof post>[];
    reportedTotal?: number;
    totalsByPage?: Record<number, number>;
    mediaRows?: ReturnType<typeof media>[];
    mediaLibraryTotal?: number;
  } = {},
) {
  const posts = options.posts ?? [post(16905), post(16908), post(16912)];
  const calls: { url: URL; init?: RequestInit }[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push({ url, ...(init ? { init } : {}) });
    const path = url.pathname;
    if (path.endsWith("/posts")) {
      const page = Number(url.searchParams.get("page"));
      const perPage = Number(url.searchParams.get("per_page"));
      const total = options.totalsByPage?.[page] ?? options.reportedTotal ?? posts.length;
      const pageRows = posts.slice((page - 1) * perPage, page * perPage);
      return response(pageRows, {
        "x-wp-total": String(total),
        "x-wp-totalpages": String(Math.ceil(total / perPage)),
      });
    }
    if (path.endsWith("/categories")) {
      const ids = (url.searchParams.get("include") ?? "").split(",").filter(Boolean).map(Number);
      return response(ids.map(category), {
        "x-wp-total": String(ids.length),
        "x-wp-totalpages": "1",
      });
    }
    if (path.endsWith("/tags")) {
      const ids = (url.searchParams.get("include") ?? "").split(",").filter(Boolean).map(Number);
      return response(ids.map(tag), {
        "x-wp-total": String(ids.length),
        "x-wp-totalpages": "1",
      });
    }
    if (path.endsWith("/media") && !url.searchParams.has("include"))
      return response([{ id: 1 }], {
        "x-wp-total": String(options.mediaLibraryTotal ?? 345),
        "x-wp-totalpages": String(options.mediaLibraryTotal ?? 345),
      });
    if (path.endsWith("/media")) {
      const ids = (url.searchParams.get("include") ?? "").split(",").filter(Boolean).map(Number);
      const rows = options.mediaRows ?? [media(100)];
      return response(
        rows.filter((row) => ids.includes(row.id)),
        {
          "x-wp-total": String(rows.length),
          "x-wp-totalpages": "1",
        },
      );
    }
    throw new Error(`Unexpected test endpoint ${url.href}`);
  };
  return { fetchImpl, calls };
}

function clock() {
  const values = [at, completed];
  return () => values.shift() ?? completed;
}

async function inventory(options: Parameters<typeof fakeTransport>[0] = {}) {
  const transport = fakeTransport(options);
  const client = createInventoryClient({ fetchImpl: transport.fetchImpl });
  const snapshot = await runArchiveInventory(client, { now: clock() });
  return { snapshot, ...transport };
}

test("inventory retrieves every post page using WordPress totals", async () => {
  const posts = Array.from({ length: 101 }, (_, index) => post(index + 1));
  const { snapshot, calls } = await inventory({ posts });
  assert.equal(snapshot.summary.reportedPostTotal, 101);
  assert.equal(snapshot.summary.fetchedPostTotal, 101);
  assert.equal(snapshot.summary.postPages, 2);
  assert.deepEqual(
    calls
      .filter((call) => call.url.pathname.endsWith("/posts"))
      .map((call) => call.url.searchParams.get("page")),
    ["1", "2"],
  );
});

test("post inventory requires X-WP-Total and X-WP-TotalPages", async () => {
  const client = createInventoryClient({ fetchImpl: async () => response([]) });
  await assert.rejects(
    runArchiveInventory(client, { now: clock() }),
    (error: unknown) =>
      error instanceof InventoryIntegrityError && error.code === "INVALID_PAGINATION",
  );
});

test("a total change during pagination invalidates the snapshot", async () => {
  const posts = Array.from({ length: 101 }, (_, index) => post(index + 1));
  const transport = fakeTransport({ posts, totalsByPage: { 1: 101, 2: 102 } });
  await assert.rejects(
    runArchiveInventory(createInventoryClient({ fetchImpl: transport.fetchImpl }), {
      now: clock(),
    }),
    (error: unknown) => error instanceof InventoryIntegrityError && error.code === "SOURCE_CHANGED",
  );
});

test("a fetched/reported post mismatch is explicit", async () => {
  const transport = fakeTransport({ posts: [post(1)], reportedTotal: 2 });
  await assert.rejects(
    runArchiveInventory(createInventoryClient({ fetchImpl: transport.fetchImpl }), {
      now: clock(),
    }),
    (error: unknown) =>
      error instanceof InventoryIntegrityError && error.code === "FETCHED_TOTAL_MISMATCH",
  );
});

test("post page cap is enforced before following excess pages", async () => {
  const client = createInventoryClient({
    fetchImpl: async () =>
      response([post(1)], {
        "x-wp-total": "1",
        "x-wp-totalpages": String(INVENTORY_MAX_POST_PAGES + 1),
      }),
  });
  await assert.rejects(
    runArchiveInventory(client, { now: clock() }),
    (error: unknown) => error instanceof InventoryIntegrityError && error.code === "PAGE_CAP",
  );
});

test("record cap is hard bounded", async () => {
  const transport = fakeTransport({ posts: [post(1)], reportedTotal: INVENTORY_MAX_POSTS + 1 });
  await assert.rejects(
    runArchiveInventory(createInventoryClient({ fetchImpl: transport.fetchImpl }), {
      now: clock(),
    }),
    (error: unknown) => error instanceof InventoryIntegrityError && error.code === "RECORD_CAP",
  );
});

test("timeout and retry settings reject values outside approved bounds", () => {
  for (const timeoutMs of [0, 30_001]) assert.throws(() => createInventoryClient({ timeoutMs }));
  for (const retries of [-1, 3]) assert.throws(() => createInventoryClient({ retries }));
});

test("transient failures use bounded exponential backoff", async () => {
  const waits: number[] = [];
  let count = 0;
  const client = createInventoryClient({
    sleep: async (ms) => void waits.push(ms),
    fetchImpl: async () =>
      ++count < 3
        ? response({}, {}, 503)
        : response([], { "x-wp-total": "0", "x-wp-totalpages": "0" }),
  });
  await client.postsPage(1, 100);
  assert.equal(count, 3);
  assert.deepEqual(waits, [300, 600]);
});

test("redirects are refused and never followed", async () => {
  let init: RequestInit | undefined;
  const client = createInventoryClient({
    retries: 0,
    fetchImpl: async (_input, value) => {
      init = value;
      return new Response("", { status: 302, headers: { location: "https://evil.example/" } });
    },
  });
  await assert.rejects(client.postsPage(1, 100), /HTTP 302/);
  assert.equal(init?.redirect, "error");
});

test("all transport operations are unauthenticated GETs to allowlisted public collections", async () => {
  const { calls } = await inventory();
  const allowed = new Set(["posts", "categories", "tags", "media"]);
  assert.ok(calls.length > 0);
  for (const call of calls) {
    assert.equal(call.url.origin, "https://mmeditorial.com.br");
    assert.ok(allowed.has(call.url.pathname.split("/").at(-1)!));
    assert.equal(call.init?.method, "GET");
    assert.equal(call.init?.credentials, "omit");
    assert.equal(call.init?.redirect, "error");
    assert.equal(call.init?.headers && "Authorization" in call.init.headers, false);
  }
  assert.equal(
    calls.some((call) => call.url.pathname.includes("users")),
    false,
  );
});

test("source origin validation rejects HTTP, credentials, query, fragment and foreign origins", () => {
  assert.equal(assertInventorySource(INVENTORY_SOURCE_SITE), INVENTORY_SOURCE_SITE);
  for (const value of [
    "http://mmeditorial.com.br/",
    "https://user:pass@mmeditorial.com.br/",
    "https://mmeditorial.com.br/?x=1",
    "https://mmeditorial.com.br/#x",
    "https://www.mmeditorial.com.br/",
    "https://evil.example/",
  ])
    assert.throws(() => assertInventorySource(value));
});

test("response-size cap applies to declared and streamed bodies", async () => {
  const declared = createInventoryClient({
    retries: 0,
    maxResponseBytes: 8,
    fetchImpl: async () => new Response("[]", { headers: { "content-length": "9" } }),
  });
  await assert.rejects(declared.postsPage(1, 100), /exceeds 8 byte/);
  const streamed = createInventoryClient({
    retries: 0,
    maxResponseBytes: 2,
    fetchImpl: async () => new Response("[{}]"),
  });
  await assert.rejects(streamed.postsPage(1, 100), /exceeds 2 byte/);
});

test("retry attempts consume the hard HTTP request budget", async () => {
  let calls = 0;
  const client = createInventoryClient({
    maxRequests: 2,
    retries: 2,
    sleep: async () => undefined,
    fetchImpl: async () => {
      calls += 1;
      return calls === 1
        ? response({}, {}, 503)
        : response([], { "x-wp-total": "0", "x-wp-totalpages": "0" });
    },
  });

  await client.postsPage(1, 100);
  assert.equal(calls, 2);
  assert.equal(client.requests.length, 2);
  assert.deepEqual(
    client.requests.map(({ attempt }) => attempt),
    [1, 2],
  );
});

test("snapshot request and retry counts represent recorded HTTP attempts", async () => {
  const transport = fakeTransport();
  let calls = 0;
  const client = createInventoryClient({
    sleep: async () => undefined,
    fetchImpl: async (input, init) => {
      calls += 1;
      if (calls === 1) return response({}, {}, 503);
      return transport.fetchImpl(input, init);
    },
  });

  const snapshot = await runArchiveInventory(client, { now: clock() });
  assert.equal(snapshot.summary.requestCount, calls);
  assert.equal(snapshot.summary.requestCount, client.requests.length);
  assert.equal(snapshot.summary.retryCount, 1);
});

test("the final allowed HTTP attempt executes and the next is rejected before fetch", async () => {
  let calls = 0;
  const client = createInventoryClient({
    maxRequests: 2,
    retries: 0,
    fetchImpl: async () => {
      calls += 1;
      return response([], { "x-wp-total": "0", "x-wp-totalpages": "0" });
    },
  });

  await client.postsPage(1, 100);
  await client.mediaLibraryTotal();
  assert.equal(calls, 2);
  assert.equal(client.requests.length, 2);
  await assert.rejects(client.postsPage(1, 100), /hard HTTP request-attempt cap/);
  assert.equal(calls, 2);
  assert.equal(client.requests.length, 2);
});

test("maxRequests one prevents a retry from issuing a second HTTP request", async () => {
  let calls = 0;
  const client = createInventoryClient({
    maxRequests: 1,
    retries: 2,
    sleep: async () => undefined,
    fetchImpl: async () => {
      calls += 1;
      return response({}, {}, 503);
    },
  });

  await assert.rejects(client.postsPage(1, 100), /hard HTTP request-attempt cap/);
  assert.equal(calls, 1);
  assert.equal(client.requests.length, 1);
  assert.equal(client.requests[0]?.attempt, 1);
  assert.equal(client.requests[0]?.status, 503);
});

test("successful requests still record one actual HTTP attempt", async () => {
  let calls = 0;
  const client = createInventoryClient({
    fetchImpl: async () => {
      calls += 1;
      return response([], { "x-wp-total": "0", "x-wp-totalpages": "0" });
    },
  });

  await client.postsPage(1, 100);
  assert.equal(calls, 1);
  assert.deepEqual(client.requests, [
    {
      endpoint: "posts",
      url: client.requests[0]?.url,
      attempt: 1,
      status: 200,
      bytes: 2,
      error: null,
    },
  ]);
});

test("referenced WordPress categories and tags resolve without Organization inference", async () => {
  const { snapshot } = await inventory();
  const foton = snapshot.taxonomy.find((row) => row.kind === "category" && row.name === "Foton");
  assert.equal(foton?.associations, 3);
  assert.equal(foton?.resolved, true);
  assert.equal("organizations" in snapshot, false);
  assert.equal(JSON.stringify(snapshot.taxonomy).includes("current-client"), false);
});

test("numeric author IDs are counted without querying user profiles", async () => {
  const { snapshot, calls } = await inventory();
  assert.equal(snapshot.summary.distinctAuthorIds, 2);
  assert.deepEqual(snapshot.summary.authorPostCountDistribution, [2, 1]);
  assert.equal(
    calls.some((call) => call.url.pathname.includes("users")),
    false,
  );
});

test("featured-media associations and empty alt are measured independently", async () => {
  const { snapshot } = await inventory();
  assert.equal(snapshot.summary.postsWithFeaturedMedia, 1);
  assert.equal(snapshot.summary.postsWithoutFeaturedMedia, 2);
  assert.equal(snapshot.summary.uniqueFeaturedMedia, 1);
  assert.equal(snapshot.featuredMedia[0]?.postAssociations, 1);
  assert.equal(snapshot.featuredMedia[0]?.altPresent, false);
  assert.equal(snapshot.summary.featuredMediaWithoutAlt, 1);
});

test("unresolved featured media remains explicit", async () => {
  const source = post(1);
  source.featured_media = 999;
  const { snapshot } = await inventory({ posts: [source], mediaRows: [] });
  assert.equal(snapshot.summary.unresolvedFeaturedMedia, 1);
  assert.equal(snapshot.featuredMedia[0]?.resolved, false);
  assert.ok(snapshot.summary.issues.some((issue) => issue.code === "FEATURED_MEDIA_UNRESOLVED"));
});

test("media-library total uses one metadata record and never downloads bytes", async () => {
  const { snapshot, calls } = await inventory({ mediaLibraryTotal: 777 });
  assert.equal(snapshot.summary.mediaLibraryTotal, 777);
  const totalCall = calls.find(
    (call) => call.url.pathname.endsWith("/media") && !call.url.searchParams.has("include"),
  );
  assert.equal(totalCall?.url.searchParams.get("per_page"), "1");
  assert.equal(
    calls.some((call) => call.url.pathname.includes("wp-content")),
    false,
  );
});

test("HTML body features use parsed structure and keep [pro] distinct from a known shortcode", () => {
  const row = analyzeInventoryBody(
    1,
    '<!-- wp:paragraph --><h2>H</h2><p style="x:y">Page 1/2 [pro] [gallery ids="1"]</p><ul><li>A</li></ul><blockquote>B</blockquote><table><tr><td>C</td></tr></table><img src="x"><iframe src="https://vimeo.com/1"></iframe><script>x()</script>',
  );
  assert.equal(row.headings, 1);
  assert.equal(row.lists, 1);
  assert.equal(row.blockquotes, 1);
  assert.equal(row.tables, 1);
  assert.equal(row.images, 1);
  assert.equal(row.vimeoEmbeds, 1);
  assert.equal(row.recognizedShortcodes, 1);
  assert.equal(row.bracketConstructs, 2);
  assert.equal(row.pageMarkers, 1);
  assert.equal(row.gutenbergComments, 1);
  assert.ok(row.activeMarkup > 0);
});

test("generated rows and files never persist raw article body HTML", async () => {
  const rawMarker = '<script data-private="raw-marker">execute()</script>';
  const source = post(16905);
  source.content.rendered = `<p>Visible fact</p>${rawMarker}`;
  const { snapshot } = await inventory({ posts: [source] });
  assert.equal(JSON.stringify(snapshot).includes(rawMarker), false);
  const directory = await mkdtemp(join(tmpdir(), "mm-inventory-"));
  try {
    await writeInventoryArtifacts(snapshot, directory);
    for (const file of [
      "archive-summary.json",
      "posts.csv",
      "body-features.csv",
      "request-log.json",
    ])
      assert.equal((await readFile(join(directory, file), "utf8")).includes(rawMarker), false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("legacy URLs are validated without assigning replacement paths", async () => {
  const valid = post(1);
  const foreign = post(2);
  foreign.link = "https://foreign.example/story/";
  const invalid = post(3);
  invalid.link = "not a url";
  const { snapshot } = await inventory({ posts: [valid, foreign, invalid] });
  assert.deepEqual(
    snapshot.posts.map((row) => row.urlStatus),
    ["valid", "foreign-origin", "invalid"],
  );
  assert.equal(snapshot.summary.uniqueLegacyPaths, 1);
  assert.equal(snapshot.summary.foreignLegacyUrls, 1);
  assert.equal(snapshot.summary.invalidLegacyUrls, 1);
  assert.equal("canonicalPath" in snapshot.posts[0]!, false);
});

test("duplicate paths and slugs are reported rather than deduplicated", async () => {
  const one = post(1);
  const two = post(2);
  two.slug = one.slug;
  two.link = one.link;
  const { snapshot } = await inventory({ posts: [one, two] });
  assert.equal(snapshot.posts.length, 2);
  assert.equal(snapshot.summary.duplicateLegacyPaths, 1);
  assert.equal(snapshot.summary.duplicateSlugs, 1);
});

test("same responses and injected times produce deterministic sorted output", async () => {
  const posts = [post(16912), post(16905), post(16908)];
  const a = (await inventory({ posts })).snapshot;
  const b = (await inventory({ posts: [...posts].reverse() })).snapshot;
  assert.deepEqual(a, b);
  assert.deepEqual(
    a.posts.map((row) => row.id),
    [16905, 16908, 16912],
  );
});

test("migration cutoff cohorts are exact and neutral", async () => {
  const posts = [post(1, 2019), post(2, 2020), post(3, 2022), post(4, 2024), post(5, 2025)];
  const { snapshot } = await inventory({ posts });
  assert.deepEqual(snapshot.summary.scopeCohorts, {
    entireArchive: 5,
    from2020: 4,
    from2022: 3,
    from2024: 2,
    from2025: 1,
    latest24Months: 1,
    latest24MonthsCutoff: "2024-09-04T22:00:01.000Z",
  });
});

test("known pilot IDs are located without mutating their fixtures", async () => {
  const { snapshot } = await inventory();
  assert.deepEqual(snapshot.summary.knownPilotIdsFound, [16905, 16908, 16912]);
  assert.deepEqual(
    SAMPLE.map((item) => item.id),
    [16912, 16908, 16905, 12365, 11323, 11332, 11319, 11340],
  );
});

test("human report labels taxonomy as legacy facts and disclaims business semantics", async () => {
  const report = renderInventoryReport((await inventory()).snapshot);
  assert.match(report, /Taxonomia legada do WordPress/);
  assert.match(report, /não estabelecem cliente atual\/histórico/);
  assert.match(report, /não comprova direitos de reutilização/);
  assert.match(report, /não uma verdade permanente/);
});
