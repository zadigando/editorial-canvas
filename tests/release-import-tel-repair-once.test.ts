import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, readdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { createEditorialServices } from "../src/server/editorial/runtime/services.ts";
import worker, { type Env } from "../tools/release-import/tel-repair-once/worker.ts";
import {
  validateTargetSet,
  targetSetDigest,
  CONFIRM_APPLY_TOKEN,
  type RepairResponseBody,
} from "../tools/release-import/tel-repair-once/protocol.ts";
import {
  SEQUENCE_1_GOLD_CONTENT_ID,
  type BatchIdentityEntry,
} from "../tools/release-import/batch-identity.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";

// ---------------------------------------------------------------------------
// Synthetic fixtures ONLY — never real MM Editorial email body/contact copy.
// ---------------------------------------------------------------------------

const TOKEN = "synthetic-test-token";

function syntheticTargets(): BatchIdentityEntry[] {
  const targets: BatchIdentityEntry[] = [{ sequence: 1, contentId: SEQUENCE_1_GOLD_CONTENT_ID }];
  for (let seq = 2; seq <= 23; seq++)
    targets.push({
      sequence: seq,
      contentId: `release-import:synthetic-${seq.toString().padStart(2, "0")}`,
    });
  return targets;
}

async function bodyFor(
  targets: BatchIdentityEntry[],
  extra: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  return { targets, expectedDigest: await targetSetDigest(targets), ...extra };
}

const contactDocument = (phoneLine: string): EditorialDocument => ({
  version: 2,
  blocks: [
    { type: "paragraph", content: [{ type: "text", text: "Contatos de imprensa:" }] },
    { type: "paragraph", content: [{ type: "text", text: phoneLine }] },
  ],
});

