import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, readdirSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { withLocalMedia } from "./helpers/local-media.ts";
import { minimalPng, minimalJpeg, svgBytes, plainTextBytes } from "./helpers/image-fixtures.ts";
import { createEditorialServices } from "../src/server/editorial/runtime/services.ts";
import { createUploadMediaHandler } from "../src/server/editorial/admin/media-upload.ts";
import { runWithEditorialRuntimeEnv } from "../src/server/editorial/runtime/request-context.ts";
import type { EditorialActor } from "../src/server/editorial/auth/index.ts";
import type { SourceBundle, SourceMessage } from "../tools/release-import/contracts.ts";
import { PRESSMANAGER_IMAGE_HOST } from "../tools/release-import/source.ts";
import {
  deterministicContentId,
  hashGmailMessageId,
  isReleaseImportContentId,
} from "../tools/release-import/identity.ts";
import { buildApplyPlan, planSha256 } from "../tools/release-import/prepare.ts";
import type { ApplyPlan, ApplyPlanItem } from "../tools/release-import/apply-contracts.ts";
import {
  applyPlanSchema,
  loadApplyPlan,
  ApplyPlanError,
} from "../tools/release-import/apply-contracts.ts";
import {
  runApply,
  runApplyPreflight,
  documentHasInlineImageBlock,
  type ApplyServices,
  type UploadCoverImage,
  type UploadCoverImageResult,
} from "../tools/release-import/apply-core.ts";
import {
  loadLedger,
  appendLedgerEntry,
  findLedgerEntry,
  LedgerError,
} from "../tools/release-import/ledger.ts";
import {
  fetchPressManagerImage,
  type FetchImpl,
} from "../tools/release-import/pressmanager-fetch.ts";
import { parsePressRelease } from "../tools/release-import/parse-pressmanager.ts";
import { buildEditorialDocument } from "../tools/release-import/build-document.ts";
import { contentFingerprint } from "../src/content/fingerprint.ts";

// ---------------------------------------------------------------------------
// Synthetic fixtures ONLY — never a real client body/CMS row. Every
// subject/body/image below is invented for this test file.
// ---------------------------------------------------------------------------

function pmUrl(fotoId: number): string {
  return `https://${PRESSMANAGER_IMAGE_HOST}/download?foto_id=${fotoId}&release_id=1&did=1&envio_id=1&hash=abc`;
}

/**
 * Matches parse-pressmanager.ts's real per-image grouping exactly (see the
 * ZF_STYLE_BODY fixture in tests/release-import.test.ts for the 3-line
 * shape): each image's metadata is grouped independently, reset at every
 * download link — description (optional), then credit (optional, only
 * ever present alongside a description), then the link. A description-less
 * image omits the description line entirely (never a placeholder there —
 * the parser would read it as a real description); a credit is only ever
 * emitted when explicitly requested, so by default this produces the
 * evidenced 2-line (description + link) shape.
 */
function releaseBody(options: {
  title: string;
  images?: { fotoId: number; description: string | null; credit?: string }[];
}): string {
  const lines = [
    "IMPRENSA",
    "",
    options.title,
    "",
    "Um parágrafo de corpo sintético para este teste automatizado.",
  ];
  if (options.images?.length) {
    lines.push("", "Imagens relacionadas");
    for (const image of options.images) {
      if (image.description !== null) lines.push("", image.description);
      if (image.credit) lines.push("", image.credit);
      lines.push("", `[baixar em alta resolução](${pmUrl(image.fotoId)})`);
    }
  }
  return lines.join("\n");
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

async function fingerprintForMessage(message: SourceMessage): Promise<string> {
  const parsed = parsePressRelease(message.body, message.subject.trim());
  const document = buildEditorialDocument(parsed.bodyBlocks, []);
  return contentFingerprint(document);
}

function localActor(): EditorialActor {
  return {
    id: "release-import:test-apply",
    issuer: "test",
    subject: "release-import",
    email: "release-import@test.invalid",
  } as unknown as EditorialActor;
}

/** Real Miniflare-backed local D1+R2, the real createUploadMediaHandler and
 * the real createEditorialServices — never a hand-rolled fake of either, so
 * these tests exercise the actual reused pipeline, not a stand-in for it. */
async function withApplyFixture() {
  const local = await withLocalMedia();
  const env = { EDITORIAL_DB: local.db, EDITORIAL_MEDIA: local.bucket };
  const actor = localActor();
  const uploadHandler = createUploadMediaHandler(async () => actor);
  const services = createEditorialServices(local.db);
  const uploadCoverImage: UploadCoverImage = async (bytes, contentType) => {
    const request = new Request("https://test.local/api/admin-media-upload", {
      method: "POST",
      headers: { "content-type": contentType },
      body: bytes as BodyInit,
    });
    const response = await runWithEditorialRuntimeEnv(env, () => uploadHandler(request));
    const payload = (await response.json().catch(() => null)) as {
      mediaId?: string;
      width?: number;
      height?: number;
      error?: string;
    } | null;
    if (response.ok && payload?.mediaId && payload.width && payload.height)
      return {
        ok: true,
        mediaId: payload.mediaId,
        width: payload.width,
        height: payload.height,
      } satisfies UploadCoverImageResult;
    return {
      ok: false,
      reason: `HTTP ${response.status}${payload?.error ? ` (${payload.error})` : ""}`,
    } satisfies UploadCoverImageResult;
  };
  return {
    local,
    services: services as ApplyServices,
    fullServices: services,
    uploadCoverImage,
    close: local.close,
  };
}

function tmpLedgerPath(): { path: string; dir: string } {
  const dir = mkdtempSync(join(tmpdir(), "release-import-ledger-"));
  return { path: join(dir, "ledger.json"), dir };
}

/** Injected fetch impl serving fixed bytes for a fixed set of URLs — never a
 * real network call. */
function fakeFetch(responses: Record<string, () => Response>): FetchImpl {
  return (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input.toString();
    const factory = responses[url];
    if (!factory) throw new Error(`fakeFetch: no response configured for ${url}`);
    return factory();
  }) as unknown as FetchImpl;
}

function imageResponse(bytes: Uint8Array, contentType: string, status = 200): Response {
  // Same TS-lib-versioning cast as tests/media-upload.test.ts's uploadRequest.
  return new Response(bytes as BodyInit, { status, headers: { "content-type": contentType } });
}

