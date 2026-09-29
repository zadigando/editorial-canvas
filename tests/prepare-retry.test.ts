import assert from "node:assert/strict";
import { test } from "node:test";
import {
  runPrepareWithRecovery,
  runPrepareUntilReady,
  type CallFn,
  type TransportResult,
} from "../tools/publication-batch/one-shot/prepare-retry.ts";

const noopSleep = async () => {};

const READY_NORMALIZATION: TransportResult = {
  status: 200,
  json: { ok: true, contentId: "x", media: [{ target: "body.blocks.0.media", status: "already-native", matchesUsage: true }] },
};
const READY_READINESS: TransportResult = {
  status: 200,
  json: {
    ok: true,
    contentId: "x",
    state: "READY",
    blockers: [],
    media: [{ target: "body.blocks.0.media", source: "ready", delivery: "ready", rights: "ready", accessibility: "ready" }],
  },
};
const NOT_READY_READINESS: TransportResult = {
  status: 200,
  json: {
    ok: true,
    contentId: "x",
    state: "BLOCKED",
    blockers: [{ code: "CONTENT_REVIEW_REQUIRED", path: "readiness" }],
    media: [{ target: "body.blocks.0.media", source: "ready", delivery: "ready", rights: "review-required", accessibility: "review-required" }],
  },
};

function mockCall(script: {
  prepare?: (attempt: number) => TransportResult | Promise<TransportResult>;
  normalization?: TransportResult;
  readiness?: TransportResult;
}): { call: CallFn; calls: { path: string; contentId: string }[] } {
  const calls: { path: string; contentId: string }[] = [];
  let prepareAttempt = 0;
  const call: CallFn = async (path, body) => {
    const contentId = (body as { contentId: string }).contentId;
    calls.push({ path, contentId });
    if (path === "prepare-media-review") {
      prepareAttempt++;
      if (!script.prepare) throw new Error("no prepare script provided");
      return script.prepare(prepareAttempt);
    }
    if (path === "inspect-media-normalization") return script.normalization ?? { status: 500, json: null };
    if (path === "inspect-media-review") return script.readiness ?? { status: 500, json: null };
    throw new Error(`unexpected path ${path}`);
  };
  return { call, calls };
}

test("prepare-media-review succeeds on the first try with no retry involved", async () => {
  const { call, calls } = mockCall({
    prepare: () => ({ status: 200, json: { ok: true, confirm: { newVersion: 2 } } }),
  });
  const outcome = await runPrepareWithRecovery(call, "wp-post:1", { sleep: noopSleep });
  assert.equal(outcome.outcome, "success");
  if (outcome.outcome === "success") assert.equal(outcome.recoveredAfterTransientError, false);
  assert.equal(calls.filter((c) => c.path === "prepare-media-review").length, 1);
});

test("503 after the operation already completed: read-only inspection proves READY and the batch continues without any new write", async () => {
  const { call, calls } = mockCall({
    prepare: () => ({ status: 503, json: { error: "upstream timeout" } }),
    normalization: READY_NORMALIZATION,
    readiness: READY_READINESS,
  });
  const outcome = await runPrepareWithRecovery(call, "wp-post:11687", { sleep: noopSleep });
  assert.equal(outcome.outcome, "success");
  if (outcome.outcome === "success") assert.equal(outcome.recoveredAfterTransientError, true);
  // Exactly ONE prepare-media-review attempt — recovery never re-writes.
  assert.equal(calls.filter((c) => c.path === "prepare-media-review").length, 1);
  assert.equal(calls.filter((c) => c.path === "inspect-media-normalization").length, 1);
  assert.equal(calls.filter((c) => c.path === "inspect-media-review").length, 1);
});

test("503 before confirmation actually landed: recovery check proves incomplete, retry on the same endpoint concludes it", async () => {
  const { call, calls } = mockCall({
    prepare: (attempt) =>
      attempt === 1
        ? { status: 503, json: { error: "upstream timeout" } }
        : { status: 200, json: { ok: true, confirm: { newVersion: 2 } } },
    normalization: { status: 200, json: { ok: true, media: [] } },
    readiness: NOT_READY_READINESS,
  });
  const outcome = await runPrepareWithRecovery(call, "wp-post:1", { sleep: noopSleep });
  assert.equal(outcome.outcome, "success");
  if (outcome.outcome === "success") {
    assert.equal(outcome.recoveredAfterTransientError, false);
    assert.equal(outcome.attempts, 2);
  }
  assert.equal(calls.filter((c) => c.path === "prepare-media-review").length, 2);
});

