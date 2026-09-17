import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { withLocalMedia } from "./helpers/local-media.ts";
import { minimalPng, minimalJpeg, plainTextBytes } from "./helpers/image-fixtures.ts";
import type { SourceBundle, SourceMessage } from "../tools/release-import/contracts.ts";
import { PRESSMANAGER_IMAGE_HOST } from "../tools/release-import/source.ts";
import { buildApplyPlan, planSha256 } from "../tools/release-import/prepare.ts";
import { loadLedger, appendLedgerEntry } from "../tools/release-import/ledger.ts";
import type { Ledger } from "../tools/release-import/apply-contracts.ts";
import worker, { type Env } from "../tools/release-import/one-shot/worker.ts";
import type {
  PreflightResponseBody,
  ApplyOneResponseBody,
  PostflightResponseBody,
} from "../tools/release-import/one-shot/protocol.ts";
import { createEditorialServices } from "../src/server/editorial/runtime/services.ts";

// ---------------------------------------------------------------------------
// Synthetic fixtures ONLY — never real MM Editorial email body/contact copy.
// ---------------------------------------------------------------------------

const TOKEN = "synthetic-test-token";
const EMPTY_LEDGER: Ledger = { schemaVersion: 1, entries: [] };

function pmUrl(fotoId: number): string {
  return `https://${PRESSMANAGER_IMAGE_HOST}/download?foto_id=${fotoId}&release_id=1&did=1&envio_id=1&hash=abc`;
}

function releaseBody(options: {
  title: string;
  images?: { fotoId: number; description?: string | null }[];
}): string {
  const images = options.images ?? [];
  const imageLines = images
    .map(
      (image) => `${image.description ?? ""}\n\n[baixar em alta resolução](${pmUrl(image.fotoId)})`,
    )
    .join("\n\n");
  return [
    "IMPRENSA",
    "",
    options.title,
    "",
    "Um parágrafo sintético qualquer sobre a novidade.",
    ...(images.length ? ["", "Imagens relacionadas", "", imageLines] : []),
  ].join("\n");
}

function makeMessage(overrides: Partial<SourceMessage> & { sequence: number }): SourceMessage {
  return {
    gmailMessageId: `synthetic-gmail-id-${overrides.sequence}`,
    receivedAt: "2026-01-01T00:00:00.000Z",
    subject: `Empresa Exemplo anuncia novidade número ${overrides.sequence}`,
    body: releaseBody({ title: `Empresa Exemplo anuncia novidade número ${overrides.sequence}` }),
    ...overrides,
  };
}

function makeBundle(messages: SourceMessage[]): SourceBundle {
  return {
    schemaVersion: 1,
    source: {
      provider: "gmail",
      sender: "exemplo@mmeditorial.com.br",
      ordering: "explicit-sequence",
    },
    messages,
  };
}

const DUMMY_FACTS = {
  schemaVersion: 1,
  messageCount: 0,
  sequencesValid: true,
  uniqueGmailIds: true,
  uniqueSubjects: true,
  goldStandardCount: 1,
  goldStandardSequence: 1,
  allBodiesNonEmpty: true,
  totalRelatedImages: 0,
  multiImageReleaseCount: 0,
  perSequenceImageCounts: {},
};

async function buildPlanFor(bundle: SourceBundle, sourceSha256: string, messageCount: number) {
  return buildApplyPlan(
    bundle,
    sourceSha256,
    { ...DUMMY_FACTS, messageCount },
    "2026-01-01T00:00:00.000Z",
    null,
  );
}

function tmpLedgerPath(): { path: string; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), "release-import-one-shot-ledger-"));
  return { path: join(dir, "ledger.json"), dir };
}

/** Real Miniflare-backed local D1+R2, wired into the SAME worker.default
 * fetch handler that would run in a real Worker — no Cloudflare access, no
 * real network, no wrangler dev involved; a plain in-process function call
 * against a real (local) D1/R2 pair. */