async function buildPlanFor(
  bundle: SourceBundle,
  sourceSha256: string,
  facts: Parameters<typeof buildApplyPlan>[2],
  cmsSnapshot: Parameters<typeof buildApplyPlan>[4] = null,
): Promise<ApplyPlan> {
  return buildApplyPlan(bundle, sourceSha256, facts, "2026-01-01T00:00:00.000Z", cmsSnapshot);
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

// ---------------------------------------------------------------------------
// Identity (deterministic contentId)
// ---------------------------------------------------------------------------

test("deterministic contentId is stable for the same Gmail message ID and matches opaqueIdSchema's shape", () => {
  const a = deterministicContentId("real-gmail-id-abc123");
  const b = deterministicContentId("real-gmail-id-abc123");
  assert.equal(a, b);
  assert.match(a, /^[A-Za-z0-9][A-Za-z0-9._:-]*$/);
  assert.ok(isReleaseImportContentId(a));
});

test("deterministic contentId differs for different Gmail message IDs, and never contains the raw ID", () => {
  const a = deterministicContentId("gmail-id-one");
  const b = deterministicContentId("gmail-id-two");
  assert.notEqual(a, b);
  assert.doesNotMatch(a, /gmail-id-one/);
  assert.doesNotMatch(b, /gmail-id-two/);
  assert.equal(hashGmailMessageId("gmail-id-one").length, 64);
});

// ---------------------------------------------------------------------------
// Prepare / plan
// ---------------------------------------------------------------------------

test("buildApplyPlan produces items for sequences 2..N only — sequence 1 never enters the plan", async () => {
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true }),
    makeMessage({ sequence: 2 }),
    makeMessage({ sequence: 3 }),
  ]);
  const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 3 });
  assert.deepEqual(
    plan.items.map((item) => item.sequence),
    [2, 3],
  );
  assert.deepEqual(plan.expectedSequences, [2, 3]);
  assert.ok(!plan.items.some((item) => item.sequence === 1));
});

test("raw Gmail message ID never appears anywhere in the serialized plan", async () => {
  const bundle = makeBundle([
    makeMessage({
      sequence: 1,
      goldStandardExisting: true,
      gmailMessageId: "TOP-SECRET-GMAIL-ID-1",
    }),
    makeMessage({ sequence: 2, gmailMessageId: "TOP-SECRET-GMAIL-ID-2" }),
  ]);
  const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 2 });
  const serialized = JSON.stringify(plan);
  assert.doesNotMatch(serialized, /TOP-SECRET-GMAIL-ID/);
});

test("a Release with no related images produces cover: null; the plan never fabricates one", async () => {
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true }),
    makeMessage({ sequence: 2 }),
  ]);
  const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 2 });
  const item = plan.items.find((entry) => entry.sequence === 2)!;
  assert.equal(item.cover, null);
  assert.equal(item.status, "READY");
});

test("related image #1 becomes the proposed cover candidate (batch-specific default), with the real source description as altCandidate", async () => {
  const title = "Empresa Exemplo anuncia novidade número 2";
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true }),
    makeMessage({
      sequence: 2,
      subject: title,
      body: releaseBody({
        title,
        images: [
          { fotoId: 1, description: "Foto de teste mostrando o produto em uso real no evento" },
          { fotoId: 2, description: "Segunda foto de teste mostrando bastidores do lançamento" },
        ],
      }),
    }),
  ]);
  const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 2 });
  const item = plan.items.find((entry) => entry.sequence === 2)!;
  assert.ok(item.cover);
  assert.equal(item.cover!.order, 1);
  assert.match(item.cover!.url, /foto_id=1/);
  assert.equal(item.cover!.altCandidate, "Foto de teste mostrando o produto em uso real no evento");
  assert.equal(item.status, "READY");
});

test("2-line image metadata (description + link, no separate credit line) produces a READY item with the description as altCandidate — no manual alt override required", async () => {
  const title = "Empresa Exemplo anuncia novidade número 2";
  const description = "Caminhão de teste sintético estacionado no pátio da fábrica exemplo";
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true }),
    makeMessage({
      sequence: 2,
      subject: title,
      body: releaseBody({ title, images: [{ fotoId: 1, description }] }),
    }),
  ]);
  const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 2 });
  const item = plan.items.find((entry) => entry.sequence === 2)!;
  assert.equal(item.status, "READY");
  assert.equal(item.blockedReason, null);
  assert.equal(item.cover?.altCandidate, description);
  assert.equal(item.cover?.altOverride, undefined);
});

test("a cover candidate with no usable source description BLOCKS the item, and the plan never fabricates alt text", async () => {
  const title = "Empresa Exemplo anuncia novidade número 2";
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true }),
    makeMessage({
      sequence: 2,
      subject: title,
      body: releaseBody({ title, images: [{ fotoId: 1, description: null }] }),
    }),
  ]);
  const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 2 });
  const item = plan.items.find((entry) => entry.sequence === 2)!;
  assert.ok(item.cover);
  assert.equal(item.cover!.altCandidate, null);
  assert.equal(item.status, "BLOCKED");
  assert.match(item.blockedReason ?? "", /no usable source description/);
});

test("a present-but-generic description (e.g. 'Divulgação') is NOT blocking — it's a usable candidate flagged for accessibility review", async () => {
  const title = "Empresa Exemplo anuncia novidade número 2";
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true }),
    makeMessage({
      sequence: 2,
      subject: title,
      body: `IMPRENSA\n\n${title}\n\nUm parágrafo qualquer.\n\nImagens relacionadas\n\nDivulgação\n\nEmpresa Exemplo\n\n[baixar em alta resolução](${pmUrl(1)})`,
    }),
  ]);
  const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 2 });
  const item = plan.items.find((entry) => entry.sequence === 2)!;
  assert.equal(item.status, "READY");
  assert.equal(item.cover?.accessibilityReviewRequired, true);
  assert.equal(item.cover?.altCandidate, "Divulgação");
});

test("planSha256 changes when the plan content changes, and is stable for the same content", async () => {
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true }),
    makeMessage({ sequence: 2 }),
  ]);
  const planA = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 2 });
  const shaA1 = planSha256(planA);
  const shaA2 = planSha256(planA);
  assert.equal(shaA1, shaA2);

  const planB: ApplyPlan = { ...planA, items: [{ ...planA.items[0]!, title: "Different title" }] };
  const shaB = planSha256(planB);
  assert.notEqual(shaA1, shaB);
});

test("applyPlanSchema/loadApplyPlan round-trips a written plan and rejects a malformed one", async () => {
  const bundle = makeBundle([
    makeMessage({ sequence: 1, goldStandardExisting: true }),
    makeMessage({ sequence: 2 }),
  ]);
  const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 2 });
  assert.equal(applyPlanSchema.safeParse(plan).success, true);
  const dir = mkdtempSync(join(tmpdir(), "release-import-plan-"));
  const path = join(dir, "plan.json");
  await writeFile(path, JSON.stringify(plan));
  const loaded = loadApplyPlan(path);
  assert.deepEqual(loaded, plan);
  const badPath = join(dir, "bad.json");
  await writeFile(badPath, JSON.stringify({ nope: true }));
  assert.throws(() => loadApplyPlan(badPath), ApplyPlanError);
  rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Ledger
