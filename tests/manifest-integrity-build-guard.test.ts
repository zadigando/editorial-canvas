/**
 * BUILD/TEST-TIME cryptographic proof for the disposable Worker's embedded
 * manifest — this is the ONLY place the manifest's SHA-256 is ever
 * (re)computed. The Worker's runtime (manifest-guard.ts's
 * verifyManifestIntegrity()) does a plain O(1) string comparison against
 * the literal EMBEDDED_MANIFEST_SHA256 constant; THIS test is what proves
 * that literal is actually correct for the on-disk manifest.json, using
 * exactly the same historical algorithm the Worker used to compute it live
 * (before that cost was moved out of the request path):
 *   SHA-256(JSON.stringify(manifestJson))
 *
 * If manifest.json is ever edited without consciously updating
 * EMBEDDED_MANIFEST_SHA256 to match, this test fails BEFORE any deploy —
 * that's the whole point of moving the proof here instead of the runtime.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import manifestJson from "../tools/publication-batch/one-shot/manifest.json" with { type: "json" };
import { EMBEDDED_MANIFEST_SHA256 } from "../tools/publication-batch/one-shot/manifest-guard.ts";

// The manifest SHA-256 approved in the phase-5 v2 publication review (see
// manifest-guard.ts's module doc comment for the full provenance chain).
// Historical v1 value (1281 Release + 1 Case, superseded):
// 750816da36839f6cec271e532563de35f474136352727f3afcff77cb70109df4
const APPROVED_CANONICAL_MANIFEST_SHA256 =
  "84673201e80a84e164cdee53c2adaa1bad718f87ba9c88a2b41b9459cf146057";

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes).buffer as ArrayBuffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

test("the on-disk manifest.json's canonical SHA-256 matches EMBEDDED_MANIFEST_SHA256 (the runtime's O(1) comparison constant)", async () => {
  const canonicalBytes = new TextEncoder().encode(JSON.stringify(manifestJson));
  const actual = await sha256Hex(canonicalBytes);
  assert.equal(
    actual,
    EMBEDDED_MANIFEST_SHA256,
    "manifest.json changed without updating EMBEDDED_MANIFEST_SHA256 in manifest-guard.ts — update the constant consciously, or this is an unreviewed manifest drift.",
  );
});

test("the on-disk manifest.json's canonical SHA-256 matches the currently-approved publication hash", async () => {
  const canonicalBytes = new TextEncoder().encode(JSON.stringify(manifestJson));
  const actual = await sha256Hex(canonicalBytes);
  assert.equal(actual, APPROVED_CANONICAL_MANIFEST_SHA256);
});

test("candidate counts match what the approved v2 executable manifest is expected to contain", () => {
  const manifest = manifestJson as { totalCandidates: number; releaseCandidateCount: number; caseCandidateCount: number };
  assert.equal(manifest.totalCandidates, 1269);
  assert.equal(manifest.releaseCandidateCount, 1269);
  assert.equal(manifest.caseCandidateCount, 0);
});