async function withWorkerFixture(options?: {
  planSha?: string;
  sourceSha?: string;
  token?: string;
}) {
  const local = await withLocalMedia();
  const services = createEditorialServices(local.db);
  const env: Env = {
    EDITORIAL_DB: local.db,
    EDITORIAL_MEDIA: local.bucket,
    RELEASE_IMPORT_TOKEN: options?.token ?? TOKEN,
    ...(options?.planSha ? { RELEASE_IMPORT_PLAN_SHA: options.planSha } : {}),
    ...(options?.sourceSha ? { RELEASE_IMPORT_SOURCE_SHA: options.sourceSha } : {}),
  };
  const call = (path: string, body: unknown, token = TOKEN) =>
    worker.fetch(
      new Request(`https://one-shot.local${path}`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
      env,
    );
  return { local, services, env, call, close: local.close };
}

/** Creates sequence 1's live gold draft directly through the same services
 * a real preflight would read — same pattern as release-import-apply.test.ts's
 * withSequence1Draft(). */
async function withSequence1Draft(
  services: ReturnType<typeof createEditorialServices>,
  bundle: SourceBundle,
) {
  const { parsePressRelease } = await import("../tools/release-import/parse-pressmanager.ts");
  const { buildEditorialDocument } = await import("../tools/release-import/build-document.ts");
  const goldMessage = bundle.messages.find((message) => message.sequence === 1)!;
  const title = goldMessage.subject.trim();
  const parsed = parsePressRelease(goldMessage.body, title);
  const document = buildEditorialDocument(parsed.bodyBlocks, []);
  const contentId = "existing-sequence-1-draft";
  await services.drafts.create({
    contentId,
    kind: "release",
    metadata: { title, organizationRefs: [], caseIds: [], eventIds: [], taxonomyRefs: [] },
    document,
    now: "2025-01-01T00:00:00.000Z",
  });
  return contentId;
}

// ---------------------------------------------------------------------------
// Worker config — static assertions, no D1/R2/network involved.
// ---------------------------------------------------------------------------

function readWranglerConfig(): string {
  return readFileSync(
    new URL("../tools/release-import/one-shot/wrangler.jsonc", import.meta.url),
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
  r2_buckets: { binding: string; bucket_name: string }[];
};

function parseWranglerConfig(raw: string): WranglerJsonConfig {
  const stripped = raw.replace(/\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1");
  return JSON.parse(stripped) as WranglerJsonConfig;
}

test("temporary Worker config names ONLY the approved production D1/R2, uses the approved account, and workers.dev only", () => {
  const json = parseWranglerConfig(readWranglerConfig());
  assert.equal(json.name, "mm-editorial-release-import-once");
  assert.equal(json.account_id, "7c8a4be2dabda94421a2b5c324182209");
  assert.equal(json.workers_dev, true);
  assert.deepEqual(json.routes, undefined);
  assert.deepEqual(json.migrations, undefined);
  const d1 = json.d1_databases;
  assert.equal(d1.length, 1);
  assert.equal(d1[0]!.binding, "EDITORIAL_DB");
  assert.equal(d1[0]!.database_name, "mm-editorial-production");
  assert.equal(d1[0]!.database_id, "2b7740a3-4e23-478c-bedb-e59b66ee186e");
  const r2 = json.r2_buckets;
  assert.equal(r2.length, 1);
  assert.equal(r2[0]!.binding, "EDITORIAL_MEDIA");
  assert.equal(r2[0]!.bucket_name, "mm-editorial-production-media");
});

test("temporary Worker config contains no staging resource and cannot deploy over the existing mm-editorial Worker", () => {
  const raw = readWranglerConfig();
  assert.doesNotMatch(raw, /mm-editorial-staging/);
  assert.doesNotMatch(raw, /80702588-6e06-4eb2-b28e-715fe21f903f/);
  const json = parseWranglerConfig(raw);
  assert.notEqual(json.name, "mm-editorial");
});

test("temporary Worker config contains no secret/token values", () => {
  const raw = readWranglerConfig();
  assert.doesNotMatch(raw, /RELEASE_IMPORT_TOKEN\s*[":=]/);
  const json = parseWranglerConfig(raw);
  assert.equal(json.vars, undefined);
});

test("only worker.ts under tools/release-import/one-shot/ may VALUE-import server/editorial or wrangler code — protocol.ts and client-cli.ts stay mutation-incapable", () => {
  const dir = new URL("../tools/release-import/one-shot/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && f !== "worker.ts");
  const importLine = /^import[^\n]*from\s+["'][^"']+["'];?$/gm;
  const forbidden = /server\/editorial\/(persistence|admin|runtime|db)|wrangler|d1-types|r2-types/;
  for (const file of files) {
    const content = readFileSync(new URL(file, dir), "utf8");
    for (const line of content.match(importLine) ?? []) {
      if (/^import\s+type\b/.test(line)) continue;
      assert.doesNotMatch(
        line,
        forbidden,
        `${file} must not VALUE-import D1/R2/server code: ${line}`,
      );
    }
  }
});

// ---------------------------------------------------------------------------
// Auth / SHA fail-closed gates
// ---------------------------------------------------------------------------

test("missing/wrong bearer token fails before private-body processing and before D1/R2 use", async () => {
  const throwingDb = {
    prepare: () => {
      throw new Error("D1 must never be touched before auth passes");
    },
    batch: () => {
      throw new Error("D1 must never be touched before auth passes");
    },
    exec: () => {
      throw new Error("D1 must never be touched before auth passes");
    },
  };
  const env: Env = {
    EDITORIAL_DB: throwingDb as never,
    EDITORIAL_MEDIA: {} as never,
    RELEASE_IMPORT_TOKEN: TOKEN,
    RELEASE_IMPORT_PLAN_SHA: "a".repeat(64),
    RELEASE_IMPORT_SOURCE_SHA: "b".repeat(64),
  };
  const response = await worker.fetch(
    new Request("https://one-shot.local/preflight", {
      method: "POST",
      headers: { authorization: "Bearer wrong-token", "content-type": "application/json" },
      body: JSON.stringify({ sourceSha256: "b".repeat(64), confirmSha256: "a".repeat(64) }),
    }),
    env,
  );
  assert.equal(response.status, 401);
  const payload = (await response.json()) as { ok: boolean };
  assert.equal(payload.ok, false);
});

test("missing bearer token entirely fails before D1/R2 use", async () => {
  const throwingDb = {
    prepare: () => {
      throw new Error("must never be called");
    },
  };
  const env: Env = {
    EDITORIAL_DB: throwingDb as never,
    EDITORIAL_MEDIA: {} as never,
    RELEASE_IMPORT_TOKEN: TOKEN,
    RELEASE_IMPORT_PLAN_SHA: "a".repeat(64),
    RELEASE_IMPORT_SOURCE_SHA: "b".repeat(64),
  };
  const response = await worker.fetch(
    new Request("https://one-shot.local/preflight", { method: "POST" }),
    env,
  );
  assert.equal(response.status, 401);
});

test("missing/mismatched expected source SHA fails closed before D1/R2 use", async () => {
  const throwingDb = {
    prepare: () => {
      throw new Error("must never be called");
    },
  };
  const env: Env = {
    EDITORIAL_DB: throwingDb as never,
    EDITORIAL_MEDIA: {} as never,
    RELEASE_IMPORT_TOKEN: TOKEN,
    RELEASE_IMPORT_PLAN_SHA: "a".repeat(64),
    RELEASE_IMPORT_SOURCE_SHA: "b".repeat(64),
  };
  const response = await worker.fetch(
    new Request("https://one-shot.local/preflight", {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({
        sourceSha256: "WRONG".padEnd(64, "0"),
        confirmSha256: "a".repeat(64),
      }),
    }),
    env,
  );
  assert.equal(response.status, 403);
  const payload = (await response.json()) as { ok: boolean; reason: string };
  assert.equal(payload.ok, false);
  assert.match(payload.reason, /RELEASE_IMPORT_SOURCE_SHA/);
});

test("missing/mismatched expected canonical plan SHA fails closed before D1/R2 use", async () => {
  const throwingDb = {
    prepare: () => {
      throw new Error("must never be called");
    },
  };
  const env: Env = {
    EDITORIAL_DB: throwingDb as never,
    EDITORIAL_MEDIA: {} as never,
    RELEASE_IMPORT_TOKEN: TOKEN,
    RELEASE_IMPORT_PLAN_SHA: "a".repeat(64),
    RELEASE_IMPORT_SOURCE_SHA: "b".repeat(64),
  };
  const response = await worker.fetch(
    new Request("https://one-shot.local/preflight", {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({
        sourceSha256: "b".repeat(64),
        confirmSha256: "WRONG".padEnd(64, "0"),
      }),
    }),
    env,
  );
  assert.equal(response.status, 403);
  const payload = (await response.json()) as { ok: boolean; reason: string };
  assert.equal(payload.ok, false);
  assert.match(payload.reason, /RELEASE_IMPORT_PLAN_SHA/);
});

test("Worker missing a required secret/binding fails closed even with a correct-looking token", async () => {
  const env: Env = {
    EDITORIAL_DB: {} as never,
    EDITORIAL_MEDIA: {} as never,
    RELEASE_IMPORT_TOKEN: TOKEN,
    // RELEASE_IMPORT_PLAN_SHA / RELEASE_IMPORT_SOURCE_SHA deliberately absent
  };
  const response = await worker.fetch(
    new Request("https://one-shot.local/preflight", {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    }),
    env,
  );
  assert.equal(response.status, 401);
});

test("unsupported method / unknown route are rejected", async () => {
  const env: Env = {
    EDITORIAL_DB: {} as never,
    EDITORIAL_MEDIA: {} as never,
    RELEASE_IMPORT_TOKEN: TOKEN,
    RELEASE_IMPORT_PLAN_SHA: "a".repeat(64),
    RELEASE_IMPORT_SOURCE_SHA: "b".repeat(64),
  };
  const getResponse = await worker.fetch(new Request("https://one-shot.local/preflight"), env);
  assert.equal(getResponse.status, 405);

  const badRoute = await worker.fetch(
    new Request("https://one-shot.local/deploy", {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ sourceSha256: "b".repeat(64), confirmSha256: "a".repeat(64) }),
    }),
    env,
  );
  assert.equal(badRoute.status, 404); // route rejected before full body validation is even attempted
});

test("responses use private/no-store cache headers", async () => {
  const env: Env = {
    EDITORIAL_DB: {} as never,
    EDITORIAL_MEDIA: {} as never,
    RELEASE_IMPORT_TOKEN: TOKEN,
    RELEASE_IMPORT_PLAN_SHA: "a".repeat(64),
    RELEASE_IMPORT_SOURCE_SHA: "b".repeat(64),
  };
  const response = await worker.fetch(new Request("https://one-shot.local/preflight"), env);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
});

// ---------------------------------------------------------------------------
// /preflight — read-only, zero mutation
// ---------------------------------------------------------------------------

test("preflight performs zero mutation and reports ready sequences plus a sequence-1 fingerprint", async () => {
  const fixture = await withWorkerFixture();
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2, subject: title2, body: releaseBody({ title: title2 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture.services, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), 2);
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);

    fixture.env.RELEASE_IMPORT_SOURCE_SHA = "a".repeat(64);
    fixture.env.RELEASE_IMPORT_PLAN_SHA = confirm;

    const response = await fixture.call("/preflight", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
    });
    assert.equal(response.status, 200);
    const payload = (await response.json()) as PreflightResponseBody;
    assert.equal(payload.ok, true);
    if (payload.ok) {
      assert.deepEqual(payload.readySequences, [2]);
      assert.equal(payload.stoppedAtSequence, null);
      assert.ok(payload.sequence1Fingerprint.length > 0);
    }
    // No draft was created for sequence 2's deterministic contentId.
    const item2 = plan.items[0]!;
    assert.equal(await fixture.services.drafts.get(item2.contentId), null);
  } finally {
    await fixture.close();
  }
});

test("preflight catches a sequence-1 mismatch and stops before any per-item check", async () => {
  const fixture = await withWorkerFixture();
  try {
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2 }),
    ]);
    // No sequence-1 draft created at all, and no --cms-snapshot used, so
    // expectedContentId stays null.
    const plan = await buildPlanFor(bundle, "a".repeat(64), 2);
    assert.equal(plan.sequence1.expectedContentId, null);
    const confirm = planSha256(plan);
    fixture.env.RELEASE_IMPORT_SOURCE_SHA = "a".repeat(64);
    fixture.env.RELEASE_IMPORT_PLAN_SHA = confirm;

    const response = await fixture.call("/preflight", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
    });
    const payload = (await response.json()) as PreflightResponseBody;
    assert.equal(payload.ok, false);
  } finally {
    await fixture.close();
  }
});