// ---------------------------------------------------------------------------

test("ledger: missing file loads as empty, append+find round-trips, duplicate sequence append is refused", () => {
  const { path, dir } = tmpLedgerPath();
  const empty = loadLedger(path);
  assert.deepEqual(empty.entries, []);
  appendLedgerEntry(path, {
    sequence: 2,
    contentId: "release-import:abc",
    hashedGmailMessageId: "x".repeat(64),
    planSha256: "y".repeat(64),
    createdAt: "2026-01-01T00:00:00.000Z",
    documentFingerprint: "z".repeat(64),
    coverMediaId: null,
  });
  const ledger = loadLedger(path);
  assert.equal(ledger.entries.length, 1);
  assert.ok(findLedgerEntry(ledger, 2));
  assert.equal(findLedgerEntry(ledger, 3), null);
  assert.throws(
    () =>
      appendLedgerEntry(path, {
        sequence: 2,
        contentId: "release-import:def",
        hashedGmailMessageId: "x".repeat(64),
        planSha256: "y".repeat(64),
        createdAt: "2026-01-01T00:00:00.000Z",
        documentFingerprint: "z".repeat(64),
        coverMediaId: null,
      }),
    LedgerError,
  );
  rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// PressManager fetch (injected fetch, never a real network call)
// ---------------------------------------------------------------------------

test("fetchPressManagerImage rejects non-https and wrong-host URLs before ever calling fetch", async () => {
  const neverCalled: FetchImpl = (async () => {
    throw new Error("fetch must not be called");
  }) as unknown as FetchImpl;
  const httpResult = await fetchPressManagerImage(
    `http://${PRESSMANAGER_IMAGE_HOST}/download?foto_id=1`,
    neverCalled,
  );
  assert.equal(httpResult.ok, false);
  const wrongHostResult = await fetchPressManagerImage(
    "https://evil.example.com/download?foto_id=1",
    neverCalled,
  );
  assert.equal(wrongHostResult.ok, false);
});

test("fetchPressManagerImage rejects an HTTP error status, an empty body, and an oversized body", async () => {
  const url = pmUrl(1);
  const errorFetch = fakeFetch({ [url]: () => new Response("nope", { status: 404 }) });
  const errorResult = await fetchPressManagerImage(url, errorFetch);
  assert.equal(errorResult.ok, false);
  if (!errorResult.ok) assert.equal(errorResult.reason, "http-error");

  const emptyFetch = fakeFetch({ [url]: () => imageResponse(new Uint8Array(0), "image/png") });
  const emptyResult = await fetchPressManagerImage(url, emptyFetch);
  assert.equal(emptyResult.ok, false);
  if (!emptyResult.ok) assert.equal(emptyResult.reason, "empty-body");

  const bigBytes = new Uint8Array(1000);
  const oversizeFetch = fakeFetch({ [url]: () => imageResponse(bigBytes, "image/png") });
  const oversizeResult = await fetchPressManagerImage(url, oversizeFetch, 100);
  assert.equal(oversizeResult.ok, false);
  if (!oversizeResult.ok) assert.equal(oversizeResult.reason, "too-large");
});

test("fetchPressManagerImage returns bytes and declared content-type on success", async () => {
  const url = pmUrl(1);
  const bytes = minimalPng(2, 2);
  const okFetch = fakeFetch({ [url]: () => imageResponse(bytes, "image/png") });
  const result = await fetchPressManagerImage(url, okFetch);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.deepEqual([...result.bytes], [...bytes]);
    assert.equal(result.contentType, "image/png");
  }
});

// ---------------------------------------------------------------------------
// apply-core: global preflight (zero mutation on any failure)
// ---------------------------------------------------------------------------

function countingServices(base: ApplyServices): { services: ApplyServices; createCalls: number[] } {
  const calls: number[] = [];
  const services: ApplyServices = {
    adminList: () => base.adminList(),
    drafts: {
      create: (input) => {
        calls.push(1);
        return base.drafts.create(input);
      },
      get: (id) => base.drafts.get(id),
    },
  };
  return { services, createCalls: calls };
}

test("apply preflight fails closed on a wrong --confirm SHA — zero drafts created", async () => {
  const fixture = await withApplyFixture();
  try {
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2 }),
    ]);
    const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 2 });
    const { path: ledgerPath, dir } = tmpLedgerPath();
    const { services, createCalls } = countingServices(fixture.services);
    const result = await runApply({
      bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: "0".repeat(64), // deliberately wrong
      services,
      actorId: "test",
      now: () => "2026-01-01T00:00:00.000Z",
      uploadCoverImage: fixture.uploadCoverImage,
      ledgerPath,
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.stage, "preflight");
    assert.equal(createCalls.length, 0);
    rmSync(dir, { recursive: true, force: true });
  } finally {
    await fixture.close();
  }
});

test("apply preflight fails closed when the source SHA changed since prepare — zero drafts created", async () => {
  const fixture = await withApplyFixture();
  try {
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2 }),
    ]);
    const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 2 });
    const confirm = planSha256(plan);
    const { path: ledgerPath, dir } = tmpLedgerPath();
    const { services, createCalls } = countingServices(fixture.services);
    const result = await runApply({
      bundle,
      sourceSha256: "b".repeat(64), // deliberately different from plan.sourceSha256
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      services,
      actorId: "test",
      now: () => "2026-01-01T00:00:00.000Z",
      uploadCoverImage: fixture.uploadCoverImage,
      ledgerPath,
    });
    assert.equal(result.ok, false);
    assert.equal(createCalls.length, 0);
    rmSync(dir, { recursive: true, force: true });
  } finally {
    await fixture.close();
  }
});

test("apply preflight fails closed when ANY item is BLOCKED (unresolved) — zero drafts created for the whole batch", async () => {
  const fixture = await withApplyFixture();
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const title3 = "Empresa Exemplo anuncia novidade número 3";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({
        sequence: 2,
        subject: title2,
        body: releaseBody({ title: title2, images: [{ fotoId: 1, description: null }] }),
      }),
      makeMessage({ sequence: 3, subject: title3, body: releaseBody({ title: title3 }) }),
    ]);
    const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 3 });
    assert.ok(plan.items.some((item) => item.status === "BLOCKED"));
    const confirm = planSha256(plan);
    const { path: ledgerPath, dir } = tmpLedgerPath();
    const { services, createCalls } = countingServices(fixture.services);
    const result = await runApply({
      bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 3 },
      plan,
      confirmSha256: confirm,
      services,
      actorId: "test",
      now: () => "2026-01-01T00:00:00.000Z",
      uploadCoverImage: fixture.uploadCoverImage,
      ledgerPath,
    });
    assert.equal(result.ok, false);
    assert.equal(createCalls.length, 0);
    rmSync(dir, { recursive: true, force: true });
  } finally {
    await fixture.close();
  }
});

