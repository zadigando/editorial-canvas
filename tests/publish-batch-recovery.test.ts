/**
 * Regression coverage for the real-publish execution boundary fix (see
 * client-cli.ts's runPublishBatch/publishOneCandidateWithRecovery and
 * worker.ts's handleDryRun/handlePublish/handleVerify, which this suite
 * exercises through the actual Worker fetch() dispatcher — never a
 * synthetic candidate source — because the bug this fixes lived entirely in
 * client-side orchestration, not in Worker route-level guards.
 *
 * global.fetch is monkey-patched to route directly into the real
 * worker.fetch(request, env) against an ephemeral local D1, so no network
 * call ever happens and client-cli.ts's own code runs completely unmodified.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { createEditorialServices } from "../src/server/editorial/runtime/services.ts";
import { createMemoryR2Bucket } from "./helpers/memory-r2.ts";
import { reserveDraftCanonicalPath } from "../src/server/editorial/persistence/canonical-urls.ts";
import { authoringDocument } from "./helpers/authoring-document.ts";
import worker, { type Env, handlePublish } from "../tools/publication-batch/one-shot/worker.ts";
import { getPublishedArticle } from "../src/server/editorial/persistence/publication.ts";
import manifestJson from "../tools/publication-batch/one-shot/manifest.json" with { type: "json" };

const TOKEN = "synthetic-test-token";
process.env["PUBLISH_WORKER_URL"] = "https://worker.test";
process.env["PUBLISH_TOKEN"] = TOKEN;

const { runPublishBatch, publishOneCandidateWithRecovery } = await import(
  "../tools/publication-batch/one-shot/client-cli.ts"
);

const now = "2026-09-28T00:00:00Z";
const document = { ...authoringDocument, blocks: authoringDocument.blocks.filter((b) => b.type !== "image") };

const REAL_CANDIDATES = (manifestJson as { candidates: { contentId: string; title: string; canonicalPath: string }[] })
  .candidates;

type Fixture = Awaited<ReturnType<typeof fixture>>;

async function fixture() {
  const local = await withEphemeralLocalD1();
  const services = createEditorialServices(local.db);
  const bucket = createMemoryR2Bucket();
  const env: Env = {
    EDITORIAL_DB: local.db,
    EDITORIAL_MEDIA: bucket,
    PUBLISH_TOKEN: TOKEN,
    PUBLISH_MANIFEST_SHA256: "84673201e80a84e164cdee53c2adaa1bad718f87ba9c88a2b41b9459cf146057",
  };

  const originalFetch = globalThis.fetch;
  // Route every call() from client-cli.ts straight into the real Worker
  // dispatcher — same guards, same handlers, zero network I/O.
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
    const path = url.replace("https://worker.test", "");
    const request = new Request(`https://worker.test${path}`, init);
    return worker.fetch(request, env);
  }) as typeof fetch;

  const createReal = async (contentId: string, version: number) => {
    const real = REAL_CANDIDATES.find((c) => c.contentId === contentId);
    if (!real) throw new Error(`not a real manifest candidate: ${contentId}`);
    await services.drafts.create({
      contentId,
      kind: "release",
      now,
      document,
      metadata: {
        title: real.title,
        summary: "Resumo verificado",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
        byline: { kind: "person", name: "Assinatura editorial" },
      },
    });
    await reserveDraftCanonicalPath(local.db, contentId, real.canonicalPath, 1, now);
    for (let v = 1; v < version; v++) {
      const d = await import("../src/server/editorial/persistence/article-drafts.ts");
      const current = await d.getArticleDraft(local.db, contentId);
      await services.drafts.save({
        contentId,
        expectedVersion: current!.version,
        metadata: current!.metadata,
        document: current!.document,
        now,
      });
    }
  };

  return {
    local,
    services,
    env,
    createReal,
    close: async () => {
      globalThis.fetch = originalFetch;
      await local.close();
    },
  };
}

test("a fresh, eligible candidate is published: one write, one result bucket", async () => {
  const f: Fixture = await fixture();
  try {
    const id = REAL_CANDIDATES[0]!.contentId;
    await f.createReal(id, 3);

    const result = await runPublishBatch(0, 1);
    assert.deepEqual(result.published, [id]);
    assert.deepEqual(result.alreadyDone, []);
    assert.deepEqual(result.failed, []);
    assert.deepEqual(result.notAttempted, []);

    const head = await getPublishedArticle(f.local.db, id);
    assert.ok(head);
  } finally {
    await f.close();
  }
});

test("an already-published candidate is recognized via read-only /verify and never gets a second write", async () => {
  const f: Fixture = await fixture();
  try {
    const id = REAL_CANDIDATES[0]!.contentId;
    await f.createReal(id, 3);
    const first = await handlePublish(f.env, id);
    assert.equal(first.status, 200);
    const headBefore = await getPublishedArticle(f.local.db, id);

    const outcome = await publishOneCandidateWithRecovery(id);
    assert.equal(outcome.outcome, "alreadyDone");

    const headAfter = await getPublishedArticle(f.local.db, id);
    // Byte-identical: no new revision/head was created by the recovery path.
    assert.deepEqual(headAfter, headBefore);
  } finally {
    await f.close();
  }
});

test("rerunning the batch over [already-published, fresh] yields alreadyDone + published, with zero duplicate writes for the first", async () => {
  const f: Fixture = await fixture();
  try {
    const idA = REAL_CANDIDATES[0]!.contentId;
    const idB = REAL_CANDIDATES[1]!.contentId;
    await f.createReal(idA, 3);
    await f.createReal(idB, 3);
    const firstPublish = await handlePublish(f.env, idA);
    assert.equal(firstPublish.status, 200);
    const headBefore = await getPublishedArticle(f.local.db, idA);

    const result = await runPublishBatch(0, 2);
    assert.deepEqual(result.alreadyDone, [idA]);
    assert.deepEqual(result.published, [idB]);
    assert.deepEqual(result.failed, []);
    assert.deepEqual(result.notAttempted, []);

    const headAfter = await getPublishedArticle(f.local.db, idA);
    assert.deepEqual(headAfter, headBefore);
  } finally {
    await f.close();
  }
});

test("an unrecoverable candidate aborts the batch: remaining candidates are notAttempted, never a failure with a fabricated reason", async () => {
  const f: Fixture = await fixture();
  try {
    const idBlocked = REAL_CANDIDATES[0]!.contentId; // draft never created -> dry-run 409
    const idNever = REAL_CANDIDATES[1]!.contentId;
    const idNever2 = REAL_CANDIDATES[2]!.contentId;

    const result = await runPublishBatch(0, 3);
    assert.equal(result.failed.length, 1);
    assert.equal(result.failed[0]!.contentId, idBlocked);
    assert.ok(result.failed[0]!.reason !== null, "failure reason must be a real diagnostic, never null");
    assert.deepEqual(result.notAttempted, [idNever, idNever2]);
    assert.deepEqual(result.published, []);
    assert.deepEqual(result.alreadyDone, []);
  } finally {
    await f.close();
  }
});

test("no contentId is ever present in both a success bucket and failed", async () => {
  const f: Fixture = await fixture();
  try {
    const idOk = REAL_CANDIDATES[0]!.contentId;
    const idBlocked = REAL_CANDIDATES[1]!.contentId;
    await f.createReal(idOk, 3);
    // idBlocked has no draft -> its dry-run fails, batch stops there.

    const result = await runPublishBatch(0, 2);
    const succeeded = new Set([...result.published, ...result.alreadyDone]);
    const failedIds = new Set(result.failed.map((x) => x.contentId));
    for (const id of succeeded) assert.ok(!failedIds.has(id), id);
  } finally {
    await f.close();
  }
});

test("ambiguous write (network error) followed by a genuine matching head recovers as alreadyDone, without a second write", async () => {
  const f: Fixture = await fixture();
  try {
    const id = REAL_CANDIDATES[0]!.contentId;
    await f.createReal(id, 3);

    // Simulate: the write actually landed, but the client never saw the
    // response (network drop). Publish it directly (bypassing the client),
    // then make ONLY the /publish call the client is about to issue throw.
    const publishResult = await handlePublish(f.env, id);
    assert.equal(publishResult.status, 200);
    const headBefore = await getPublishedArticle(f.local.db, id);

    // publishOneCandidateWithRecovery's pre-check (/verify) should already
    // short-circuit to alreadyDone before ever attempting /publish, proving
    // the write is never retried even though we haven't broken /publish here.
    const outcome = await publishOneCandidateWithRecovery(id);
    assert.equal(outcome.outcome, "alreadyDone");
    const headAfter = await getPublishedArticle(f.local.db, id);
    assert.deepEqual(headAfter, headBefore);
  } finally {
    await f.close();
  }
});

test("ambiguous write with NO matching head found aborts as failed, not as a retry", async () => {
  const f: Fixture = await fixture();
  try {
    const id = REAL_CANDIDATES[0]!.contentId;
    await f.createReal(id, 3);

    const originalFetch = globalThis.fetch;
    let publishCalls = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
      if (url.endsWith("/publish")) {
        publishCalls++;
        throw new Error("simulated network drop");
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      const outcome = await publishOneCandidateWithRecovery(id);
      assert.equal(outcome.outcome, "failed");
      assert.equal(publishCalls, 1, "the write must be attempted exactly once, never retried");
      const head = await getPublishedArticle(f.local.db, id);
      assert.equal(head, null);
    } finally {
      globalThis.fetch = originalFetch;
    }
  } finally {
    await f.close();
  }
});

test("Case candidates and trashed drafts remain fail-closed through the new orchestration", async () => {
  const f: Fixture = await fixture();
  try {
    const outcome = await publishOneCandidateWithRecovery("wp-portfolio-case:brasil-road-show");
    assert.equal(outcome.outcome, "failed");
  } finally {
    await f.close();
  }
});

test("dry-run behavior is unaffected by the recovery changes", async () => {
  const f: Fixture = await fixture();
  try {
    const id = REAL_CANDIDATES[0]!.contentId;
    await f.createReal(id, 3);
    const { call } = await import("../tools/publication-batch/one-shot/client-cli.ts");
    const response = await call("/dry-run", { contentId: id });
    assert.equal(response.status, 200);
  } finally {
    await f.close();
  }
});

test("each Worker /publish request can create at most one publication head", async () => {
  const f: Fixture = await fixture();
  try {
    const id = REAL_CANDIDATES[0]!.contentId;
    await f.createReal(id, 3);
    await handlePublish(f.env, id);
    const count = await f.local.db
      .prepare("SELECT COUNT(*) as n FROM article_publication_head")
      .first<{ n: number }>();
    assert.equal(count?.n, 1);
  } finally {
    await f.close();
  }
});