async function withWorkerFixture() {
  const local = await withEphemeralLocalD1();
  const services = createEditorialServices(local.db);
  const env: Env = { EDITORIAL_DB: local.db, RELEASE_TEL_REPAIR_TOKEN: TOKEN };
  const call = (path: string, body: unknown, token = TOKEN) =>
    worker.fetch(
      new Request(`https://tel-repair.local${path}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
      env,
    );
  return { local, services, env, call, close: local.close };
}

// ---------------------------------------------------------------------------
// Auth / route gates
// ---------------------------------------------------------------------------

test("01 unauthorized request is rejected before D1 is ever touched", async () => {
  let reads = 0;
  const env: Env = {
    get EDITORIAL_DB(): never {
      reads++;
      throw new Error("private");
    },
    RELEASE_TEL_REPAIR_TOKEN: TOKEN,
  };
  const body = await bodyFor(syntheticTargets());
  const noAuth = await worker.fetch(
    new Request("https://tel-repair.local/dry-run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    env,
  );
  assert.equal(noAuth.status, 401);
  const wrongToken = await worker.fetch(
    new Request("https://tel-repair.local/dry-run", {
      method: "POST",
      headers: { authorization: "Bearer wrong", "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    env,
  );
  assert.equal(wrongToken.status, 401);
  assert.equal(reads, 0);
  assert.equal(noAuth.headers.get("cache-control"), "private, no-store");
});

test("10 unknown route is rejected; non-POST is rejected", async () => {
  const fixture = await withWorkerFixture();
  try {
    const unknown = await fixture.call("/frobnicate", await bodyFor(syntheticTargets()));
    assert.equal(unknown.status, 404);
    const getRequest = await worker.fetch(
      new Request("https://tel-repair.local/dry-run", {
        method: "GET",
        headers: { authorization: `Bearer ${TOKEN}` },
      }),
      fixture.env,
    );
    assert.equal(getRequest.status, 405);
  } finally {
    await fixture.close();
  }
});

// ---------------------------------------------------------------------------
// Target-set validation (shared protocol.ts — exercised via the Worker)
// ---------------------------------------------------------------------------

test("02 malformed target list is rejected", async () => {
  const fixture = await withWorkerFixture();
  try {
    for (const targets of [
      "not-an-array",
      null,
      [{ sequence: "1", contentId: SEQUENCE_1_GOLD_CONTENT_ID }],
      [{ sequence: 1 }],
      [{ contentId: SEQUENCE_1_GOLD_CONTENT_ID }],
    ]) {
      const response = await fixture.call("/dry-run", {
        targets,
        expectedDigest: "irrelevant",
      });
      assert.equal(response.status, 400, JSON.stringify(targets));
      const result = (await response.json()) as RepairResponseBody;
      assert.equal(result.ok, false);
    }
  } finally {
    await fixture.close();
  }
});

test("03 fewer or more than 23 targets is rejected", async () => {
  const fixture = await withWorkerFixture();
  try {
    const tooFew = syntheticTargets().slice(0, 22);
    const tooMany = [...syntheticTargets(), { sequence: 24, contentId: "release-import:extra" }];
    for (const targets of [tooFew, tooMany]) {
      const response = await fixture.call("/dry-run", await bodyFor(targets));
      assert.equal(response.status, 400);
      const result = (await response.json()) as RepairResponseBody;
      assert.ok(!result.ok && /exactly 23/.test(result.reason));
    }
  } finally {
    await fixture.close();
  }
});

test("04 wrong sequence set (duplicate sequence, missing another) is rejected", async () => {
  const fixture = await withWorkerFixture();
  try {
    const targets = syntheticTargets();
    // Duplicate sequence 2's slot onto sequence 3, leaving sequence 3 absent
    // — still 23 entries total, but not the set {1..23}.
    targets[2] = { ...targets[1]! };
    const response = await fixture.call("/dry-run", await bodyFor(targets));
    assert.equal(response.status, 400);
    const result = (await response.json()) as RepairResponseBody;
    assert.ok(!result.ok && /1\.\.23/.test(result.reason));
  } finally {
    await fixture.close();
  }
});

test("05 duplicate contentId across distinct sequences is rejected", async () => {
  const fixture = await withWorkerFixture();
  try {
    const targets = syntheticTargets();
    targets[5] = { sequence: targets[5]!.sequence, contentId: targets[4]!.contentId };
    const response = await fixture.call("/dry-run", await bodyFor(targets));
    assert.equal(response.status, 400);
    const result = (await response.json()) as RepairResponseBody;
    assert.ok(!result.ok && /Duplicate contentId/.test(result.reason));
  } finally {
    await fixture.close();
  }
});

test("06 wrong sequence-1 gold contentId is rejected", async () => {
  const fixture = await withWorkerFixture();
  try {
    const targets = syntheticTargets();
    targets[0] = { sequence: 1, contentId: "not-the-gold-id" };
    const response = await fixture.call("/dry-run", await bodyFor(targets));
    assert.equal(response.status, 400);
    const result = (await response.json()) as RepairResponseBody;
    assert.ok(!result.ok && /Sequence 1 contentId/.test(result.reason));
  } finally {
    await fixture.close();
  }
});

test("target-set digest mismatch is rejected (defense in depth beyond shape validation)", async () => {
  const fixture = await withWorkerFixture();
  try {
    const response = await fixture.call(
      "/dry-run",
      await bodyFor(syntheticTargets(), { expectedDigest: "0".repeat(64) }),
    );
    assert.equal(response.status, 409);
    const result = (await response.json()) as RepairResponseBody;
    assert.ok(!result.ok && /digest/i.test(result.reason));
  } finally {
    await fixture.close();
  }
});

test("no generic arbitrary-content target discovery exists in worker.ts", () => {
  const content = readFileSync(
    new URL("../tools/release-import/tel-repair-once/worker.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(
    content,
    /drafts\.list\(|adminList|\.list\(\s*"release"|type\s*===\s*"release"/,
  );
});

// ---------------------------------------------------------------------------
// /dry-run and /apply invoke the shared core correctly.
// ---------------------------------------------------------------------------

test("07 /dry-run invokes the core in dry-run mode: reports would-change and never mutates the draft", async () => {
  const fixture = await withWorkerFixture();
  try {
    const contentId = "release-import:synthetic-02";
    await fixture.services.drafts.create({
      contentId,
      kind: "release",
      now: "2026-09-17T12:00:00Z",
      document: contactDocument("Tel: +55 11 90000-0000"),
      metadata: {
        title: "seq2",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
    });
    const before = await fixture.services.drafts.get(contentId);
    const targets: BatchIdentityEntry[] = [{ sequence: 1, contentId: SEQUENCE_1_GOLD_CONTENT_ID }];
    for (let seq = 2; seq <= 23; seq++)
      targets.push({
        sequence: seq,
        contentId: seq === 2 ? contentId : `release-import:synthetic-${seq}`,
      });
    const response = await fixture.call("/dry-run", await bodyFor(targets));
    assert.equal(response.status, 200);
    const result = (await response.json()) as RepairResponseBody;
    assert.ok(result.ok);
    if (!result.ok) return;
    assert.equal(result.mode, "dry-run");
    const item = result.items.find((i) => i.contentId === contentId)!;
    assert.equal(item.status, "would-change");
    if (item.status === "would-change") assert.deepEqual(item.newHrefs, ["tel:+5511900000000"]);
    const after = await fixture.services.drafts.get(contentId);
    assert.deepEqual(after, before);
  } finally {
    await fixture.close();
  }
});

test("08 /apply without exact confirmation is rejected before any mutation", async () => {
  const fixture = await withWorkerFixture();
  try {
    const contentId = "release-import:synthetic-02";
    await fixture.services.drafts.create({
      contentId,
      kind: "release",
      now: "2026-09-17T12:00:00Z",
      document: contactDocument("Tel: +55 21 90000-1111"),
      metadata: {
        title: "seq2",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
    });
    const before = await fixture.services.drafts.get(contentId);
    for (const confirm of [undefined, "wrong-token", CONFIRM_APPLY_TOKEN.toLowerCase()]) {
      const response = await fixture.call(
        "/apply",
        await bodyFor(syntheticTargets(), confirm !== undefined ? { confirm } : {}),
      );
      assert.equal(response.status, 400);
      const result = (await response.json()) as RepairResponseBody;
      assert.ok(!result.ok && /confirm/.test(result.reason));
    }
    const after = await fixture.services.drafts.get(contentId);
    assert.deepEqual(after, before);
  } finally {
    await fixture.close();
  }
});

test("09 /apply with correct confirmation invokes the core in apply mode and saves the draft", async () => {
  const fixture = await withWorkerFixture();
  try {
    const contentId = "release-import:synthetic-03";
    await fixture.services.drafts.create({
      contentId,
      kind: "release",
      now: "2026-09-17T12:00:00Z",
      document: contactDocument("Tel: +55 31 90000-2222"),
      metadata: {
        title: "seq3",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
    });
    const targets: BatchIdentityEntry[] = [{ sequence: 1, contentId: SEQUENCE_1_GOLD_CONTENT_ID }];
    for (let seq = 2; seq <= 23; seq++)
      targets.push({
        sequence: seq,
        contentId: seq === 3 ? contentId : `release-import:synthetic-${seq}`,
      });
    const response = await fixture.call(
      "/apply",
      await bodyFor(targets, { confirm: CONFIRM_APPLY_TOKEN }),
    );
    assert.equal(response.status, 200);
    const result = (await response.json()) as RepairResponseBody;
    assert.ok(result.ok);
    if (!result.ok) return;
    assert.equal(result.mode, "apply");
    const item = result.items.find((i) => i.contentId === contentId)!;
    assert.equal(item.status, "changed");
    const draft = await fixture.services.drafts.get(contentId);
    assert.equal(draft?.version, 2);
    const block = draft?.document.blocks[1];
    assert.ok(block && block.type === "paragraph");
    assert.deepEqual(block.content, [
      { type: "text", text: "Tel: " },
      {
        type: "link",
        href: "tel:+5531900002222",
        children: [{ type: "text", text: "+55 31 90000-2222" }],
      },
    ]);
  } finally {
    await fixture.close();
  }
});

// ---------------------------------------------------------------------------
// Worker config — static assertions, no D1/network involved.
// ---------------------------------------------------------------------------

function readWranglerConfig(): string {
  return readFileSync(
    new URL("../tools/release-import/tel-repair-once/wrangler.jsonc", import.meta.url),
    "utf8",
  );
}
type WranglerJsonConfig = {
  name: string;
  account_id: string;
  workers_dev: boolean;
  routes?: unknown;
  migrations?: unknown;
  vars?: unknown;
  d1_databases: { binding: string; database_name: string; database_id: string }[];
  r2_buckets?: unknown;
};
function parseWranglerConfig(raw: string): WranglerJsonConfig {
  const stripped = raw.replace(/\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1");
  return JSON.parse(stripped) as WranglerJsonConfig;
}

test("temporary Worker config names ONLY the approved production D1, uses the approved account, workers.dev only, and binds no R2", () => {
  const json = parseWranglerConfig(readWranglerConfig());
  assert.equal(json.name, "mm-editorial-release-tel-repair-once");
  assert.equal(json.account_id, "7c8a4be2dabda94421a2b5c324182209");
  assert.equal(json.workers_dev, true);
  assert.deepEqual(json.routes, undefined);
  assert.deepEqual(json.migrations, undefined);
  assert.deepEqual(json.r2_buckets, undefined);
  const d1 = json.d1_databases;
  assert.equal(d1.length, 1);
  assert.equal(d1[0]!.binding, "EDITORIAL_DB");
  assert.equal(d1[0]!.database_name, "mm-editorial-production");
  assert.equal(d1[0]!.database_id, "2b7740a3-4e23-478c-bedb-e59b66ee186e");
});

test("temporary Worker config contains no staging resource, no secret values, and cannot deploy over mm-editorial", () => {
  const raw = readWranglerConfig();
  assert.doesNotMatch(raw, /mm-editorial-staging/);
  assert.doesNotMatch(raw, /RELEASE_TEL_REPAIR_TOKEN\s*[":=]/);
  const json = parseWranglerConfig(raw);
  assert.notEqual(json.name, "mm-editorial");
  assert.equal(json.vars, undefined);
});

test("only worker.ts under tools/release-import/tel-repair-once/ may VALUE-import server/editorial or wrangler code — protocol.ts and client-cli.ts stay mutation-incapable", () => {
  const dir = new URL("../tools/release-import/tel-repair-once/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && f !== "worker.ts");
  const importLine = /^import[^\n]*from\s+["'][^"']+["'];?$/gm;
  const forbidden = /server\/editorial\/(persistence|admin|runtime|db)|wrangler|d1-types|r2-types/;
  for (const file of files) {
    const content = readFileSync(new URL(file, dir), "utf8");
    for (const line of content.match(importLine) ?? []) {
      if (/^import\s+type\b/.test(line)) continue;
      assert.doesNotMatch(line, forbidden, `${file} must not VALUE-import D1/server code: ${line}`);
    }
  }
});

// ---------------------------------------------------------------------------
// Local validateTargetSet() — the exact function both sides share.
// ---------------------------------------------------------------------------

test("validateTargetSet accepts the canonical 23-entry set and computes a stable digest", async () => {
  const targets = syntheticTargets();
  const result = await validateTargetSet(targets);
  assert.ok(result.ok);
  if (!result.ok) return;
  const digestAgain = await targetSetDigest(targets.slice().reverse());
  assert.equal(result.value.digest, digestAgain); // order-independent
});

// ---------------------------------------------------------------------------
// client-cli.ts — exercised end-to-end against the SAME in-process
// worker.fetch handler (globalThis.fetch intercepted; no real network).
// ---------------------------------------------------------------------------

async function runClientCli(argv: string[], workerUrl: string, env: Env): Promise<number> {
  const originalFetch = globalThis.fetch;
  const originalArgv = process.argv;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.startsWith(workerUrl)) return worker.fetch(new Request(url, init), env);
    return originalFetch(input as never, init);
  }) as typeof fetch;
  process.argv = ["node", "/fake/path/to/client-cli.ts", ...argv];
  process.exitCode = undefined;
  const originalLog = console.log;
  const originalError = console.error;
  console.log = () => {};
  console.error = () => {};
  try {
    await import(
      `../tools/release-import/tel-repair-once/client-cli.ts?run=${Math.random().toString(36).slice(2)}`
    );
    return process.exitCode ?? 0;
  } finally {
    globalThis.fetch = originalFetch;
    process.argv = originalArgv;
    console.log = originalLog;
    console.error = originalError;
    process.exitCode = undefined;
  }
}

function tmpIdentityLedger(entries: { sequence: number; contentId: string }[]): {
  path: string;
  dir: string;
} {
  const dir = mkdtempSync(join(tmpdir(), "mm-tel-repair-identity-"));
  const path = join(dir, "apply-ledger.json");
  writeFileSync(path, JSON.stringify({ schemaVersion: 1, entries }));
  return { path, dir };
}

test("12 client exits non-zero when the Worker reports a missing target", async () => {
  const fixture = await withWorkerFixture();
  const workerUrl = "https://tel-repair-fake.workers.dev";
  const identityEntries = syntheticTargets()
    .filter((t) => t.sequence !== 1)
    .map((t) => ({ sequence: t.sequence, contentId: t.contentId }));
  const { path: identityPath, dir: identityDir } = tmpIdentityLedger(identityEntries);
  const tokenDir = mkdtempSync(join(tmpdir(), "mm-tel-repair-token-"));
  const tokenPath = join(tokenDir, "token.txt");
  writeFileSync(tokenPath, TOKEN);
  try {
    // No drafts were ever created — every target is "missing".
    const exitCode = await runClientCli(
      ["dry-run", "--worker-url", workerUrl, "--token-file", tokenPath, "--identity", identityPath],
      workerUrl,
      fixture.env,
    );
    assert.notEqual(exitCode, 0);
  } finally {
    rmSync(identityDir, { recursive: true, force: true });
    rmSync(tokenDir, { recursive: true, force: true });
    await fixture.close();
  }
});

test("13 client exits 0 on a clean dry-run even though every item is would-change", async () => {
  const fixture = await withWorkerFixture();
  const workerUrl = "https://tel-repair-fake.workers.dev";
  const identityEntries: { sequence: number; contentId: string }[] = [];
  for (let seq = 2; seq <= 23; seq++) {
    const contentId = `release-import:synthetic-${seq}`;
    identityEntries.push({ sequence: seq, contentId });
    await fixture.services.drafts.create({
      contentId,
      kind: "release",
      now: "2026-09-17T12:00:00Z",
      document: contactDocument("Tel: +55 11 90000-0000"),
      metadata: {
        title: `seq${seq}`,
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
    });
  }
  await fixture.services.drafts.create({
    contentId: SEQUENCE_1_GOLD_CONTENT_ID,
    kind: "release",
    now: "2026-09-17T12:00:00Z",
    document: contactDocument("Tel: +55 21 90000-1111"),
    metadata: { title: "gold", organizationRefs: [], caseIds: [], eventIds: [], taxonomyRefs: [] },
  });
  const { path: identityPath, dir: identityDir } = tmpIdentityLedger(identityEntries);
  const tokenDir = mkdtempSync(join(tmpdir(), "mm-tel-repair-token-"));
  const tokenPath = join(tokenDir, "token.txt");
  writeFileSync(tokenPath, TOKEN);
  try {
    const exitCode = await runClientCli(
      ["dry-run", "--worker-url", workerUrl, "--token-file", tokenPath, "--identity", identityPath],
      workerUrl,
      fixture.env,
    );
    assert.equal(exitCode, 0);
    // Nothing mutated — dry-run never calls drafts.save.
    const draft = await fixture.services.drafts.get(SEQUENCE_1_GOLD_CONTENT_ID);
    assert.equal(draft?.version, 1);
  } finally {
    rmSync(identityDir, { recursive: true, force: true });
    rmSync(tokenDir, { recursive: true, force: true });
    await fixture.close();
  }
});