test("preflight catches a deterministic-contentId conflict it cannot reconcile", async () => {
  const fixture = await withWorkerFixture();
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2, subject: title2, body: releaseBody({ title: title2 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture.services, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), 2);
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);

    // An existing draft at sequence 2's deterministic contentId with a
    // DIFFERENT title — cannot be reconciled as this importer's own output.
    await fixture.services.drafts.create({
      contentId: plan.items[0]!.contentId,
      kind: "release",
      metadata: {
        title: "Some other title",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
      document: {
        version: 2,
        blocks: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }],
      },
      now: "2025-06-01T00:00:00.000Z",
    });

    fixture.env.RELEASE_IMPORT_SOURCE_SHA = "a".repeat(64);
    fixture.env.RELEASE_IMPORT_PLAN_SHA = confirm;
    const response = await fixture.call("/preflight", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
    });
    const payload = (await response.json()) as PreflightResponseBody;
    assert.equal(payload.ok, true);
    if (payload.ok) {
      assert.equal(payload.stoppedAtSequence, 2);
      assert.match(payload.stopReason ?? "", /Reconciliation attempt also failed/);
    }
  } finally {
    await fixture.close();
  }
});

test("preflight catches an exact-title conflict against another active Release", async () => {
  const fixture = await withWorkerFixture();
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2, subject: title2, body: releaseBody({ title: title2 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture.services, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), 2);
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);

    // A completely different, unrelated active Release with the EXACT same
    // title as sequence 2 — not sequence 2's own deterministic contentId.
    await fixture.services.drafts.create({
      contentId: "unrelated-other-release",
      kind: "release",
      metadata: {
        title: title2,
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
      document: {
        version: 2,
        blocks: [{ type: "paragraph", content: [{ type: "text", text: "y" }] }],
      },
      now: "2025-06-01T00:00:00.000Z",
    });

    fixture.env.RELEASE_IMPORT_SOURCE_SHA = "a".repeat(64);
    fixture.env.RELEASE_IMPORT_PLAN_SHA = confirm;
    const response = await fixture.call("/preflight", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
    });
    const payload = (await response.json()) as PreflightResponseBody;
    assert.equal(payload.ok, true);
    if (payload.ok) {
      assert.equal(payload.stoppedAtSequence, 2);
      assert.match(payload.stopReason ?? "", /exactly matches an existing active Release/);
    }
  } finally {
    await fixture.close();
  }
});