test("apply preflight fails closed when sequence 1's live CMS state doesn't match the plan's expectation — zero drafts created", async () => {
  const fixture = await withApplyFixture();
  try {
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2 }),
    ]);
    // No sequence-1 draft exists in this fresh CMS at all, and no
    // --cms-snapshot was used, so expectedContentId stays null.
    const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 2 });
    assert.equal(plan.sequence1.expectedContentId, null);
    const confirm = planSha256(plan);
    const { path: ledgerPath, dir } = tmpLedgerPath();
    const { services, createCalls } = countingServices(fixture.services);
    const result = await runApply({
      bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      services,
      actorId: "test",
      now: () => "2026-01-01T00:00:00.000Z",
      uploadCoverImage: fixture.uploadCoverImage,
      ledgerPath,
    });
    assert.equal(result.ok, false);
    assert.equal(createCalls.length, 0);
    rmSync(dir, { recursive: true, force: true });
  } finally {
    await fixture.close();
  }
});

// ---------------------------------------------------------------------------
// apply-core: real, successful end-to-end apply
// ---------------------------------------------------------------------------

/** Builds a plan whose sequence1.expectedContentId is resolved by first
 * creating a real sequence-1 draft directly through the same services the
 * test will later hand to runApply — proving the live-CMS preflight
 * against genuine state, not a mocked snapshot. */
async function withSequence1Draft(
  fixture: Awaited<ReturnType<typeof withApplyFixture>>,
  bundle: SourceBundle,
) {
  const goldMessage = bundle.messages.find((message) => message.sequence === 1)!;
  const title = goldMessage.subject.trim();
  const parsed = parsePressRelease(goldMessage.body, title);
  const document = buildEditorialDocument(parsed.bodyBlocks, []);
  const contentId = "existing-sequence-1-draft";
  await fixture.fullServices.drafts.create({
    contentId,
    kind: "release",
    metadata: { title, organizationRefs: [], caseIds: [], eventIds: [], taxonomyRefs: [] },
    document,
    now: "2025-01-01T00:00:00.000Z",
  });
  return contentId;
}

test("a full successful apply: creates drafts with source title/document, empty summary/byline/org/taxonomy, a real cover with real dimensions where applicable, no inline image blocks, and never calls a publish-shaped method", async () => {
  const fixture = await withApplyFixture();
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
          images: [{ fotoId: 1, description: "Uma foto de teste real com descrição de verdade" }],
        }),
      }),
      makeMessage({ sequence: 3, subject: title3, body: releaseBody({ title: title3 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture, bundle);

    const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 3 });
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);
    const { path: ledgerPath, dir } = tmpLedgerPath();

    const pngBytes = minimalPng(4, 3);
    const fetchImpl = fakeFetch({ [pmUrl(1)]: () => imageResponse(pngBytes, "image/png") });

    // A services wrapper proving publish is never invoked, even though the
    // real object exposes it — apply-core's own ApplyServices type doesn't
    // expose lifecycle at all, so this is a defense-in-depth confirmation.
    const fullServicesWithPublishGuard = {
      ...fixture.fullServices,
      lifecycle: {
        publish: () => {
          throw new Error("publish must never be called by the importer");
        },
        withdraw: () => {
          throw new Error("withdraw must never be called by the importer");
        },
      },
    };

    const result = await runApply({
      bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 3 },
      plan,
      confirmSha256: confirm,
      services: fullServicesWithPublishGuard as unknown as ApplyServices,
      actorId: "test",
      now: () => "2026-02-02T00:00:00.000Z",
      uploadCoverImage: fixture.uploadCoverImage,
      fetchImpl,
      ledgerPath,
    });

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(result.appliedSequences, [2, 3]);
      assert.equal(result.stoppedAtSequence, null);
    }

    const item2 = plan.items.find((entry) => entry.sequence === 2)!;
    const item3 = plan.items.find((entry) => entry.sequence === 3)!;

    const draft2 = await fixture.fullServices.drafts.get(item2.contentId);
    assert.ok(draft2);
    assert.equal(draft2!.kind, "release");
    assert.equal(draft2!.metadata.title, title2);
    assert.equal("summary" in draft2!.metadata, false);
    assert.equal("byline" in draft2!.metadata, false);
    assert.deepEqual(draft2!.metadata.organizationRefs, []);
    assert.deepEqual(draft2!.metadata.caseIds, []);
    assert.deepEqual(draft2!.metadata.eventIds, []);
    assert.deepEqual(draft2!.metadata.taxonomyRefs, []);
    assert.ok(draft2!.metadata.cover);
    assert.equal(draft2!.metadata.cover!.sourceDimensions.width, 4);
    assert.equal(draft2!.metadata.cover!.sourceDimensions.height, 3);
    assert.equal(draft2!.metadata.cover!.alt, "Uma foto de teste real com descrição de verdade");
    assert.equal(
      draft2!.document.blocks.some((block) => block.type === "image"),
      false,
    );

    const draft3 = await fixture.fullServices.drafts.get(item3.contentId);
    assert.ok(draft3);
    assert.equal(draft3!.metadata.cover, undefined);

    // No accessibility/rights confirmation is ever created by the importer.
    const reviews2 = await fixture.fullServices.mediaReviews.list(item2.contentId);
    assert.deepEqual(reviews2, []);

    rmSync(dir, { recursive: true, force: true });
  } finally {
    await fixture.close();
  }
});

test("an accessibility-review-required cover candidate is still imported as the alt text, but NEVER auto-confirmed", async () => {
  const fixture = await withApplyFixture();
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({
        sequence: 2,
        subject: title2,
        body: `IMPRENSA\n\n${title2}\n\nUm parágrafo qualquer.\n\nImagens relacionadas\n\nDivulgação\n\nEmpresa Exemplo\n\n[baixar em alta resolução](${pmUrl(1)})`,
      }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 2 });
    plan.sequence1.expectedContentId = seq1ContentId;
    assert.equal(plan.items[0]!.cover?.accessibilityReviewRequired, true);
    const confirm = planSha256(plan);
    const { path: ledgerPath, dir } = tmpLedgerPath();

    const pngBytes = minimalPng(2, 2);
    const fetchImpl = fakeFetch({ [pmUrl(1)]: () => imageResponse(pngBytes, "image/png") });

    const result = await runApply({
      bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      services: fixture.services,
      actorId: "test",
      now: () => "2026-02-02T00:00:00.000Z",
      uploadCoverImage: fixture.uploadCoverImage,
      fetchImpl,
      ledgerPath,
    });
    assert.equal(result.ok, true);
    const item = plan.items[0]!;
    const draft = await fixture.fullServices.drafts.get(item.contentId);
    assert.equal(draft!.metadata.cover!.alt, "Divulgação");
    const reviews = await fixture.fullServices.mediaReviews.list(item.contentId);
    assert.deepEqual(reviews, []);
    rmSync(dir, { recursive: true, force: true });
  } finally {
    await fixture.close();
  }
});

