import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { article } from "./fixtures/archive.ts";
import { reviewMedia, text } from "./fixtures/editorial-renderer.ts";
import type { Article } from "../src/content/domain/archive.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import type {
  DocumentRevisionArtifact,
  DocumentRevisionBinding,
  ArticleReviewEvidence,
} from "../src/content/domain/article-revision.ts";
import { assembleArticleRevision } from "../src/content/assemble-article-revision.ts";
import { evaluateArticleDelivery } from "../src/content/article-delivery.ts";
import {
  assessArticleReadiness,
  articleMediaReviewTargets,
} from "../src/content/article-readiness.ts";
import {
  articleMetadataFingerprint,
  contentFingerprint,
  canonicalContentJson,
} from "../src/content/fingerprint.ts";
import { auditRevisionBindings } from "../src/content/validate-binding-registry.ts";

const now = "2026-09-04T12:00:00Z";
const publication = { channel: "public", exposure: "standard", now } as const;
test("explicit normalization review resolves warnings but never a partial blocked body", async () => {
  for (const status of ["review-required", "blocked"] as const) {
    const input = await proposal();
    input.body.normalizationStatus = status;
    input.binding.normalizationStatus = status;
    const value = await valid(input);
    const result = assessArticleReadiness(value, {
      assemblyId: value.assemblyId,
      normalization: "ready",
      media: [],
      checks: [],
    });
    assert.equal(result.state, status === "blocked" ? "blocked" : "ready");
  }
});
const doc = (word = "Body A"): EditorialDocument => ({
  version: 1,
  blocks: [{ type: "paragraph", content: [text(word)] }],
});
async function proposal(a: Article = article(), document = doc()) {
  const body: DocumentRevisionArtifact = {
    identity: { ...a.revision.identity },
    document,
    trace: {
      sourceKey: "test-source",
      sourceRevision: "source-r1",
      normalizationVersion: "editorial-document-v1",
      inputFingerprint: "test-source-fingerprint",
    },
    normalizationStatus: "complete",
  };
  const binding: DocumentRevisionBinding = {
    version: 1,
    identity: { ...a.revision.identity },
    metadataFingerprint: await articleMetadataFingerprint(a),
    bodyFingerprint: await contentFingerprint(document),
    traceFingerprint: await contentFingerprint(body.trace),
    normalizationStatus: body.normalizationStatus,
  };
  return {
    article: a,
    body,
    binding,
    snapshot: { articles: [a], organizations: [], cases: [], events: [], terms: [] },
  };
}
function authorize(a: Article) {
  a.revision.authorization = {
    ...a.revision.identity,
    approvedAt: "2026-09-03T12:00:00Z",
    publishAt: "2026-09-03T12:00:00Z",
  };
}
async function valid(input: Awaited<ReturnType<typeof proposal>>) {
  const result = await assembleArticleRevision(input);
  assert.equal(result.valid, true, JSON.stringify(result.diagnostics));
  if (!result.valid) throw Error("Expected valid assembly");
  return result.value;
}
async function fails(input: unknown, code: string) {
  const result = await assembleArticleRevision(input);
  assert.equal(result.valid, false);
  assert.ok(
    result.diagnostics.some((d) => d.code === code),
    JSON.stringify(result),
  );
  return result;
}