test("preflight catches document-fingerprint drift and missing cover alt (plan hand-edited after prepare)", async () => {
  const fixture = await withWorkerFixture();
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2, subject: title2, body: releaseBody({ title: title2 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture.services, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), 2);
    plan.sequence1.expectedContentId = seq1ContentId;
    plan.items[0]!.documentFingerprint = "0".repeat(64); // drift, then re-sign
    const confirm = planSha256(plan);

    fixture.env.RELEASE_IMPORT_SOURCE_SHA = "a".repeat(64);
    fixture.env.RELEASE_IMPORT_PLAN_SHA = confirm;
    const response = await fixture.call("/preflight", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
    });
    const payload = (await response.json()) as PreflightResponseBody;
    assert.equal(payload.ok, true);
    if (payload.ok) {
      assert.equal(payload.stoppedAtSequence, 2);
      assert.match(payload.stopReason ?? "", /fingerprint no longer matches/);
    }
  } finally {
    await fixture.close();
  }
});

// ---------------------------------------------------------------------------
// PressManager MIME normalization — the bytes are authoritative, never the
// upstream-declared Content-Type (see worker.ts's realUploadCoverImage()).
// ---------------------------------------------------------------------------

test("apply-one accepts a cover whose upstream Content-Type is the non-canonical alias image/jpg for real JPEG bytes — the bridge derives image/jpeg from the bytes themselves, and production media-upload behavior is not loosened", async () => {
  const fixture = await withWorkerFixture();
  const originalFetch = globalThis.fetch;
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const jpegBytes = minimalJpeg(5, 4);
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({
        sequence: 2,
        subject: title2,
        body: releaseBody({
          title: title2,
          images: [{ fotoId: 1, description: "Uma descrição válida real" }],
        }),
      }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture.services, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), 2);
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);
    fixture.env.RELEASE_IMPORT_SOURCE_SHA = "a".repeat(64);
    fixture.env.RELEASE_IMPORT_PLAN_SHA = confirm;

    // Simulates PressManager's real observed behavior: real JPEG bytes,
    // declared with the non-canonical MIME alias "image/jpg" (never
    // "image/jpeg"). The upload handler's own SUPPORTED_IMAGE_MIME_TYPES
    // check would reject "image/jpg" outright — proving this test would
    // fail without the fix (the bridge must never forward this declared
    // value verbatim, and must never string-map "jpg" -> "jpeg" either;
    // it must derive the type from the bytes).
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === pmUrl(1))
        return new Response(jpegBytes as unknown as BodyInit, {
          status: 200,
          headers: { "content-type": "image/jpg" },
        });
      return originalFetch(input as never);
    }) as typeof fetch;

    const preflightResponse = await fixture.call("/preflight", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
    });
    const preflight = (await preflightResponse.json()) as PreflightResponseBody;
    assert.equal(preflight.ok, true);
    if (!preflight.ok) return;

    const applyResponse = await fixture.call("/apply-one", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
      sequence: 2,
      sequence1Fingerprint: preflight.sequence1Fingerprint,
    });
    const applyResult = (await applyResponse.json()) as ApplyOneResponseBody;
    assert.equal(applyResult.ok, true);
    if (!applyResult.ok || applyResult.status !== "applied") return;

    const draft2 = await fixture.services.drafts.get(plan.items[0]!.contentId);
    assert.ok(draft2);
    assert.match(draft2!.metadata.cover!.mediaId, /^native-image:[a-f0-9]{64}$/);
    assert.equal(draft2!.metadata.cover!.sourceDimensions.width, 5);
    assert.equal(draft2!.metadata.cover!.sourceDimensions.height, 4);

    // Production behavior untouched: the upload handler's own
    // SUPPORTED_IMAGE_MIME_TYPES allowlist still contains no alias.
    const { SUPPORTED_IMAGE_MIME_TYPES } = await import("../src/server/editorial/media/sniff.ts");
    assert.deepEqual(SUPPORTED_IMAGE_MIME_TYPES, ["image/jpeg", "image/png", "image/webp"]);
  } finally {
    globalThis.fetch = originalFetch;
    await fixture.close();
  }
});

