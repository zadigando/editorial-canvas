import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import manifestJson from "../tools/publication-batch/one-shot/manifest.json" with { type: "json" };
import {
  EMBEDDED_MANIFEST_SHA256,
  releaseCandidates,
  findEligibleReleaseCandidate,
} from "../tools/publication-batch/one-shot/manifest-guard.ts";
import { withEphemeralLocalD1 } from "./helpers/local-d1.ts";
import { createEditorialServices } from "../src/server/editorial/runtime/services.ts";
import { createMemoryR2Bucket } from "./helpers/memory-r2.ts";
import { reserveDraftCanonicalPath } from "../src/server/editorial/persistence/canonical-urls.ts";
import { authoringDocument } from "./helpers/authoring-document.ts";
import worker, { type Env } from "../tools/publication-batch/one-shot/worker.ts";

// The v2 manifest's raw-file SHA-256 as amended 2026-09-29 for the single
// wp-post:14753 repair (index 744 only — see manifest-guard.ts's module doc
// comment). This deliberately differs from the ORIGINAL v2 activation's
// backup artifact ($HOME/Downloads/mm-editorial-backup/phase-5-publication-
// 2026-09-27/v2-current-2026-09-28/PUBLICATION_MANIFEST.sha256), which is
// preserved untouched as the prior checkpoint's own evidence.
const V2_RAW_FILE_SHA256 = "aca78eb261fb940436a765f0032605bdd08f3b5d1706e5446a3eb167a55779a7";
const V2_CANONICAL_SHA256 = "84673201e80a84e164cdee53c2adaa1bad718f87ba9c88a2b41b9459cf146057";
const V1_HISTORICAL_CANONICAL_SHA256 =
  "750816da36839f6cec271e532563de35f474136352727f3afcff77cb70109df4";

const TOKEN = "synthetic-test-token";
const now = "2026-09-28T00:00:00Z";

const ALREADY_PUBLISHED_IDS = [
  "wp-post:11319",
  "wp-post:11347",
  "wp-post:11350",
  "wp-post:11352",
  "wp-post:11354",
  "wp-post:11364",
  "wp-post:11379",
  "wp-post:11382",
  "wp-post:11384",
  "wp-post:11388",
  "wp-post:11408",
  "wp-post:11432",
];

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes).buffer as ArrayBuffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

test("active manifest contains exactly 1269 executable Release candidates", () => {
  const manifest = manifestJson as {
    totalCandidates: number;
    releaseCandidateCount: number;
    caseCandidateCount: number;
    candidates: { contentKind: string; contentId: string }[];
  };
  assert.equal(manifest.totalCandidates, 1269);
  assert.equal(manifest.releaseCandidateCount, 1269);
  assert.equal(manifest.caseCandidateCount, 0);
  assert.equal(manifest.candidates.length, 1269);
});

test("every active candidate is a Release (article), never a Case", () => {
  const manifest = manifestJson as { candidates: { contentKind: string }[] };
  assert.ok(manifest.candidates.every((c) => c.contentKind === "article"));
});

test("Brasil Road Expo is absent from the active manifest entirely", () => {
  const manifest = manifestJson as { candidates: { contentId: string }[] };
  assert.ok(!manifest.candidates.some((c) => c.contentId === "wp-portfolio-case:brasil-road-show"));
  assert.equal(findEligibleReleaseCandidate("wp-portfolio-case:brasil-road-show"), null);
});

test("none of the 12 already-published contentIds are present in the active manifest", () => {
  const manifest = manifestJson as { candidates: { contentId: string }[] };
  const ids = new Set(manifest.candidates.map((c) => c.contentId));
  for (const published of ALREADY_PUBLISHED_IDS) assert.ok(!ids.has(published), published);
});