test("an HTML error page disguised with an image Content-Type is rejected by the real magic-byte sniff — no draft is created", async () => {
  const fixture = await withApplyFixture();
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({
        sequence: 2,
        subject: title2,
        body: releaseBody({
          title: title2,
          images: [{ fotoId: 1, description: "Uma descrição válida qualquer" }],
        }),
      }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 2 });
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);
    const { path: ledgerPath, dir } = tmpLedgerPath();

    const htmlBytes = new TextEncoder().encode("<html><body>Not Found</body></html>");
    const fetchImpl = fakeFetch({ [pmUrl(1)]: () => imageResponse(htmlBytes, "image/png") });

    const result = await runApply({
      bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      services: fixture.services,
      actorId: "test",
      now: () => "2026-02-02T00:00:00.000Z",
      uploadCoverImage: fixture.uploadCoverImage,
      fetchImpl,
      ledgerPath,
    });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(result.appliedSequences, []);
      assert.equal(result.stoppedAtSequence, 2);
    }
    const item = plan.items[0]!;
    assert.equal(await fixture.fullServices.drafts.get(item.contentId), null);
    rmSync(dir, { recursive: true, force: true });
  } finally {
    await fixture.close();
  }
});

test("an unsupported MIME type (e.g. SVG) and a MIME/bytes mismatch (real PNG bytes declared as JPEG) are both rejected — no draft created", async () => {
  const fixture = await withApplyFixture();
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({
        sequence: 2,
        subject: title2,
        body: releaseBody({
          title: title2,
          images: [{ fotoId: 1, description: "Uma descrição válida qualquer" }],
        }),
      }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 2 });
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);

    // SVG (unsupported type)
    {
      const { path: ledgerPath, dir } = tmpLedgerPath();
      const fetchImpl = fakeFetch({ [pmUrl(1)]: () => imageResponse(svgBytes(), "image/svg+xml") });
      const result = await runApply({
        bundle,
        sourceSha256: "a".repeat(64),
        batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
        plan,
        confirmSha256: confirm,
        services: fixture.services,
        actorId: "test",
        now: () => "2026-02-02T00:00:00.000Z",
        uploadCoverImage: fixture.uploadCoverImage,
        fetchImpl,
        ledgerPath,
      });
      assert.equal(result.ok, true);
      if (result.ok) assert.deepEqual(result.appliedSequences, []);
      rmSync(dir, { recursive: true, force: true });
    }

    // MIME/bytes mismatch: real PNG bytes, declared image/jpeg
    {
      const { path: ledgerPath, dir } = tmpLedgerPath();
      const pngBytes = minimalPng(2, 2);
      const fetchImpl = fakeFetch({ [pmUrl(1)]: () => imageResponse(pngBytes, "image/jpeg") });
      const result = await runApply({
        bundle,
        sourceSha256: "a".repeat(64),
        batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
        plan,
        confirmSha256: confirm,
        services: fixture.services,
        actorId: "test",
        now: () => "2026-02-02T00:00:00.000Z",
        uploadCoverImage: fixture.uploadCoverImage,
        fetchImpl,
        ledgerPath,
      });
      assert.equal(result.ok, true);
      if (result.ok) assert.deepEqual(result.appliedSequences, []);
      rmSync(dir, { recursive: true, force: true });
    }

    const item = plan.items[0]!;
    assert.equal(await fixture.fullServices.drafts.get(item.contentId), null);
  } finally {
    await fixture.close();
  }
});

test("duplicate cover bytes across two sequences reuse the same native mediaId (content-hash dedup, never re-uploaded)", async () => {
  const fixture = await withApplyFixture();
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const title3 = "Empresa Exemplo anuncia novidade número 3";
    const sharedBytes = minimalJpeg(5, 5);
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({
        sequence: 2,
        subject: title2,
        body: releaseBody({
          title: title2,
          images: [{ fotoId: 1, description: "Descrição da primeira foto compartilhada" }],
        }),
      }),
      makeMessage({
        sequence: 3,
        subject: title3,
        body: releaseBody({
          title: title3,
          images: [{ fotoId: 2, description: "Descrição da segunda foto compartilhada" }],
        }),
      }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 3 });
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);
    const { path: ledgerPath, dir } = tmpLedgerPath();

    const fetchImpl = fakeFetch({
      [pmUrl(1)]: () => imageResponse(sharedBytes, "image/jpeg"),
      [pmUrl(2)]: () => imageResponse(sharedBytes, "image/jpeg"),
    });

    const result = await runApply({
      bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 3 },
      plan,
      confirmSha256: confirm,
      services: fixture.services,
      actorId: "test",
      now: () => "2026-02-02T00:00:00.000Z",
      uploadCoverImage: fixture.uploadCoverImage,
      fetchImpl,
      ledgerPath,
    });
    assert.equal(result.ok, true);
    if (result.ok) assert.deepEqual(result.appliedSequences, [2, 3]);

    const draft2 = await fixture.fullServices.drafts.get(plan.items[0]!.contentId);
    const draft3 = await fixture.fullServices.drafts.get(plan.items[1]!.contentId);
    assert.equal(draft2!.metadata.cover!.mediaId, draft3!.metadata.cover!.mediaId);
    rmSync(dir, { recursive: true, force: true });
  } finally {
    await fixture.close();
  }
});

test("deterministic contentId prevents a duplicate draft: an unexpected pre-existing draft at the target contentId with no ledger entry STOPS the run with zero applied sequences", async () => {
  const fixture = await withApplyFixture();
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2, subject: title2, body: releaseBody({ title: title2 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 2 });
    plan.sequence1.expectedContentId = seq1ContentId;

    // Simulate an already-existing draft at the deterministic contentId,
    // created outside of this importer's own ledger-tracked flow.
    await fixture.fullServices.drafts.create({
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

    const confirm = planSha256(plan);
    const { path: ledgerPath, dir } = tmpLedgerPath();
    const result = await runApply({
      bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      services: fixture.services,
      actorId: "test",
      now: () => "2026-02-02T00:00:00.000Z",
      uploadCoverImage: fixture.uploadCoverImage,
      ledgerPath,
    });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(result.appliedSequences, []);
      assert.equal(result.stoppedAtSequence, 2);
      assert.match(result.stopReason ?? "", /no ledger entry recorded it/);
    }
    rmSync(dir, { recursive: true, force: true });
  } finally {
    await fixture.close();
  }
});