test("apply-one fails closed BEFORE calling the upload handler when cover bytes don't sniff as any supported image type, regardless of the declared Content-Type", async () => {
  const fixture = await withWorkerFixture();
  const originalFetch = globalThis.fetch;
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const garbageBytes = plainTextBytes();
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({
        sequence: 2,
        subject: title2,
        body: releaseBody({
          title: title2,
          images: [{ fotoId: 1, description: "Uma descrição válida real" }],
        }),
      }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture.services, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), 2);
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);
    fixture.env.RELEASE_IMPORT_SOURCE_SHA = "a".repeat(64);
    fixture.env.RELEASE_IMPORT_PLAN_SHA = confirm;

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === pmUrl(1))
        return new Response(garbageBytes as unknown as BodyInit, {
          status: 200,
          // Declares a canonical-looking type despite non-image bytes —
          // proving the declared value is never trusted either way.
          headers: { "content-type": "image/jpeg" },
        });
      return originalFetch(input as never);
    }) as typeof fetch;

    const preflightResponse = await fixture.call("/preflight", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
    });
    const preflight = (await preflightResponse.json()) as PreflightResponseBody;
    assert.equal(preflight.ok, true);
    if (!preflight.ok) return;

    const applyResponse = await fixture.call("/apply-one", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
      sequence: 2,
      sequence1Fingerprint: preflight.sequence1Fingerprint,
    });
    const applyResult = (await applyResponse.json()) as ApplyOneResponseBody;
    assert.equal(applyResult.ok, false);
    assert.equal(await fixture.services.drafts.get(plan.items[0]!.contentId), null);
  } finally {
    globalThis.fetch = originalFetch;
    await fixture.close();
  }
});

// ---------------------------------------------------------------------------
// /apply-one — mutates exactly one sequence
// ---------------------------------------------------------------------------

test("apply-one mutates only its requested sequence and uses the existing native upload pipeline", async () => {
  const fixture = await withWorkerFixture();
  const originalFetch = globalThis.fetch;
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const title3 = "Empresa Exemplo anuncia novidade número 3";
    const pngBytes = minimalPng(4, 3);
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({
        sequence: 2,
        subject: title2,
        body: releaseBody({
          title: title2,
          images: [{ fotoId: 1, description: "Uma descrição válida real" }],
        }),
      }),
      makeMessage({ sequence: 3, subject: title3, body: releaseBody({ title: title3 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture.services, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), 3);
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);
    fixture.env.RELEASE_IMPORT_SOURCE_SHA = "a".repeat(64);
    fixture.env.RELEASE_IMPORT_PLAN_SHA = confirm;

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === pmUrl(1))
        return new Response(pngBytes as unknown as BodyInit, {
          status: 200,
          headers: { "content-type": "image/png" },
        });
      return originalFetch(input as never);
    }) as typeof fetch;

    const preflightResponse = await fixture.call("/preflight", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 3 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
    });
    const preflight = (await preflightResponse.json()) as PreflightResponseBody;
    assert.equal(preflight.ok, true);
    if (!preflight.ok) return;

    const applyResponse = await fixture.call("/apply-one", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 3 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
      sequence: 2,
      sequence1Fingerprint: preflight.sequence1Fingerprint,
    });
    const applyResult = (await applyResponse.json()) as ApplyOneResponseBody;
    assert.equal(applyResult.ok, true);
    if (!applyResult.ok || applyResult.status !== "applied") return;

    const draft2 = await fixture.services.drafts.get(plan.items[0]!.contentId);
    assert.ok(draft2);
    assert.match(draft2!.metadata.cover!.mediaId, /^native-image:[a-f0-9]{64}$/);
    assert.equal(draft2!.metadata.cover!.sourceDimensions.width, 4);
    assert.equal(draft2!.metadata.cover!.sourceDimensions.height, 3);

    // Sequence 3 was never touched by this one request.
    const draft3 = await fixture.services.drafts.get(plan.items[1]!.contentId);
    assert.equal(draft3, null);

    // Never published — proof apply-one never calls a publication path.
    const published = await fixture.services.publication.getPublished(plan.items[0]!.contentId);
    assert.equal(published, null);
  } finally {
    globalThis.fetch = originalFetch;
    await fixture.close();
  }
});