test("persistent 503 across all 3 attempts, never provably complete: aborts", async () => {
  const { call, calls } = mockCall({
    prepare: () => ({ status: 503, json: { error: "upstream timeout" } }),
    normalization: { status: 200, json: { ok: true, media: [] } },
    readiness: NOT_READY_READINESS,
  });
  const outcome = await runPrepareWithRecovery(call, "wp-post:1", { sleep: noopSleep, maxAttempts: 3 });
  assert.equal(outcome.outcome, "aborted-after-retries");
  if (outcome.outcome === "aborted-after-retries") assert.equal(outcome.attempts, 3);
  assert.equal(calls.filter((c) => c.path === "prepare-media-review").length, 3);
});

test("network error behaves exactly like a transient HTTP status (retries, can recover)", async () => {
  let attempt = 0;
  const calls: string[] = [];
  const call: CallFn = async (path, body) => {
    calls.push(path);
    if (path === "prepare-media-review") {
      attempt++;
      if (attempt === 1) throw new TypeError("fetch failed");
      return { status: 200, json: { ok: true } };
    }
    if (path === "inspect-media-normalization") return { status: 200, json: { ok: true, media: [] } };
    if (path === "inspect-media-review") return { status: 200, json: { ok: true, state: "BLOCKED", media: [] } };
    throw new Error("unexpected");
  };
  const outcome = await runPrepareWithRecovery(call, "wp-post:1", { sleep: noopSleep });
  assert.equal(outcome.outcome, "success");
  assert.equal(attempt, 2);
});

test("409 (semantic conflict) is never retried", async () => {
  const { call, calls } = mockCall({
    prepare: () => ({ status: 409, json: { ok: false, reason: "Draft version drift" } }),
  });
  const outcome = await runPrepareWithRecovery(call, "wp-post:1", { sleep: noopSleep });
  assert.equal(outcome.outcome, "semantic-failure");
  if (outcome.outcome === "semantic-failure") assert.equal(outcome.status, 409);
  assert.equal(calls.filter((c) => c.path === "prepare-media-review").length, 1);
  assert.equal(calls.filter((c) => c.path !== "prepare-media-review").length, 0);
});

test("401 is never retried", async () => {
  const { call, calls } = mockCall({ prepare: () => ({ status: 401, json: { ok: false, reason: "Unauthorized." } }) });
  const outcome = await runPrepareWithRecovery(call, "wp-post:1", { sleep: noopSleep });
  assert.equal(outcome.outcome, "semantic-failure");
  if (outcome.outcome === "semantic-failure") assert.equal(outcome.status, 401);
  assert.equal(calls.length, 1);
});

test("403 is never retried", async () => {
  const { call, calls } = mockCall({ prepare: () => ({ status: 403, json: { ok: false, reason: "Forbidden." } }) });
  const outcome = await runPrepareWithRecovery(call, "wp-post:1", { sleep: noopSleep });
  assert.equal(outcome.outcome, "semantic-failure");
  if (outcome.outcome === "semantic-failure") assert.equal(outcome.status, 403);
  assert.equal(calls.length, 1);
});

test("a recovered item's outcome carries the CURRENT version, never implying a second bump", async () => {
  const readinessWithVersion: TransportResult = {
    status: 200,
    json: { ok: true, contentId: "wp-post:11687", state: "READY", blockers: [], media: [] },
  };
  const { call } = mockCall({
    prepare: () => ({ status: 503, json: { error: "upstream timeout" } }),
    normalization: { status: 200, json: { ok: true, media: [] } },
    readiness: readinessWithVersion,
  });
  const outcome = await runPrepareWithRecovery(call, "wp-post:11687", { sleep: noopSleep });
  assert.equal(outcome.outcome, "success");
  if (outcome.outcome === "success") {
    assert.equal(outcome.recoveredAfterTransientError, true);
    // The recovered result IS the read-only readiness inspection — no write
    // response, no version-bump claim, ever produced by this recovery path.
    assert.deepEqual(outcome.result, readinessWithVersion.json);
  }
});

// --- runPrepareUntilReady: bounded/checkpointed protocol traversal ---

function mockCheckpointCall(script: {
  legacyTargetCountForBound?: number;
  prepareResponses: (TransportResult | (() => TransportResult))[];
}): { call: CallFn; calls: { path: string }[] } {
  const calls: { path: string }[] = [];
  let prepareIndex = 0;
  const call: CallFn = async (path) => {
    calls.push({ path });
    if (path === "inspect-media-normalization") {
      const count = script.legacyTargetCountForBound ?? 0;
      return {
        status: 200,
        json: {
          ok: true,
          media: Array.from({ length: count }, (_, i) => ({
            target: `body.blocks.${i}.media`,
            status: "legacy-needs-copy",
            matchesUsage: false,
          })),
        },
      };
    }
    if (path === "prepare-media-review") {
      const entry = script.prepareResponses[prepareIndex];
      if (entry === undefined) throw new Error("mockCheckpointCall: ran out of scripted prepare responses");
      prepareIndex++;
      return typeof entry === "function" ? entry() : entry;
    }
    throw new Error(`mockCheckpointCall: unexpected path ${path}`);
  };
  return { call, calls };
}