test("01 matching Article/body assembles with one composed metadata record", async () => {
  const input = await proposal(),
    value = await valid(input);
  assert.deepEqual(value.article, input.article);
  assert.deepEqual(value.body.document, input.body.document);
  assert.match(value.assemblyId, /^article-assembly-v1:[a-f0-9]{64}$/);
});
test("02 body contentId mismatch fails without relabeling", async () => {
  const input = await proposal();
  input.body.identity.contentId = "other";
  await fails(input, "CONTENT_ID_MISMATCH");
  assert.equal(input.body.identity.contentId, "other");
});
test("03 body revisionId mismatch fails", async () => {
  const input = await proposal();
  input.body.identity.revisionId = "r2";
  await fails(input, "REVISION_ID_MISMATCH");
});
test("04 unknown/executable document rejected before fingerprints", async () => {
  const input = await proposal();
  await fails(
    {
      ...input,
      body: { ...input.body, document: { version: 1, blocks: [{ type: "html", html: "attack" }] } },
    },
    "INVALID_DOCUMENT",
  );
});
test("05 missing body/document blocks assembly", async () => {
  const input = await proposal();
  await fails({ ...input, body: null }, "MISSING_DOCUMENT");
  await fails({ ...input, body: { ...input.body, document: undefined } }, "MISSING_DOCUMENT");
});
test("06 unchanged source/body produces deterministic identity regardless of object key order", async () => {
  const input = await proposal();
  assert.deepEqual(
    await assembleArticleRevision(input),
    await assembleArticleRevision(structuredClone(input)),
  );
  assert.equal(await contentFingerprint({ b: 2, a: 1 }), await contentFingerprint({ a: 1, b: 2 }));
});
test("07 changed body changes fingerprint and draft proposal identity", async () => {
  const a = await proposal(),
    b = await proposal(article(), doc("Body B"));
  assert.notEqual(a.binding.bodyFingerprint, b.binding.bodyFingerprint);
  assert.notEqual((await valid(a)).assemblyId, (await valid(b)).assemblyId);
});
test("08 changed body cannot reuse the retained expected binding", async () => {
  const input = await proposal();
  input.body.document = doc("Body B");
  await fails(input, "BODY_FINGERPRINT_MISMATCH");
});
test("09 old approved revision stays valid independently of edited revision", async () => {
  const old = await proposal();
  authorize(old.article);
  const initial = await evaluateArticleDelivery(old, { publication });
  assert.equal(initial.deliverable, true);
  const newer = article();
  newer.revision.identity.revisionId = "article-a-r2";
  const next = await proposal(newer, doc("Body B"));
  assert.equal((await evaluateArticleDelivery(next, { publication })).deliverable, false);
  assert.equal((await evaluateArticleDelivery(old, { publication })).deliverable, true);
});
test("10 new revision without authorization remains non-public even when ready", async () => {
  const input = await proposal();
  const result = await evaluateArticleDelivery(input, { publication });
  assert.equal(result.readiness.state, "ready");
  assert.deepEqual(result.publication, { outcome: "denied", reason: "unauthorized" });
  assert.equal(result.deliverable, false);
});
test("11 authorization cannot override invalid assembly or trigger publication evaluation", async () => {
  const input = await proposal();
  authorize(input.article);
  input.body.document = doc("Body B");
  const result = await evaluateArticleDelivery(input, { publication });
  assert.equal(result.publication, null);
  assert.equal(result.reason, "invalid-assembly");
  assert.equal(result.deliverable, false);
});
test("12 release and editorial share the same assembly path", async () => {
  for (const kind of ["release", "editorial"] as const) {
    const a = article();
    a.kind = kind;
    assert.equal((await valid(await proposal(a))).article.kind, kind);
  }
});
test("13 WordPress provenance is reused without conferring publication", async () => {
  const a = article();
  a.revision.provenance = {
    system: "wordpress",
    sourceSite: "https://example.test/",
    sourceType: "post",
    sourceId: 42,
    originalUrl: "https://example.test/story/",
    extractedAt: "2026-09-02T12:00:00Z",
  };
  const input = await proposal(a);
  assert.deepEqual((await valid(input)).article.revision.provenance, a.revision.provenance);
  assert.equal(
    (await evaluateArticleDelivery(input, { publication })).publication?.outcome,
    "denied",
  );
});
test("14 native body needs no WordPress staging", async () =>
  assert.equal((await valid(await proposal())).article.revision.provenance.system, "native"));