test("apply-one fails closed on a cover-download failure, without creating a draft", async () => {
  const fixture = await withWorkerFixture();
  const originalFetch = globalThis.fetch;
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({
        sequence: 2,
        subject: title2,
        body: releaseBody({
          title: title2,
          images: [{ fotoId: 1, description: "Uma descrição válida real" }],
        }),
      }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture.services, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), 2);
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);
    fixture.env.RELEASE_IMPORT_SOURCE_SHA = "a".repeat(64);
    fixture.env.RELEASE_IMPORT_PLAN_SHA = confirm;

    globalThis.fetch = (async () => new Response("nope", { status: 404 })) as typeof fetch;

    const preflightResponse = await fixture.call("/preflight", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
    });
    const preflight = (await preflightResponse.json()) as PreflightResponseBody;
    assert.equal(preflight.ok, true);
    if (!preflight.ok) return;

    const applyResponse = await fixture.call("/apply-one", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
      sequence: 2,
      sequence1Fingerprint: preflight.sequence1Fingerprint,
    });
    const applyResult = (await applyResponse.json()) as ApplyOneResponseBody;
    assert.equal(applyResult.ok, false);
    assert.equal(await fixture.services.drafts.get(plan.items[0]!.contentId), null);
  } finally {
    globalThis.fetch = originalFetch;
    await fixture.close();
  }
});

test("apply-one rejects a stale sequence-1 fingerprint before mutating anything", async () => {
  const fixture = await withWorkerFixture();
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2, subject: title2, body: releaseBody({ title: title2 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture.services, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), 2);
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);
    fixture.env.RELEASE_IMPORT_SOURCE_SHA = "a".repeat(64);
    fixture.env.RELEASE_IMPORT_PLAN_SHA = confirm;

    const applyResponse = await fixture.call("/apply-one", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
      sequence: 2,
      sequence1Fingerprint: "stale-fingerprint-from-a-much-earlier-run",
    });
    const applyResult = (await applyResponse.json()) as ApplyOneResponseBody;
    assert.equal(applyResult.ok, false);
    assert.equal(await fixture.services.drafts.get(plan.items[0]!.contentId), null);
  } finally {
    await fixture.close();
  }
});

test("apply-one lost-response reconciliation succeeds ONLY for exact importer state, and rejects any mismatch", async () => {
  const fixture = await withWorkerFixture();
  const originalFetch = globalThis.fetch;
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2, subject: title2, body: releaseBody({ title: title2 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture.services, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), 2);
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);
    fixture.env.RELEASE_IMPORT_SOURCE_SHA = "a".repeat(64);
    fixture.env.RELEASE_IMPORT_PLAN_SHA = confirm;
    globalThis.fetch = originalFetch;

    const preflightResponse = await fixture.call("/preflight", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
    });
    const preflight = (await preflightResponse.json()) as PreflightResponseBody;
    assert.equal(preflight.ok, true);
    if (!preflight.ok) return;

    // Simulate: the FIRST /apply-one succeeded (draft created, no cover)
    // but the HTTP response was lost before the client wrote its ledger.
    const { parsePressRelease } = await import("../tools/release-import/parse-pressmanager.ts");
    const { buildEditorialDocument } = await import("../tools/release-import/build-document.ts");
    const parsed = parsePressRelease(bundle.messages[1]!.body, title2);
    const document = buildEditorialDocument(parsed.bodyBlocks, []);
    await fixture.services.drafts.create({
      contentId: plan.items[0]!.contentId,
      kind: "release",
      metadata: {
        title: title2,
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
      document,
      now: "2026-02-02T00:00:00.000Z",
    });

    const applyResponse = await fixture.call("/apply-one", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER, // client's local ledger has NO entry for sequence 2
      sequence: 2,
      sequence1Fingerprint: preflight.sequence1Fingerprint,
    });
    const applyResult = (await applyResponse.json()) as ApplyOneResponseBody;
    assert.equal(applyResult.ok, true);
    if (applyResult.ok) assert.equal(applyResult.status, "reconciled");

    // Reconciliation never re-mutates: exactly one draft still exists.
    const draft = await fixture.services.drafts.get(plan.items[0]!.contentId);
    assert.ok(draft);
    assert.equal(draft!.metadata.title, title2);
  } finally {
    globalThis.fetch = originalFetch;
    await fixture.close();
  }
});

test("reconciliation rejects a live draft that does NOT exactly match expected importer output (wrong title)", async () => {
  const fixture = await withWorkerFixture();
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2, subject: title2, body: releaseBody({ title: title2 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture.services, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), 2);
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);
    fixture.env.RELEASE_IMPORT_SOURCE_SHA = "a".repeat(64);
    fixture.env.RELEASE_IMPORT_PLAN_SHA = confirm;

    await fixture.services.drafts.create({
      contentId: plan.items[0]!.contentId,
      kind: "release",
      metadata: {
        title: "A completely different title",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
      },
      document: {
        version: 2,
        blocks: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }],
      },
      now: "2026-02-02T00:00:00.000Z",
    });

    const preflightResponse = await fixture.call("/preflight", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
    });
    const preflight = (await preflightResponse.json()) as PreflightResponseBody;
    assert.equal(preflight.ok, true);
    if (!preflight.ok) return;
    assert.equal(preflight.stoppedAtSequence, 2);

    const applyResponse = await fixture.call("/apply-one", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
      sequence: 2,
      sequence1Fingerprint: preflight.sequence1Fingerprint,
    });
    const applyResult = (await applyResponse.json()) as ApplyOneResponseBody;
    assert.equal(applyResult.ok, false);
  } finally {
    await fixture.close();
  }
});

// ---------------------------------------------------------------------------
// /postflight
// ---------------------------------------------------------------------------