test("runPrepareUntilReady walks the MEDIA_PREPARATION_IN_PROGRESS checkpoints automatically, with no manual intervention, until READY", async () => {
  const { call, calls } = mockCheckpointCall({
    legacyTargetCountForBound: 2,
    prepareResponses: [
      { status: 200, json: { ok: true, state: "MEDIA_PREPARATION_IN_PROGRESS", normalizedThisRequest: 1, remainingLegacy: 1 } },
      { status: 200, json: { ok: true, state: "MEDIA_PREPARATION_IN_PROGRESS", normalizedThisRequest: 1, remainingLegacy: 0 } },
      { status: 200, json: { ok: true, state: "READY", confirm: { newVersion: 2 } } },
    ],
  });
  const outcome = await runPrepareUntilReady(call, "wp-post:multi", { sleep: noopSleep });
  assert.equal(outcome.outcome, "success");
  if (outcome.outcome === "success") {
    assert.equal(outcome.checkpoints, 3);
    assert.equal((outcome.result as { state: string }).state, "READY");
  }
  // One prior inspect-media-normalization call for the bound, then exactly 3 prepare calls.
  assert.equal(calls.filter((c) => c.path === "prepare-media-review").length, 3);
});

test("runPrepareUntilReady aborts (does not loop forever) once the per-item checkpoint limit is exhausted", async () => {
  const { call } = mockCheckpointCall({
    legacyTargetCountForBound: 1, // limit = 1 + 3 = 4
    prepareResponses: [
      { status: 200, json: { ok: true, state: "MEDIA_PREPARATION_IN_PROGRESS", normalizedThisRequest: 1, remainingLegacy: 3 } },
      { status: 200, json: { ok: true, state: "MEDIA_PREPARATION_IN_PROGRESS", normalizedThisRequest: 1, remainingLegacy: 3 } },
      { status: 200, json: { ok: true, state: "MEDIA_PREPARATION_IN_PROGRESS", normalizedThisRequest: 1, remainingLegacy: 3 } },
      { status: 200, json: { ok: true, state: "MEDIA_PREPARATION_IN_PROGRESS", normalizedThisRequest: 1, remainingLegacy: 3 } },
    ],
  });
  const outcome = await runPrepareUntilReady(call, "wp-post:stuck", { sleep: noopSleep });
  assert.equal(outcome.outcome, "aborted-checkpoint-limit");
  if (outcome.outcome === "aborted-checkpoint-limit") {
    assert.equal(outcome.checkpoints, 4);
    assert.equal(outcome.limit, 4);
  }
});

test("runPrepareUntilReady aborts immediately on a semantic error mid-sequence, never treating it as progress", async () => {
  const { call, calls } = mockCheckpointCall({
    legacyTargetCountForBound: 3,
    prepareResponses: [
      { status: 200, json: { ok: true, state: "MEDIA_PREPARATION_IN_PROGRESS", normalizedThisRequest: 1, remainingLegacy: 2 } },
      { status: 409, json: { ok: false, reason: "Draft version drift: live=3 manifest=1" } },
    ],
  });
  const outcome = await runPrepareUntilReady(call, "wp-post:drift-mid-sequence", { sleep: noopSleep });
  assert.equal(outcome.outcome, "semantic-failure");
  if (outcome.outcome === "semantic-failure") assert.equal(outcome.status, 409);
  // Never called a 3rd time after the semantic failure.
  assert.equal(calls.filter((c) => c.path === "prepare-media-review").length, 2);
});

test("runPrepareUntilReady recovers from a transient error mid-sequence via the same per-call retry, then continues checkpoints normally", async () => {
  const { call } = mockCheckpointCall({
    legacyTargetCountForBound: 2,
    prepareResponses: [
      { status: 200, json: { ok: true, state: "MEDIA_PREPARATION_IN_PROGRESS", normalizedThisRequest: 1, remainingLegacy: 1 } },
      { status: 503, json: { error: "upstream timeout" } },
      { status: 200, json: { ok: true, state: "MEDIA_PREPARATION_IN_PROGRESS", normalizedThisRequest: 1, remainingLegacy: 0 } },
      { status: 200, json: { ok: true, state: "READY", confirm: { newVersion: 2 } } },
    ],
  });
  // The recovery check after the 503 must find "not yet complete" so it
  // retries prepare-media-review rather than falsely declaring success —
  // mockCheckpointCall's own inspect-media-normalization stub always
  // reports legacy-needs-copy targets, which is exactly "not complete".
  const outcome = await runPrepareUntilReady(call, "wp-post:transient-mid-sequence", { sleep: noopSleep });
  assert.equal(outcome.outcome, "success");
  if (outcome.outcome === "success") assert.equal(outcome.checkpoints, 3);
});
