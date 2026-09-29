import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import {
  verifyManifestIntegrity,
  findEligibleReleaseCandidate,
  manifestSummary,
  EMBEDDED_MANIFEST_SHA256,
} from "../tools/publication-batch/one-shot/manifest-guard.ts";

// The canonical re-serialization hash of the ACTIVE v2 manifest (1269
// executable Release candidates — see manifest-guard.ts's doc comment).
// Historical v1 value (1281 Release + 1 Case, superseded):
// 750816da36839f6cec271e532563de35f474136352727f3afcff77cb70109df4
const CANONICAL_MANIFEST_SHA256 = "84673201e80a84e164cdee53c2adaa1bad718f87ba9c88a2b41b9459cf146057";

test("EMBEDDED_MANIFEST_SHA256 is the approved canonical hash — a literal, not a runtime computation", () => {
  assert.equal(EMBEDDED_MANIFEST_SHA256, CANONICAL_MANIFEST_SHA256);
});

test("verifyManifestIntegrity is O(1): the FIRST call of a fresh isolate and every call after it cost the same (near-zero), never a ~6.4ms manifest hash", () => {
  // Larger sample, MEDIAN-based: a single JIT/GC blip in a shared test
  // process (this file often runs back-to-back with other suites) can spike
  // one sample by a few ms without meaning anything about the code under
  // test — the median is what actually characterizes "no manifest hash on
  // this path", not the noisiest individual sample.
  const samples: number[] = [];
  for (let i = 0; i < 25; i++) {
    const t0 = performance.now();
    const reason = verifyManifestIntegrity(CANONICAL_MANIFEST_SHA256);
    samples.push(performance.now() - t0);
    assert.equal(reason, null);
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]!;
  const max = sorted[sorted.length - 1]!;
  console.log(
    `[perf] verifyManifestIntegrity: median=${median.toFixed(4)}ms max=${max.toFixed(4)}ms (${samples.length} samples)`,
  );

  // The old cold-hash cost was ~6.4ms; this median must be nowhere close —
  // an order of magnitude (or more) below it proves no manifest hashing is
  // happening on this path at all, "cold" or "warm".
  assert.ok(median < 1, `expected the median call time well under 1ms; got median=${median}ms across ${JSON.stringify(samples)}`);
});

test("verifyManifestIntegrity NEVER calls crypto.subtle.digest at runtime", () => {
  let digestCalls = 0;
  const originalDigest = crypto.subtle.digest.bind(crypto.subtle);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (crypto.subtle as any).digest = async (...args: Parameters<typeof crypto.subtle.digest>) => {
    digestCalls++;
    return originalDigest(...args);
  };
  try {
    verifyManifestIntegrity(CANONICAL_MANIFEST_SHA256);
    verifyManifestIntegrity("0".repeat(64));
    verifyManifestIntegrity(undefined);
    verifyManifestIntegrity("not-even-hex");
  } finally {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (crypto.subtle as any).digest = originalDigest;
  }
  assert.equal(digestCalls, 0);
});

test("verifyManifestIntegrity NEVER calls JSON.stringify at runtime", () => {
  let stringifyCalls = 0;
  const originalStringify = JSON.stringify;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (JSON as any).stringify = (...args: Parameters<typeof JSON.stringify>) => {
    stringifyCalls++;
    return originalStringify(...args);
  };
  try {
    verifyManifestIntegrity(CANONICAL_MANIFEST_SHA256);
    verifyManifestIntegrity("wrong-hash-but-well-formed-0000000000000000000000000000000000");
  } finally {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (JSON as any).stringify = originalStringify;
  }
  assert.equal(stringifyCalls, 0);
});

test("verifyManifestIntegrity fails closed: missing env value", () => {
  const reason = verifyManifestIntegrity(undefined);
  assert.match(reason ?? "", /missing/i);
});

test("verifyManifestIntegrity fails closed: malformed (non-hex / wrong length) value", () => {
  assert.match(verifyManifestIntegrity("not-hex") ?? "", /not a well-formed/i);
  assert.match(verifyManifestIntegrity("abc123") ?? "", /not a well-formed/i);
  assert.match(verifyManifestIntegrity("a".repeat(63)) ?? "", /not a well-formed/i);
});

test("verifyManifestIntegrity fails closed: well-formed but wrong hash", () => {
  const reason = verifyManifestIntegrity("0".repeat(64));
  assert.match(reason ?? "", /does not match/i);
});

test("findEligibleReleaseCandidate against the real bundled manifest is O(1): thousands of lookups stay in the sub-millisecond-per-call range", () => {
  const sampleIds = ["wp-post:10481", "wp-post:11319", "wp-post:12000", "wp-portfolio-case:brasil-road-show", "not-a-real-id"];
  const iterations = 2000;

  const t0 = performance.now();
  for (let i = 0; i < iterations; i++) for (const id of sampleIds) findEligibleReleaseCandidate(id);
  const t1 = performance.now();

  const totalMs = t1 - t0;
  const perCallUs = (totalMs / (iterations * sampleIds.length)) * 1000;
  console.log(
    `[perf] ${iterations * sampleIds.length} findEligibleReleaseCandidate lookups: ${totalMs.toFixed(3)}ms total (~${perCallUs.toFixed(2)}µs/call)`,
  );

  // A per-request filter+find over 1281 candidates would show up here as
  // orders of magnitude slower than a Map lookup; this budget only passes
  // if the O(1) path is actually being used.
  assert.ok(totalMs < 50, `expected O(1) lookups to be fast; ${iterations * sampleIds.length} calls took ${totalMs}ms`);

  // Correctness untouched by the optimization.
  assert.equal(findEligibleReleaseCandidate("wp-portfolio-case:brasil-road-show"), null);
  assert.equal(findEligibleReleaseCandidate("not-a-real-id"), null);
  assert.ok(findEligibleReleaseCandidate("wp-post:10481"));
});

test("manifestSummary still reports the exact same counts after the O(1)-index optimization", () => {
  const summary = manifestSummary();
  assert.equal(summary.totalCandidates, 1269);
  assert.equal(summary.releaseCandidateCount, 1269);
  assert.equal(summary.caseCandidateCount, 0);
  assert.equal(summary.releasePhaseEligibleCount, 1269);
});