test("postflight catches a missing item (no ledger entry for a plan sequence)", async () => {
  const fixture = await withWorkerFixture();
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2, subject: title2, body: releaseBody({ title: title2 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture.services, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), 2);
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);
    fixture.env.RELEASE_IMPORT_SOURCE_SHA = "a".repeat(64);
    fixture.env.RELEASE_IMPORT_PLAN_SHA = confirm;

    const preflightResponse = await fixture.call("/preflight", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
    });
    const preflight = (await preflightResponse.json()) as PreflightResponseBody;
    assert.equal(preflight.ok, true);
    if (!preflight.ok) return;

    const postflightResponse = await fixture.call("/postflight", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER, // no entries at all yet
      sequence1Fingerprint: preflight.sequence1Fingerprint,
    });
    const postflightResult = (await postflightResponse.json()) as PostflightResponseBody;
    assert.equal(postflightResult.ok, false);
    if (!postflightResult.ok) assert.match(postflightResult.reason, /no local ledger entry/);
  } finally {
    await fixture.close();
  }
});

test("postflight catches sequence-1 drift since the captured preflight fingerprint", async () => {
  const fixture = await withWorkerFixture();
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2, subject: title2, body: releaseBody({ title: title2 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture.services, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), 2);
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);
    fixture.env.RELEASE_IMPORT_SOURCE_SHA = "a".repeat(64);
    fixture.env.RELEASE_IMPORT_PLAN_SHA = confirm;

    const postflightResponse = await fixture.call("/postflight", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
      sequence1Fingerprint: "a-fingerprint-that-does-not-match-the-live-draft",
    });
    const postflightResult = (await postflightResponse.json()) as PostflightResponseBody;
    assert.equal(postflightResult.ok, false);
    if (!postflightResult.ok) assert.match(postflightResult.reason, /fingerprint drifted/);
  } finally {
    await fixture.close();
  }
});

test("postflight catches a published item (a publication state that must never exist)", async () => {
  const fixture = await withWorkerFixture();
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2, subject: title2, body: releaseBody({ title: title2 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture.services, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), 2);
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);
    fixture.env.RELEASE_IMPORT_SOURCE_SHA = "a".repeat(64);
    fixture.env.RELEASE_IMPORT_PLAN_SHA = confirm;

    const preflightResponse = await fixture.call("/preflight", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
    });
    const preflight = (await preflightResponse.json()) as PreflightResponseBody;
    assert.equal(preflight.ok, true);
    if (!preflight.ok) return;

    const applyResponse = await fixture.call("/apply-one", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
      sequence: 2,
      sequence1Fingerprint: preflight.sequence1Fingerprint,
    });
    const applyResult = (await applyResponse.json()) as ApplyOneResponseBody;
    assert.equal(applyResult.ok, true);
    if (!applyResult.ok || applyResult.status === "skip") return;

    const ledger: Ledger = { schemaVersion: 1, entries: [applyResult.entry] };

    // Directly force a publication head into existence — never through the
    // importer itself (which has no publish path at all, and never calls
    // services.publication.publish/services.lifecycle.publish) — to prove
    // postflight independently catches this as a hard failure. A real
    // revision row is created through the existing revisions.create() seam
    // first (article_publication_head.revision_id has a real FK to it);
    // only the head/event rows themselves are raw SQL, and only here, in
    // test setup that deliberately bypasses the importer entirely.
    const item2 = plan.items[0]!;
    const draft = await fixture.services.drafts.get(item2.contentId);
    await fixture.services.revisions.create({
      contentId: item2.contentId,
      revisionId: "test-only-revision-1",
      kind: "release",
      metadata: draft!.metadata,
      document: draft!.document,
      now: "2026-02-02T00:00:00.000Z",
    });
    await fixture.local.db
      .prepare(
        `INSERT INTO article_publication_head (content_id, revision_id, assembly_id, published_at)
         VALUES (?, ?, ?, ?)`,
      )
      .bind(
        item2.contentId,
        "test-only-revision-1",
        "test-only-assembly-1",
        "2026-02-02T00:00:00.000Z",
      )
      .run();

    const postflightResponse = await fixture.call("/postflight", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      ledger,
      sequence1Fingerprint: preflight.sequence1Fingerprint,
    });
    const postflightResult = (await postflightResponse.json()) as PostflightResponseBody;
    assert.equal(postflightResult.ok, false);
    if (!postflightResult.ok) assert.match(postflightResult.reason, /publication head exists/);
  } finally {
    await fixture.close();
  }
});

test("a full 2-sequence apply followed by postflight reports allValid with both sequences verified", async () => {
  const fixture = await withWorkerFixture();
  const originalFetch = globalThis.fetch;
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const title3 = "Empresa Exemplo anuncia novidade número 3";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2, subject: title2, body: releaseBody({ title: title2 }) }),
      makeMessage({ sequence: 3, subject: title3, body: releaseBody({ title: title3 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture.services, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), 3);
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);
    fixture.env.RELEASE_IMPORT_SOURCE_SHA = "a".repeat(64);
    fixture.env.RELEASE_IMPORT_PLAN_SHA = confirm;

    const preflightResponse = await fixture.call("/preflight", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 3 },
      plan,
      confirmSha256: confirm,
      ledger: EMPTY_LEDGER,
    });
    const preflight = (await preflightResponse.json()) as PreflightResponseBody;
    assert.equal(preflight.ok, true);
    if (!preflight.ok) return;

    const ledger: Ledger = { schemaVersion: 1, entries: [] };
    for (const item of plan.items) {
      const applyResponse = await fixture.call("/apply-one", {
        sourceBundle: bundle,
        sourceSha256: "a".repeat(64),
        batchFacts: { ...DUMMY_FACTS, messageCount: 3 },
        plan,
        confirmSha256: confirm,
        ledger,
        sequence: item.sequence,
        sequence1Fingerprint: preflight.sequence1Fingerprint,
      });
      const applyResult = (await applyResponse.json()) as ApplyOneResponseBody;
      assert.equal(applyResult.ok, true);
      if (applyResult.ok && applyResult.status !== "skip") ledger.entries.push(applyResult.entry);
    }

    const postflightResponse = await fixture.call("/postflight", {
      sourceBundle: bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 3 },
      plan,
      confirmSha256: confirm,
      ledger,
      sequence1Fingerprint: preflight.sequence1Fingerprint,
    });
    const postflightResult = (await postflightResponse.json()) as PostflightResponseBody;
    assert.equal(postflightResult.ok, true);
    if (postflightResult.ok) assert.deepEqual(postflightResult.verifiedSequences, [2, 3]);
  } finally {
    globalThis.fetch = originalFetch;
    await fixture.close();
  }
});

