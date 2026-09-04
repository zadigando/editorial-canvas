import assert from "node:assert/strict";
import { test } from "node:test";
import { createReadClient } from "../tools/wordpress-probe/read-client.ts";
import { runProbe } from "../tools/wordpress-probe/probe.ts";
import { SAMPLE } from "../tools/wordpress-probe/sample.ts";
import { wpPost, wpMedia, wpTerms, sampleEntry, extractionTime } from "./fixtures/wordpress.ts";
const site = "https://mmeditorial.com.br/";
const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers });
function fakeClient(
  overrides: { posts?: Map<number, unknown>; badMedia?: boolean; failPost?: number } = {},
) {
  const urls: string[] = [];
  const client = createReadClient({
    baseUrl: site,
    retries: 0,
    fetchImpl: async (input, init) => {
      const url = new URL(String(input));
      urls.push(url.href);
      assert.equal(init?.method, "GET");
      assert.equal(init?.credentials, "omit");
      assert.equal(init?.redirect, "error");
      const match = /\/posts\/(\d+)$/.exec(url.pathname);
      if (match) {
        const id = Number(match[1]);
        return id === overrides.failPost
          ? json({}, 503)
          : json(overrides.posts?.has(id) ? overrides.posts.get(id) : wpPost(id));
      }
      if (url.pathname.endsWith("/media"))
        return json(overrides.badMedia ? [{ id: 11326 }] : [wpMedia()], 200, {
          "X-WP-Total": "1",
          "X-WP-TotalPages": "1",
        });
      if (url.pathname.endsWith("/categories"))
        return json(wpTerms.filter((term) => term.taxonomy === "category"));
      if (url.pathname.endsWith("/tags"))
        return json(wpTerms.filter((term) => term.taxonomy === "post_tag"));
      throw new Error("Unexpected request: " + url.href);
    },
  });
  return { client, urls };
}
test("read client exposes GET-only public allowlist with no auth and explicit view context", async () => {
  const { client, urls } = fakeClient();
  const result = await client.post(16905);
  assert.equal(new URL(result.url).searchParams.get("context"), "view");
  assert.equal(new URL(result.url).searchParams.get("_embed"), "wp:featuredmedia,wp:term");
  assert.deepEqual(Object.keys(client).sort(), [
    "attempts",
    "media",
    "post",
    "sourceSite",
    "terms",
  ]);
  assert.equal(urls.length, 1);
});
test("client validates IDs, base URL and hard request/retry limits before fetching", () => {
  const { client, urls } = fakeClient();
  for (const id of [0, -1, NaN, 1.2, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => client.post(id));
  for (const ids of [[], [1, 1], Array.from({ length: 21 }, (_, i) => i + 1)])
    assert.throws(() => client.media(ids));
  for (const baseUrl of [
    "http://mmeditorial.com.br/",
    "https://user:pass@mmeditorial.com.br/",
    site + "?context=edit",
    site + "#x",
  ])
    assert.throws(() => createReadClient({ baseUrl }));
  assert.throws(() => createReadClient({ baseUrl: site, retries: 3 }));
  assert.equal(urls.length, 0);
});
test("transient HTTP 503 retries bounded GET with backoff and records failed attempt", async () => {
  let calls = 0;
  const waits: number[] = [];
  const client = createReadClient({
    baseUrl: site,
    sleep: async (ms) => {
      waits.push(ms);
    },
    fetchImpl: async () => (++calls < 3 ? json({}, 503) : json(wpPost())),
  });
  await client.post(16905);
  assert.deepEqual(waits, [250, 500]);
  assert.equal(calls, 3);
  assert.deepEqual(
    client.attempts.map((a) => a.status),
    [503, 503, 200],
  );
});
test("404/401 errors are explicit and not retried or bypassed", async () => {
  for (const status of [404, 401]) {
    const client = createReadClient({ baseUrl: site, fetchImpl: async () => json({}, status) });
    await assert.rejects(client.post(16905), new RegExp(`HTTP ${status}`));
    assert.equal(client.attempts.length, 1);
  }
});
test("network timeouts are recorded and stop after bounded retries", async () => {
  const client = createReadClient({
    baseUrl: site,
    retries: 1,
    sleep: async () => {},
    fetchImpl: async () => {
      throw new DOMException("timeout", "TimeoutError");
    },
  });
  await assert.rejects(client.post(16905), /timeout/);
  assert.equal(client.attempts.length, 2);
  assert.ok(client.attempts.every((a) => a.status === null));
});
test("timeout signal reaches transport and aborted GET is not left waiting", async () => {
  const client = createReadClient({
    baseUrl: site,
    timeoutMs: 5,
    retries: 0,
    fetchImpl: async (_input, init) =>
      new Promise((_resolve, reject) => {
        const keepAlive = setTimeout(() => reject(Error("timeout signal did not arrive")), 500);
        init?.signal?.addEventListener(
          "abort",
          () => {
            clearTimeout(keepAlive);
            reject(init.signal?.reason);
          },
          { once: true },
        );
      }),
  });
  await assert.rejects(client.post(16905), /timeout/i);
  assert.equal(client.attempts.length, 1);
});
test("REST pagination metadata is retained without automatically traversing pages", async () => {
  const client = createReadClient({
    baseUrl: site,
    fetchImpl: async () =>
      json([wpMedia()], 200, { "X-WP-Total": "1292", "X-WP-TotalPages": "646" }),
  });
  const result = await client.media([11326]);
  assert.equal(result.total, 1292);
  assert.equal(result.totalPages, 646);
  assert.equal(client.attempts.length, 1);
});
test("invalid JSON, redirects and oversized responses cannot be treated as successful data", async () => {
  for (const response of [
    new Response("not JSON"),
    new Response("", { status: 302, headers: { location: site + "wp-admin/" } }),
    new Response("", { headers: { "content-length": "99999999" } }),
  ]) {
    const client = createReadClient({ baseUrl: site, fetchImpl: async () => response });
    await assert.rejects(client.post(16905));
    assert.equal(client.attempts.length, 1);
  }
});
test("batch isolates malformed post and preserves its original response for staging review", async () => {
  const { client } = fakeClient({ posts: new Map([[1, null]]) });
  const result = await runProbe(client, [sampleEntry(1), sampleEntry(2)], extractionTime);
  assert.equal(result.report.summary.fetched, 2);
  assert.equal(result.report.summary.staged, 1);
  assert.equal(result.report.summary.candidates, 1);
  assert.deepEqual(result.report.summary.unresolved, [1]);
  assert.equal(result.raw.responses[0]?.response.data, null);
  assert.ok(result.report.diagnostics.some((d) => d.code === "SOURCE_SHAPE"));
});
test("post fetch failure does not abort remaining records", async () => {
  const { client } = fakeClient({ failPost: 1 });
  const { report } = await runProbe(client, [sampleEntry(1), sampleEntry(2)], extractionTime);
  assert.equal(report.summary.fetched, 1);
  assert.equal(report.summary.httpFailures, 1);
  assert.equal(report.summary.candidates, 1);
  assert.ok(report.diagnostics.some((d) => d.code === "SOURCE_FETCH" && d.postId === 1));
});
test("malformed media metadata is reported without inventing an asset or aborting post analysis", async () => {
  const { report } = await runProbe(
    fakeClient({ badMedia: true }).client,
    [sampleEntry()],
    extractionTime,
  );
  assert.equal(report.summary.candidates, 1);
  assert.equal(report.summary.mediaRecords, 0);
  assert.ok(report.diagnostics.some((d) => d.code === "MEDIA_METADATA_INVALID"));
});
test("probe inventories metadata only, never fetches inline images/iframes/authors or public HTML", async () => {
  const raw = wpPost();
  raw.content.rendered += '<iframe src="https://youtube.com/embed/test"></iframe>';
  const { client, urls } = fakeClient({ posts: new Map([[raw.id, raw]]) });
  await runProbe(client, [sampleEntry()], extractionTime);
  assert.ok(
    urls.every((url) =>
      /^https:\/\/mmeditorial\.com\.br\/wp-json\/wp\/v2\/(posts\/\d+|media|categories|tags)\?/.test(
        url,
      ),
    ),
  );
  assert.equal(urls.length, 4);
});
test("domain snapshot validation is actually applied and exposes URL collisions across valid candidates", async () => {
  const a = wpPost(1),
    b = wpPost(2);
  b.link = a.link;
  const { report } = await runProbe(
    fakeClient({
      posts: new Map([
        [1, a],
        [2, b],
      ]),
    }).client,
    [sampleEntry(1), sampleEntry(2)],
    extractionTime,
  );
  assert.equal(report.summary.candidates, 2);
  assert.equal(report.domainSnapshot.valid, false);
  assert.ok(report.domainSnapshot.diagnostics.some((d) => d.code === "duplicate-public-path"));
  assert.ok(report.diagnostics.some((d) => d.code === "INVALID_DOMAIN_CANDIDATE"));
});
test("offline repeated probe has identical staging keys/report for unchanged inputs and injected clock", async () => {
  const a = await runProbe(fakeClient().client, [sampleEntry()], extractionTime);
  const b = await runProbe(fakeClient().client, [sampleEntry()], extractionTime);
  assert.deepEqual(a, b);
  assert.ok(a.report.publicationChecks.every((p) => p.decision.outcome === "denied"));
});
test("duplicate-title batch retains both valid Articles and never merges their IDs", async () => {
  const { report } = await runProbe(
    fakeClient().client,
    [sampleEntry(1), sampleEntry(2)],
    extractionTime,
  );
  assert.equal(report.summary.candidates, 2);
  assert.equal(report.domainSnapshot.valid, true);
  assert.equal(report.summary.diagnosticCounts["DUPLICATE_TITLE_CANDIDATE"], 2);
});
test("sample is exactly eight fixed IDs; duplicate IDs and oversize batches are rejected before network", async () => {
  assert.deepEqual(
    SAMPLE.map((item) => item.id),
    [16912, 16908, 16905, 12365, 11323, 11332, 11319, 11340],
  );
  const { client, urls } = fakeClient();
  await assert.rejects(runProbe(client, [sampleEntry(), sampleEntry()], extractionTime));
  await assert.rejects(
    runProbe(
      client,
      Array.from({ length: 13 }, (_, i) => sampleEntry(i + 1)),
      extractionTime,
    ),
  );
  assert.equal(urls.length, 0);
});
test("blocked body keeps raw staging and does not stop another unresolved-kind body", async () => {
  const a = wpPost(1),
    b = wpPost(2);
  a.content.rendered = '<p>Keep prose</p><object data="https://example.com/file">Fallback</object>';
  b.content.rendered = "<p>Independent body [pro]</p>";
  const selected = [
    sampleEntry(1),
    {
      ...sampleEntry(2),
      classification: {
        status: "unresolved" as const,
        basis: "Needs editorial review",
      },
    },
  ];
  const { raw, report } = await runProbe(
    fakeClient({
      posts: new Map([
        [1, a],
        [2, b],
      ]),
    }).client,
    selected,
    extractionTime,
  );
  assert.equal(raw.stages.length, 2);
  assert.equal(raw.stages[0]?.raw.content.rendered, a.content.rendered);
  assert.deepEqual(
    report.bodyNormalizations.map((r) => [r.postId, r.result.status]),
    [
      [1, "blocked"],
      [2, "complete"],
    ],
  );
  assert.deepEqual(report.summary.unresolved, [2]);
  assert.ok(report.publicationChecks.every((p) => p.decision.outcome === "denied"));
});