test("retry: a second apply run with the same ledger skips the already-applied sequence and does not error or duplicate", async () => {
  const fixture = await withApplyFixture();
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2, subject: title2, body: releaseBody({ title: title2 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 2 });
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);
    const { path: ledgerPath, dir } = tmpLedgerPath();

    const options = {
      bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      services: fixture.services,
      actorId: "test",
      now: () => "2026-02-02T00:00:00.000Z",
      uploadCoverImage: fixture.uploadCoverImage,
      ledgerPath,
    };
    const first = await runApply(options);
    assert.equal(first.ok, true);
    if (first.ok) assert.deepEqual(first.appliedSequences, [2]);

    const second = await runApply(options);
    assert.equal(second.ok, true);
    if (second.ok) {
      assert.deepEqual(second.appliedSequences, []);
      assert.deepEqual(second.skippedSequences, [2]);
      assert.equal(second.stoppedAtSequence, null);
    }
    rmSync(dir, { recursive: true, force: true });
  } finally {
    await fixture.close();
  }
});

test("a failure on sequence N prevents sequence N+1 from ever being attempted", async () => {
  const fixture = await withApplyFixture();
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
          images: [{ fotoId: 1, description: "Descrição válida da primeira" }],
        }),
      }),
      makeMessage({ sequence: 3, subject: title3, body: releaseBody({ title: title3 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 3 });
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);
    const { path: ledgerPath, dir } = tmpLedgerPath();

    // Sequence 2's cover download fails (404) — sequence 3 has no cover at
    // all, so it would otherwise succeed trivially; it must never run.
    const fetchImpl = fakeFetch({ [pmUrl(1)]: () => new Response("nope", { status: 404 }) });

    const result = await runApply({
      bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 3 },
      plan,
      confirmSha256: confirm,
      services: fixture.services,
      actorId: "test",
      now: () => "2026-02-02T00:00:00.000Z",
      uploadCoverImage: fixture.uploadCoverImage,
      fetchImpl,
      ledgerPath,
    });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(result.appliedSequences, []);
      assert.equal(result.stoppedAtSequence, 2);
    }
    const item3 = plan.items.find((entry) => entry.sequence === 3)!;
    assert.equal(await fixture.fullServices.drafts.get(item3.contentId), null);
    rmSync(dir, { recursive: true, force: true });
  } finally {
    await fixture.close();
  }
});

// ---------------------------------------------------------------------------
// apply-core: runApplyPreflight() — the read-only counterpart backing
// apply-live-cli.ts's --preflight-only, proven to share checkItemPreflight
// with runApply() rather than duplicating any of its logic.
// ---------------------------------------------------------------------------

test("documentHasInlineImageBlock flags a document containing an image block, and is false for one that doesn't", () => {
  assert.equal(
    documentHasInlineImageBlock({
      version: 2,
      blocks: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }],
    }),
    false,
  );
  assert.equal(
    documentHasInlineImageBlock({
      version: 2,
      blocks: [
        {
          type: "image",
          media: {
            kind: "native",
            mediaId: "m1",
            alt: "x",
            sourceDimensions: { width: 1, height: 1 },
          },
        },
      ],
    } as unknown as Parameters<typeof documentHasInlineImageBlock>[0]),
    true,
  );
});

test("runApplyPreflight cannot reach image fetch/upload, cannot create drafts, and cannot write the ledger — a successful preflight performs zero mutations", async () => {
  const fixture = await withApplyFixture();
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
          images: [{ fotoId: 1, description: "Uma foto de teste real com descrição de verdade" }],
        }),
      }),
      makeMessage({ sequence: 3, subject: title3, body: releaseBody({ title: title3 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 3 });
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);
    const { path: ledgerPath, dir } = tmpLedgerPath();
    const { services, createCalls } = countingServices(fixture.services);

    let fetchCalls = 0;
    const fetchImpl: FetchImpl = (async () => {
      fetchCalls++;
      throw new Error("fetchPressManagerImage must never be invoked during --preflight-only");
    }) as unknown as FetchImpl;
    let uploadCalls = 0;
    const uploadCoverImage: UploadCoverImage = async () => {
      uploadCalls++;
      throw new Error("uploadCoverImage must never be invoked during --preflight-only");
    };

    const result = await runApplyPreflight({
      bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 3 },
      plan,
      confirmSha256: confirm,
      services,
      actorId: "test",
      now: () => "2026-02-02T00:00:00.000Z",
      uploadCoverImage,
      fetchImpl,
      ledgerPath,
    });

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(result.readySequences, [2, 3]);
      assert.equal(result.stoppedAtSequence, null);
    }
    assert.equal(fetchCalls, 0);
    assert.equal(uploadCalls, 0);
    assert.equal(createCalls.length, 0);
    assert.equal(await fixture.fullServices.drafts.get(plan.items[0]!.contentId), null);
    assert.equal(await fixture.fullServices.drafts.get(plan.items[1]!.contentId), null);
    assert.throws(() => readFileSync(ledgerPath, "utf8"), /ENOENT/);

    // Proof of parity: the exact same options handed to the real runApply()
    // now succeed identically — the preflight predicted reality correctly.
    const applyResult = await runApply({
      bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 3 },
      plan,
      confirmSha256: confirm,
      services: fixture.services,
      actorId: "test",
      now: () => "2026-02-02T00:00:00.000Z",
      uploadCoverImage: fixture.uploadCoverImage,
      fetchImpl: fakeFetch({ [pmUrl(1)]: () => imageResponse(minimalPng(4, 3), "image/png") }),
      ledgerPath,
    });
    assert.equal(applyResult.ok, true);
    if (applyResult.ok) assert.deepEqual(applyResult.appliedSequences, [2, 3]);

    rmSync(dir, { recursive: true, force: true });
  } finally {
    await fixture.close();
  }
});

test("runApplyPreflight catches an unexpected deterministic-contentId collision without ever calling drafts.create", async () => {
  const fixture = await withApplyFixture();
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2, subject: title2, body: releaseBody({ title: title2 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 2 });
    plan.sequence1.expectedContentId = seq1ContentId;

    await fixture.fullServices.drafts.create({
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

    const confirm = planSha256(plan);
    const { path: ledgerPath, dir } = tmpLedgerPath();
    const { services, createCalls } = countingServices(fixture.services);
    const result = await runApplyPreflight({
      bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      services,
      actorId: "test",
      now: () => "2026-02-02T00:00:00.000Z",
      uploadCoverImage: fixture.uploadCoverImage,
      ledgerPath,
    });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.deepEqual(result.readySequences, []);
      assert.equal(result.stoppedAtSequence, 2);
      assert.match(result.stopReason ?? "", /no ledger entry recorded it/);
    }
    assert.equal(createCalls.length, 0);
    rmSync(dir, { recursive: true, force: true });
  } finally {
    await fixture.close();
  }
});