test("15 external CMS provenance/body works independently", async () => {
  const a = article();
  a.revision.provenance = {
    system: "external",
    sourceSystem: "future-cms",
    sourceId: "opaque-42",
    extractedAt: "2026-09-02T12:00:00Z",
  };
  assert.equal((await valid(await proposal(a))).article.revision.provenance.system, "external");
});
test("16 generic trace is retained; unexpected source revision is rejected", async () => {
  const input = await proposal();
  assert.deepEqual((await valid(input)).body.trace, input.body.trace);
  input.body.trace.sourceRevision = "other";
  await fails(input, "BODY_TRACE_MISMATCH");
});
test("17 unresolved critical media requires review, not invalid assembly", async () => {
  const input = await proposal(article(), {
    version: 1,
    blocks: [
      {
        type: "image",
        media: reviewMedia({
          logicalId: null,
          legacy: { ...reviewMedia().legacy, stagedMediaKey: null },
        }),
      },
    ],
  });
  const result = assessArticleReadiness(await valid(input));
  assert.equal(result.state, "review-required");
  assert.ok(result.diagnostics.some((d) => d.code === "UNRESOLVED_CRITICAL_MEDIA"));
});
test("18 missing alt/review cannot be automatically approved", async () => {
  const input = await proposal(article(), {
    version: 1,
    blocks: [{ type: "image", media: reviewMedia({ alt: null }) }],
  });
  const value = await valid(input),
    evidence: ArticleReviewEvidence = {
      assemblyId: value.assemblyId,
      media: articleMediaReviewTargets(value).map((target) => ({
        target,
        source: "ready",
        accessibility: "ready",
        rights: "ready",
        delivery: "ready",
      })),
      checks: [],
    };
  const readiness = assessArticleReadiness(value, evidence);
  assert.equal(readiness.state, "review-required");
  assert.ok(readiness.diagnostics.some((d) => d.code === "ACCESSIBILITY_REVIEW_REQUIRED"));
});
test("19 review-required and authorization stay separate under explicit delivery policy", async () => {
  const input = await proposal(article(), {
    version: 1,
    blocks: [{ type: "image", media: reviewMedia() }],
  });
  authorize(input.article);
  const strict = await evaluateArticleDelivery(input, { publication });
  assert.equal(strict.publication?.outcome, "allowed");
  assert.equal(strict.readiness.state, "review-required");
  assert.equal(strict.deliverable, false);
  const permissive = await evaluateArticleDelivery(input, {
    publication,
    readinessPolicy: "allow-review-required",
  });
  assert.equal(permissive.deliverable, true);
});
test("20 readiness never grants publication authorization", async () => {
  const result = await evaluateArticleDelivery(await proposal(), { publication });
  assert.equal(result.readiness.state, "ready");
  assert.equal(result.deliverable, false);
});
test("21 authorization never grants media rights/delivery readiness", async () => {
  const input = await proposal(article(), {
    version: 1,
    blocks: [{ type: "image", media: reviewMedia() }],
  });
  authorize(input.article);
  const result = await evaluateArticleDelivery(input, { publication });
  assert.ok(result.readiness.diagnostics.some((d) => d.path.endsWith(".rights")));
  assert.equal(result.publication?.outcome, "allowed");
  assert.equal(result.deliverable, false);
});
const codeFiles = [
  "assemble-article-revision.ts",
  "article-readiness.ts",
  "article-delivery.ts",
  "fingerprint.ts",
  "validate-binding-registry.ts",
  "domain/article-revision.ts",
];
test("22 no content-to-presentation/React dependencies", () => {
  for (const name of codeFiles) {
    const source = readFileSync(new URL(`../src/content/${name}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /from\s+["'][^"']*(react|presentation)/);
  }
});
test("23 no WordPress tooling, Vite, network, clock or random dependencies", () => {
  for (const name of codeFiles) {
    const source = readFileSync(new URL(`../src/content/${name}`, import.meta.url), "utf8");
    assert.doesNotMatch(
      source,
      /wordpress-probe|import\.meta|process\.env|Date\.now|new Date\(|Math\.random|\bfetch\(/,
    );
  }
});
test("24 deterministic full delivery output and no input mutation", async () => {
  const input = await proposal(),
    copy = structuredClone(input);
  assert.deepEqual(
    await evaluateArticleDelivery(input, { publication }),
    await evaluateArticleDelivery(input, { publication }),
  );
  assert.deepEqual(input, copy);
});
test("required regression: old approval cannot authorize new revision/body", async () => {
  const old = await proposal();
  authorize(old.article);
  const a = article();
  a.revision.identity.revisionId = "r2";
  const next = await proposal(a, doc("Body B"));
  next.article.revision.authorization = old.article.revision.authorization;
  await fails(next, "INVALID_ARTICLE_METADATA");
  assert.equal((await evaluateArticleDelivery(next, { publication })).publication, null);
});
test("same-ID rebinding is rejected against retained manifests, identical reimport is idempotent", async () => {
  const a = await proposal(),
    b = await proposal(article(), doc("Body B"));
  assert.equal(auditRevisionBindings([a.binding, a.binding]).valid, true);
  const result = auditRevisionBindings([a.binding, b.binding]);
  assert.equal(result.valid, false);
  assert.equal(result.diagnostics[0]?.code, "REVISION_REBOUND");
});
test("metadata mutation is detected while approval/lifecycle changes do not rewrite content", async () => {
  const input = await proposal();
  authorize(input.article);
  await valid(input);
  input.article.revision.availability = "withdrawn";
  await valid(input);
  assert.equal((await evaluateArticleDelivery(input, { publication })).deliverable, false);
  input.article.title = "Changed";
  await fails(input, "METADATA_FINGERPRINT_MISMATCH");
});
test("unsupported version fails until explicitly supported; trace still must match", async () => {
  const input = await proposal();
  input.body.trace.normalizationVersion = "cms-v2";
  input.binding.traceFingerprint = await contentFingerprint(input.body.trace);
  await fails(input, "UNSUPPORTED_NORMALIZATION_VERSION");
  assert.equal(
    (await assembleArticleRevision(input, { supportedNormalizationVersions: ["cms-v2"] })).valid,
    true,
  );
});
test("normalization assessment cannot be silently changed", async () => {
  const input = await proposal();
  input.body.normalizationStatus = "review-required";
  await fails(input, "NORMALIZATION_STATUS_MISMATCH");
});
test("blocked normalization is never deliverable even under review allowance", async () => {
  const input = await proposal();
  input.body.normalizationStatus = "blocked";
  input.binding.normalizationStatus = "blocked";
  authorize(input.article);
  const result = await evaluateArticleDelivery(input, {
    publication,
    readinessPolicy: "allow-review-required",
  });
  assert.equal(result.assembly.valid, true);
  assert.equal(result.readiness.state, "blocked");
  assert.equal(result.deliverable, false);
});
test("missing organizations and stale snapshot membership fail integrity", async () => {
  const input = await proposal();
  input.article.organizationRefs = [{ organizationId: "missing", role: "mentioned" }];
  input.binding.metadataFingerprint = await articleMetadataFingerprint(input.article);
  await fails(input, "INTEGRITY_FAILURE");
  const other = await proposal();
  await fails({ ...other, snapshot: { ...other.snapshot, articles: [] } }, "INTEGRITY_FAILURE");
});
test("diagnostics accumulate metadata, body and integrity failures", async () => {
  const input = await proposal();
  const result = await assembleArticleRevision({
    ...input,
    article: { ...input.article, kind: "unknown" },
    body: null,
    snapshot: {},
  });
  assert.equal(result.valid, false);
  assert.ok(new Set(result.diagnostics.map((d) => d.code)).size >= 3);
});
test("review evidence belongs to exact assembly and cannot target missing media", async () => {
  const value = await valid(await proposal());
  assert.equal(
    assessArticleReadiness(value, { assemblyId: "other", media: [], checks: [] }).state,
    "blocked",
  );
  assert.equal(
    assessArticleReadiness(value, {
      assemblyId: value.assemblyId,
      media: [
        {
          target: "missing",
          source: "ready",
          accessibility: "ready",
          rights: "ready",
          delivery: "ready",
        },
      ],
      checks: [],
    }).state,
    "blocked",
  );
});
test("empty alt needs explicit decorative-intent review; linked empty alt remains unresolved", async () => {
  for (const link of [undefined, "https://example.test/image"]) {
    const input = await proposal(article(), {
      version: 1,
      blocks: [{ type: "image", media: reviewMedia({ alt: "", link }) }],
    });
    const value = await valid(input);
    assert.equal(assessArticleReadiness(value).state, "review-required");
    const evidence: ArticleReviewEvidence = {
      assemblyId: value.assemblyId,
      checks: [],
      media: articleMediaReviewTargets(value).map((target) => ({
        target,
        source: "ready",
        accessibility: "ready",
        rights: "ready",
        delivery: "ready",
      })),
    };
    assert.equal(assessArticleReadiness(value, evidence).state, link ? "review-required" : "ready");
  }
});
test("generic upstream accessibility findings affect readiness without renderer import", async () => {
  const value = await valid(await proposal());
  const result = assessArticleReadiness(value, {
    assemblyId: value.assemblyId,
    media: [],
    checks: [
      {
        category: "accessibility",
        state: "review-required",
        code: "ADAPTER_A11Y",
        path: "body",
        message: "Review requested by upstream adapter",
      },
    ],
  });
  assert.equal(result.state, "review-required");
  assert.equal(result.diagnostics[0]?.code, "ADAPTER_A11Y");
});
test("fingerprint matches SHA-256 reference and preserves array order", async () => {
  const input = { word: "ação", a: [2, 1] };
  assert.equal(
    await contentFingerprint(input),
    createHash("sha256").update(canonicalContentJson(input)).digest("hex"),
  );
  assert.notEqual(await contentFingerprint([1, 2]), await contentFingerprint([2, 1]));
});