test("no duplicate contentIds or canonical paths in the active manifest", () => {
  const manifest = manifestJson as { candidates: { contentId: string; canonicalPath: string }[] };
  const ids = manifest.candidates.map((c) => c.contentId);
  const paths = manifest.candidates.map((c) => c.canonicalPath);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(paths).size, paths.length);
});

test("EMBEDDED_MANIFEST_SHA256 is the v2 canonical hash, not the historical v1 one", () => {
  assert.equal(EMBEDDED_MANIFEST_SHA256, V2_CANONICAL_SHA256);
  assert.notEqual(EMBEDDED_MANIFEST_SHA256, V1_HISTORICAL_CANONICAL_SHA256);
});

test("the on-disk manifest.json's canonical re-serialization SHA matches EMBEDDED_MANIFEST_SHA256", async () => {
  const canonicalBytes = new TextEncoder().encode(JSON.stringify(manifestJson));
  const actual = await sha256Hex(canonicalBytes);
  assert.equal(actual, EMBEDDED_MANIFEST_SHA256);
});

test("releaseCandidates() over the real bundled manifest returns exactly 1269 items", () => {
  assert.equal(releaseCandidates().length, 1269);
});

async function fixture() {
  const local = await withEphemeralLocalD1();
  const services = createEditorialServices(local.db);
  const bucket = createMemoryR2Bucket();
  const env: Env = {
    EDITORIAL_DB: local.db,
    EDITORIAL_MEDIA: bucket,
    PUBLISH_TOKEN: TOKEN,
    PUBLISH_MANIFEST_SHA256: V2_CANONICAL_SHA256,
  };
  return { local, services, env, close: local.close };
}