test("runApplyPreflight validates ledger/live-state agreement — a ledger entry whose recorded contentId has no matching live draft STOPS with zero mutation", async () => {
  const fixture = await withApplyFixture();
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2, subject: title2, body: releaseBody({ title: title2 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 2 });
    plan.sequence1.expectedContentId = seq1ContentId;
    const confirm = planSha256(plan);
    const { path: ledgerPath, dir } = tmpLedgerPath();

    // Ledger claims sequence 2 was already applied, but no such draft
    // actually exists live — a manual-investigation-required disagreement.
    appendLedgerEntry(ledgerPath, {
      sequence: 2,
      contentId: "a-contentId-that-was-never-actually-created",
      hashedGmailMessageId: hashGmailMessageId(bundle.messages[1]!.gmailMessageId),
      planSha256: confirm,
      createdAt: "2025-06-01T00:00:00.000Z",
      documentFingerprint: plan.items[0]!.documentFingerprint,
      coverMediaId: null,
    });

    const { services, createCalls } = countingServices(fixture.services);
    const result = await runApplyPreflight({
      bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      services,
      actorId: "test",
      now: () => "2026-02-02T00:00:00.000Z",
      uploadCoverImage: fixture.uploadCoverImage,
      ledgerPath,
    });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.stoppedAtSequence, 2);
      assert.match(result.stopReason ?? "", /CMS state does not confirm it/);
    }
    assert.equal(createCalls.length, 0);
    rmSync(dir, { recursive: true, force: true });
  } finally {
    await fixture.close();
  }
});

test("runApplyPreflight catches document-fingerprint drift since prepare, without ever calling drafts.create", async () => {
  const fixture = await withApplyFixture();
  try {
    const title2 = "Empresa Exemplo anuncia novidade número 2";
    const bundle = makeBundle([
      makeMessage({ sequence: 1, goldStandardExisting: true }),
      makeMessage({ sequence: 2, subject: title2, body: releaseBody({ title: title2 }) }),
    ]);
    const seq1ContentId = await withSequence1Draft(fixture, bundle);
    const plan = await buildPlanFor(bundle, "a".repeat(64), { ...DUMMY_FACTS, messageCount: 2 });
    plan.sequence1.expectedContentId = seq1ContentId;
    // Tamper with the recorded fingerprint as if the source/parser drifted
    // since prepare — never re-sign the plan, so this proves the check
    // fires even though --confirm still matches the (now-stale) plan SHA.
    plan.items[0]!.documentFingerprint = "0".repeat(64);
    const confirm = planSha256(plan);
    const { path: ledgerPath, dir } = tmpLedgerPath();
    const { services, createCalls } = countingServices(fixture.services);

    const result = await runApplyPreflight({
      bundle,
      sourceSha256: "a".repeat(64),
      batchFacts: { ...DUMMY_FACTS, messageCount: 2 },
      plan,
      confirmSha256: confirm,
      services,
      actorId: "test",
      now: () => "2026-02-02T00:00:00.000Z",
      uploadCoverImage: fixture.uploadCoverImage,
      ledgerPath,
    });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.stoppedAtSequence, 2);
      assert.match(result.stopReason ?? "", /fingerprint no longer matches/);
    }
    assert.equal(createCalls.length, 0);
    rmSync(dir, { recursive: true, force: true });
  } finally {
    await fixture.close();
  }
});

// ---------------------------------------------------------------------------
// Import-safety boundary (updated for Phase 2's apply-cli.ts exception)
// ---------------------------------------------------------------------------

test("only apply-cli.ts, apply-live-cli.ts, repair-tel-links-cli.ts and editorial-date-backfill-live-cli.ts may VALUE-import server/editorial persistence/admin/runtime/db/wrangler code — every other tools/release-import module (including apply-core.ts, repair-tel-links-core.ts and editorial-date-backfill-core.ts) stays provably mutation-incapable via type-only imports at most", () => {
  const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const files = readdirSync(new URL("../tools/release-import", import.meta.url)).filter((f) =>
    f.endsWith(".ts"),
  );
  const importLine = /^import[^\n]*from\s+["'][^"']+["'];?$/gm;
  const forbidden = /server\/editorial\/(persistence|admin|runtime|db)|wrangler|d1-types|r2-types/;
  for (const file of files) {
    if (
      [
        "apply-cli.ts",
        "apply-live-cli.ts",
        "repair-tel-links-cli.ts",
        "editorial-date-backfill-live-cli.ts",
      ].includes(file)
    )
      continue;
    const content = source(`tools/release-import/${file}`);
    const imports = content.match(importLine) ?? [];
    for (const line of imports) {
      if (/^import\s+type\b/.test(line)) continue;
      assert.doesNotMatch(
        line,
        forbidden,
        `${file} must not VALUE-import any D1/R2/persistence/admin/runtime module: ${line}`,
      );
    }
  }
});

test("apply-cli.ts's server/editorial value-imports are limited to the exact reviewed set, and it never imports wrangler directly", () => {
  const content = readFileSync(
    new URL("../tools/release-import/apply-cli.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(content, /from\s+["']wrangler["']/);
  const importLine = /^import[^\n]*from\s+["'][^"']+["'];?$/gm;
  const allowed = [
    "src/server/editorial/db/migrate.ts",
    "src/server/editorial/db/d1-types.ts",
    "src/server/editorial/db/r2-types.ts",
    "src/server/editorial/runtime/services.ts",
    "src/server/editorial/admin/media-upload.ts",
    "src/server/editorial/runtime/request-context.ts",
    "src/server/editorial/auth/index.ts",
  ];
  const valueImports = (content.match(importLine) ?? []).filter(
    (line: string) => !/^import\s+type\b/.test(line) && /server\/editorial\//.test(line),
  );
  for (const line of valueImports) {
    assert.ok(
      allowed.some((mod) => line.includes(mod)),
      `Unexpected server/editorial value-import in apply-cli.ts: ${line}`,
    );
  }
});