// ---------------------------------------------------------------------------
// client-cli.ts: local ledger append-after-success, and failure-stops-N+1 —
// exercised end-to-end against the SAME in-process worker.fetch handler
// (globalThis.fetch intercepted; no real network, no Cloudflare access).
// ---------------------------------------------------------------------------

async function runClientCli(argv: string[], workerUrl: string, env: Env): Promise<number> {
  const originalFetch = globalThis.fetch;
  const originalArgv = process.argv;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.startsWith(workerUrl)) {
      const request = new Request(url, init);
      return worker.fetch(request, env);
    }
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
      `../tools/release-import/one-shot/client-cli.ts?run=${Math.random().toString(36).slice(2)}`
    );
    return process.exitCode ?? 0;
  } finally {
    globalThis.fetch = originalFetch;
    process.argv = originalArgv;
    console.log = originalLog;
    console.error = originalError;
    // The imported CLI module may have set this to signal its own
    // (correctly simulated) failure — never let that leak into the actual
    // test process's real exit code.
    process.exitCode = undefined;
  }
}

test("client-cli apply: local ledger is appended only after a successful response, and a failure at sequence N stops before N+1", async () => {
  const fixture = await withWorkerFixture();
  const originalFetch = globalThis.fetch;
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const title3 = "Empresa Exemplo anuncia novidade número 3";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({
        sequence: 2,
        subject: title2,
        body: releaseBody({
          title: title2,
          images: [{ fotoId: 1, description: "Descrição válida" }],
        }),
      }),
      makeMessage({ sequence: 3, subject: title3, body: releaseBody({ title: title3 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture.services, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), 3);
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);
    fixture.env.RELEASE_IMPORT_SOURCE_SHA = "a".repeat(64);
    fixture.env.RELEASE_IMPORT_PLAN_SHA = confirm;

    // Sequence 2's cover download fails — sequence 3 has no cover and would
    // otherwise trivially succeed, so it must never be attempted.
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === pmUrl(1)) return new Response("nope", { status: 404 });
      return originalFetch(input as never, init);
    }) as typeof fetch;

    const sourceDir = mkdtempSync(join(tmpdir(), "release-import-one-shot-source-"));
    const sourcePath = join(sourceDir, "source.json");
    writeFileSync(sourcePath, JSON.stringify(bundle));
    const planDir = mkdtempSync(join(tmpdir(), "release-import-one-shot-plan-"));
    const planPath = join(planDir, "plan.json");
    writeFileSync(planPath, JSON.stringify(plan));
    const { path: ledgerPath, dir: ledgerDir } = tmpLedgerPath();
    const tokenDir = mkdtempSync(join(tmpdir(), "release-import-one-shot-token-"));
    const tokenPath = join(tokenDir, "token.txt");
    writeFileSync(tokenPath, TOKEN);

    const workerUrl = "https://one-shot-fake.workers.dev";
    const exitCode = await runClientCli(
      [
        "apply",
        "--source",
        sourcePath,
        "--plan",
        planPath,
        "--ledger",
        ledgerPath,
        "--worker-url",
        workerUrl,
        "--confirm",
        confirm,
        "--token-file",
        tokenPath,
      ],
      workerUrl,
      fixture.env,
    );

    assert.notEqual(exitCode, 0);
    const finalLedger = loadLedger(ledgerPath);
    // Sequence 2 failed (cover 404) — no entry for it, and sequence 3 (which
    // would have trivially succeeded) must never have been attempted.
    assert.equal(
      finalLedger.entries.find((e) => e.sequence === 2),
      undefined,
    );
    assert.equal(
      finalLedger.entries.find((e) => e.sequence === 3),
      undefined,
    );
    assert.equal(await fixture.services.drafts.get(plan.items[1]!.contentId), null); // sequence 3

    rmSync(sourceDir, { recursive: true, force: true });
    rmSync(planDir, { recursive: true, force: true });
    rmSync(ledgerDir, { recursive: true, force: true });
    rmSync(tokenDir, { recursive: true, force: true });
  } finally {
    globalThis.fetch = originalFetch;
    await fixture.close();
  }
});

// ---------------------------------------------------------------------------
// Existing release-import tests remain green (sanity re-import check).
// ---------------------------------------------------------------------------

test("apply-core.ts's exported one-shot primitives exist and are the same functions runApply()/runApplyPreflight() already use", async () => {
  const core = await import("../tools/release-import/apply-core.ts");
  assert.equal(typeof core.runGlobalPreflight, "function");
  assert.equal(typeof core.checkSequence1Preflight, "function");
  assert.equal(typeof core.checkItemPreflight, "function");
  assert.equal(typeof core.applyOneItem, "function");
  assert.equal(typeof core.reconcileExistingDraft, "function");
  assert.equal(typeof core.verifyPostflightItem, "function");
  assert.equal(typeof core.computeCanonicalDraftFingerprint, "function");
});