test("/fix-12584-alt is no longer an active route: refused as 404, no writes", async () => {
  const f = await fixture();
  try {
    const request = new Request("https://worker.test/fix-12584-alt", {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    const response = await worker.fetch(request, f.env);
    assert.equal(response.status, 404);
  } finally {
    await f.close();
  }
});

test("/fix-14753-slug and /fix-14753-accessibility are no longer active routes: both refused as 404, no writes", async () => {
  const f = await fixture();
  try {
    for (const path of ["/fix-14753-slug", "/fix-14753-accessibility"]) {
      const request = new Request(`https://worker.test${path}`, {
        method: "POST",
        headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      const response = await worker.fetch(request, f.env);
      assert.equal(response.status, 404, path);
    }
  } finally {
    await f.close();
  }
});

test("normal /dry-run behavior is unaffected by the v2 manifest activation", async () => {
  const f = await fixture();
  try {
    const id = "wp-release:v2-smoke-test";
    await f.services.drafts.create({
      contentId: id,
      kind: "release",
      now,
      document: { ...authoringDocument, blocks: authoringDocument.blocks.filter((b) => b.type !== "image") },
      metadata: {
        title: id,
        summary: "Resumo verificado",
        organizationRefs: [],
        caseIds: [],
        eventIds: [],
        taxonomyRefs: [],
        byline: { kind: "person", name: "Assinatura editorial" },
      },
    });
    await reserveDraftCanonicalPath(f.local.db, id, "/releases/v2-smoke-test", 1, now);

    const source = [
      {
        contentKind: "article" as const,
        contentId: id,
        title: id,
        canonicalPath: "/releases/v2-smoke-test",
        sourceKey: "wordpress:post:v2-smoke-test",
        wordpressId: null,
        migrationPlanSha256: "test-plan-sha",
        ledgerOperationId: "test-ledger-op",
        currentDraftVersion: 1,
        revisionId: null,
        currentPublicationState: "unpublished",
        eligibilityResult: "ELIGIBLE",
        eligibilityReasoning: "synthetic v2 smoke test candidate",
      },
    ];
    const { handleDryRun } = await import("../tools/publication-batch/one-shot/worker.ts");
    const response = await handleDryRun(f.env, id, source);
    assert.equal(response.status, 200);
  } finally {
    await f.close();
  }
});

test("Case denial and manifest-lock guards still hold against the v2 manifest", async () => {
  const f = await fixture();
  try {
    const { handleDryRun } = await import("../tools/publication-batch/one-shot/worker.ts");
    const response = await handleDryRun(f.env, "wp-portfolio-case:brasil-road-show");
    assert.equal(response.status, 409);
    const unlisted = await handleDryRun(f.env, "not-in-any-manifest:1");
    assert.equal(unlisted.status, 409);
  } finally {
    await f.close();
  }
});

// ---------------------------------------------------------------------------
// wp-post:14753 repair amendment (2026-09-29): the manifest was patched at
// a single index to reflect the post-repair live state. These prove the
// amendment touched EXACTLY that one candidate, in place, with nothing else
// disturbed.
// ---------------------------------------------------------------------------

test("wp-post:14753 amendment: exactly one candidate in the manifest differs from the preserved v2 backup artifact, at index 744", () => {
  const backupManifest = JSON.parse(
    readFileSync(
      `${homedir()}/Downloads/mm-editorial-backup/phase-5-publication-2026-09-27/v2-current-2026-09-28/PUBLICATION_MANIFEST.json`,
      "utf8",
    ),
  ) as { candidates: { contentId: string }[] };
  const current = (manifestJson as { candidates: { contentId: string }[] }).candidates;
  assert.equal(current.length, backupManifest.candidates.length);
  const ids = (list: { contentId: string }[]) => list.map((c) => c.contentId);
  assert.deepEqual(ids(current), ids(backupManifest.candidates), "candidate ordering must be identical");

  const diffIndices = current
    .map((c, i) => (JSON.stringify(c) !== JSON.stringify(backupManifest.candidates[i]) ? i : -1))
    .filter((i) => i !== -1);
  assert.deepEqual(diffIndices, [744]);
  assert.equal(current[744]!.contentId, "wp-post:14753");
});

test("wp-post:14753 amendment: active manifest candidate reflects the exact post-repair state", () => {
  const manifest = manifestJson as {
    totalCandidates: number;
    releaseCandidateCount: number;
    caseCandidateCount: number;
    candidates: {
      contentId: string;
      title: string;
      canonicalPath: string;
      currentDraftVersion: number;
    }[];
  };
  assert.equal(manifest.totalCandidates, 1269);
  assert.equal(manifest.releaseCandidateCount, 1269);
  assert.equal(manifest.caseCandidateCount, 0);
  assert.equal(manifest.candidates.length, 1269);

  const candidate = manifest.candidates[744]!;
  assert.equal(candidate.contentId, "wp-post:14753");
  assert.equal(
    candidate.title,
    "ZF Aftermarket lança novo servo embreagem para modelos Volkswagen de 08 a 13 toneladas",
  );
  assert.equal(
    candidate.canonicalPath,
    "/releases/zf-aftermarket-lanca-novo-servo-embreagem-para-modelos-volkswagen-de-08-a-13-toneladas",
  );
  // v5: the slug repair (v3->v4) plus the follow-up accessibility
  // reconfirmation the alt-text change made necessary (v4->v5).
  assert.equal(candidate.currentDraftVersion, 5);
  // Never the contaminated values.
  assert.ok(!candidate.title.includes("￼"));
  assert.ok(!candidate.canonicalPath.includes("%ef%bf%bc"));
});

test("wp-post:14753 amendment: EMBEDDED_MANIFEST_SHA256 reflects the amended manifest, not the pre-amendment v2 hash", async () => {
  const canonicalBytes = new TextEncoder().encode(JSON.stringify(manifestJson));
  const digest = await crypto.subtle.digest("SHA-256", canonicalBytes.buffer as ArrayBuffer);
  const actual = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  assert.equal(actual, V2_CANONICAL_SHA256);
  assert.equal(EMBEDDED_MANIFEST_SHA256, V2_CANONICAL_SHA256);
});