test("repair-tel-links-cli.ts's server/editorial value-imports are limited to the exact reviewed set, and it never imports wrangler directly", () => {
  const content = readFileSync(
    new URL("../tools/release-import/repair-tel-links-cli.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(content, /from\s+["']wrangler["']/);
  const importLine = /^import[^\n]*from\s+["'][^"']+["'];?$/gm;
  const allowed = [
    "src/server/editorial/db/migrate.ts",
    "src/server/editorial/db/d1-types.ts",
    "src/server/editorial/runtime/services.ts",
  ];
  const valueImports = (content.match(importLine) ?? []).filter(
    (line: string) => !/^import\s+type\b/.test(line) && /server\/editorial\//.test(line),
  );
  for (const line of valueImports) {
    assert.ok(
      allowed.some((mod) => line.includes(mod)),
      `Unexpected server/editorial value-import in repair-tel-links-cli.ts: ${line}`,
    );
  }
});

// ---------------------------------------------------------------------------
// Live runner (apply-live-cli.ts) — separate from the local runner, and
// scoped to exactly one Cloudflare account/D1/R2 triplet.
// ---------------------------------------------------------------------------

test("apply-live-cli.ts is a distinct module from apply-cli.ts, imports wrangler's getPlatformProxy (not apply-cli.ts's Miniflare), and its server/editorial value-imports are limited to the exact reviewed set", () => {
  const liveContent = readFileSync(
    new URL("../tools/release-import/apply-live-cli.ts", import.meta.url),
    "utf8",
  );
  const localContent = readFileSync(
    new URL("../tools/release-import/apply-cli.ts", import.meta.url),
    "utf8",
  );
  assert.notEqual(liveContent, localContent);
  assert.match(liveContent, /from\s+["']wrangler["']/);
  assert.match(liveContent, /getPlatformProxy/);
  assert.doesNotMatch(liveContent, /\bnew Miniflare\b/);
  assert.doesNotMatch(liveContent, /from\s+["']miniflare["']/);

  const importLine = /^import[^\n]*from\s+["'][^"']+["'];?$/gm;
  const allowed = [
    "src/server/editorial/db/d1-types.ts",
    "src/server/editorial/db/r2-types.ts",
    "src/server/editorial/runtime/services.ts",
    "src/server/editorial/admin/media-upload.ts",
    "src/server/editorial/runtime/request-context.ts",
    "src/server/editorial/auth/index.ts",
  ];
  const valueImports = (liveContent.match(importLine) ?? []).filter(
    (line: string) => !/^import\s+type\b/.test(line) && /server\/editorial\//.test(line),
  );
  for (const line of valueImports) {
    assert.ok(
      allowed.some((mod) => line.includes(mod)),
      `Unexpected server/editorial value-import in apply-live-cli.ts: ${line}`,
    );
  }
  // migrate.ts is deliberately NOT in the allowed set: the live runner never
  // runs migrations (or any raw SQL) against production D1.
  assert.doesNotMatch(liveContent, /server\/editorial\/db\/migrate\.ts/);
});

test("apply-live-cli.ts refuses any account id other than the one approved production account, before ever calling getPlatformProxy", () => {
  const content = readFileSync(
    new URL("../tools/release-import/apply-live-cli.ts", import.meta.url),
    "utf8",
  );
  const accountCheckIndex = content.indexOf("accountId !== REQUIRED_ACCOUNT_ID");
  const platformProxyCallIndex = content.indexOf("await getPlatformProxy");
  assert.ok(accountCheckIndex >= 0, "expected an explicit account-id equality check");
  assert.ok(platformProxyCallIndex >= 0, "expected a getPlatformProxy call");
  assert.ok(
    accountCheckIndex < platformProxyCallIndex,
    "account-id validation must happen before getPlatformProxy is ever called",
  );
});

test("apply-live-cli.ts's --preflight-only branch calls runApplyPreflight and returns before createUploadMediaHandler is ever constructed", () => {
  const content = readFileSync(
    new URL("../tools/release-import/apply-live-cli.ts", import.meta.url),
    "utf8",
  );
  assert.match(content, /runApplyPreflight/);
  const preflightBranchIndex = content.indexOf("if (preflightOnly)");
  const preflightBranchReturnIndex = content.indexOf("return;", preflightBranchIndex);
  // Search for the CALL site only, after the preflight-only branch's own
  // return — the file's top-of-file doc comment mentions
  // createUploadMediaHandler by name too, so a plain first-match indexOf
  // would find that instead.
  const uploadHandlerConstructionIndex = content.indexOf(
    "createUploadMediaHandler(",
    preflightBranchReturnIndex,
  );
  assert.ok(preflightBranchIndex >= 0, "expected an `if (preflightOnly)` branch");
  assert.ok(preflightBranchReturnIndex >= 0, "expected the preflight-only branch to return early");
  assert.ok(
    uploadHandlerConstructionIndex > preflightBranchReturnIndex,
    "createUploadMediaHandler must be constructed only AFTER the preflight-only branch has already returned",
  );
  // The stub handed to runApplyPreflight() throws if ever invoked — a
  // second, defense-in-depth proof that the boundary holds even if the
  // shared checkItemPreflight() logic ever regressed.
  assert.match(content, /uploadCoverImage must never be invoked in --preflight-only mode/);
});

test("apply-live-cli's temp Wrangler config points ONLY at the approved D1/R2 resources, with both bindings marked remote:true", async () => {
  const { buildLiveWranglerConfig, REQUIRED_ACCOUNT_ID } =
    await import("../tools/release-import/apply-live-cli.ts");
  const config = buildLiveWranglerConfig(REQUIRED_ACCOUNT_ID);
  assert.equal(config.account_id, "7c8a4be2dabda94421a2b5c324182209");
  assert.equal(config.d1_databases.length, 1);
  assert.equal(config.r2_buckets.length, 1);
  assert.equal(config.d1_databases[0]!.binding, "EDITORIAL_DB");
  assert.equal(config.d1_databases[0]!.database_name, "mm-editorial-production");
  assert.equal(config.d1_databases[0]!.database_id, "2b7740a3-4e23-478c-bedb-e59b66ee186e");
  assert.equal(config.d1_databases[0]!.remote, true);
  assert.equal(config.r2_buckets[0]!.binding, "EDITORIAL_MEDIA");
  assert.equal(config.r2_buckets[0]!.bucket_name, "mm-editorial-production-media");
  assert.equal(config.r2_buckets[0]!.remote, true);
  // No credentials/tokens ever belong in this config.
  assert.doesNotMatch(JSON.stringify(config), /token|secret|api[_-]?key/i);
});

test("apply-live-cli.ts contains no deploy command/path and never calls a publication lifecycle method", () => {
  const content = readFileSync(
    new URL("../tools/release-import/apply-live-cli.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(content, /\bwrangler\s+deploy\b/);
  assert.doesNotMatch(content, /["']deploy["']/);
  assert.doesNotMatch(content, /\.publish\s*\(/);
  assert.doesNotMatch(content, /lifecycle/);
});
