import assert from "node:assert/strict";
import { test } from "node:test";
import { assessArticleProduction } from "../src/application/article-production.ts";
import { article } from "./fixtures/archive.ts";
import { reviewMedia } from "./fixtures/editorial-renderer.ts";
import { articleMetadataFingerprint, contentFingerprint } from "../src/content/fingerprint.ts";
import { assembleArticleRevision } from "../src/content/assemble-article-revision.ts";
import type {
  DocumentRevisionArtifact,
  DocumentRevisionBinding,
} from "../src/content/domain/article-revision.ts";
import {
  listArticleReviewEntries,
  loadArticleReview,
  loadReleasesReview,
} from "../src/presentation/article-review/registry.ts";
import { buildArticleMeta, articleJsonLd } from "../src/seo/article-seo.ts";
import { sitemapUrls } from "../src/seo/sitemap.ts";

const now = "2026-09-04T12:00:00Z";
async function synthetic(
  status: DocumentRevisionArtifact["normalizationStatus"] = "complete",
  image = false,
  summary = "Synthetic test-only summary.",
  kind: "release" | "editorial" = "release",
) {
  const a = article("synthetic-production-test");
  // Mirrors the real schema: an empty/absent summary is genuinely absent,
  // never an empty-string value (see articleDraftMetadataSchema's `text.optional()`).
  if (summary) a.summary = summary;
  a.kind = kind;
  a.revision.authorization = {
    ...a.revision.identity,
    approvedAt: "2026-09-01T12:00:00Z",
    publishAt: "2026-09-01T12:00:00Z",
  };
  const body: DocumentRevisionArtifact = {
    identity: { ...a.revision.identity },
    document: {
      version: 1,
      blocks: image
        ? [{ type: "image", media: reviewMedia({ alt: null }) }]
        : [{ type: "paragraph", content: [{ type: "text", text: "Synthetic body." }] }],
    },
    trace: {
      sourceKey: "synthetic",
      sourceRevision: "r1",
      normalizationVersion: "editorial-document-v1",
      inputFingerprint: "synthetic",
    },
    normalizationStatus: status,
  };
  const binding: DocumentRevisionBinding = {
    version: 1,
    identity: { ...a.revision.identity },
    metadataFingerprint: await articleMetadataFingerprint(a),
    bodyFingerprint: await contentFingerprint(body.document),
    traceFingerprint: await contentFingerprint(body.trace),
    normalizationStatus: status,
  };
  const input = {
    article: a,
    body,
    binding,
    snapshot: { articles: [a], organizations: [], cases: [], events: [], terms: [] },
  };
  const assembly = await assembleArticleRevision(input);
  assert.equal(assembly.valid, true);
  const options = {
    now,
    publicUrl: {
      state: "resolved",
      assemblyId: assembly.value.assemblyId,
      canonicalPath: "/synthetic-test/",
      disposition: "new-path",
    },
    seoEvidence: { assemblyId: assembly.value.assemblyId, datePublished: "2026-09-01T12:00:00Z" },
  };
  return { input, options };
}
type Result = Awaited<ReturnType<typeof assessArticleProduction>>;
function blocked(r: Result, code: string) {
  assert.equal(r.state, "BLOCKED");
  assert.ok(
    r.blockers.some((b) => b.code === code),
    JSON.stringify(r),
  );
  assert.equal("value" in r, false);
  assert.equal("seoInput" in r, false);
  assert.doesNotMatch(JSON.stringify(r), /canonicalPath|https:\/\/mmeditorial\.com\.br/);
}

test("complete synthetic revision produces immutable READY package through existing SEO", async () => {
  const { input, options } = await synthetic();
  const result = await assessArticleProduction(input, options);
  assert.equal(result.state, "READY");
  assert.equal(result.value.identity.revisionId, input.article.revision.identity.revisionId);
  assert.deepEqual(result.value.document, input.body.document);
  assert.equal(
    buildArticleMeta(result.value.seoInput).links[0]?.href,
    "https://mmeditorial.com.br/synthetic-test/",
  );
  assert.equal(articleJsonLd(result.value.seoInput)["@type"], "NewsArticle");
  assert.equal("author" in result.value.seoInput, false);
  assert.equal("dateModified" in result.value.seoInput, false);
  assert.equal(Object.isFrozen(result.value.document.blocks), true);
  input.body.document.blocks.length = 0;
  assert.equal(result.value.document.blocks.length, 1);
  assert.doesNotMatch(JSON.stringify(result.value), /rawHtml|wordpress|reviewFixture/);
});
test("revision A authorization cannot authorize revision B", async () => {
  const { input, options } = await synthetic();
  input.article.revision.authorization!.revisionId = "previous-revision";
  const r = await assessArticleProduction(input, options);
  blocked(r, "INVALID_ASSEMBLY");
  assert.equal(r.evidence.publication, null);
});
test("missing authorization blocks technically ready content", async () => {
  const { input, options } = await synthetic();
  delete input.article.revision.authorization;
  const r = await assessArticleProduction(input, options);
  blocked(r, "PUBLICATION_DENIED");
  assert.equal(r.evidence.readiness.state, "ready");
  assert.deepEqual(r.evidence.publication, { outcome: "denied", reason: "unauthorized" });
});
for (const status of ["review-required", "blocked"] as const)
  test(`normalization ${status} blocks authorized content`, async () => {
    const { input, options } = await synthetic(status);
    const r = await assessArticleProduction(input, options);
    blocked(r, status === "blocked" ? "CONTENT_BLOCKED" : "CONTENT_REVIEW_REQUIRED");
    assert.equal(r.evidence.publication?.outcome, "allowed");
  });
test("unresolved media blocks without inventing alt", async () => {
  const { input, options } = await synthetic("complete", true);
  const copy = structuredClone(input);
  const r = await assessArticleProduction(input, options);
  blocked(r, "CONTENT_REVIEW_REQUIRED");
  assert.ok(
    r.evidence.readiness.diagnostics.some((d) => d.code === "ACCESSIBILITY_REVIEW_REQUIRED"),
  );
  assert.deepEqual(input, copy);
});
for (const availability of ["archived", "withdrawn"] as const)
  test(`${availability} cannot enter a new production route`, async () => {
    const { input, options } = await synthetic();
    input.article.revision.availability = availability;
    blocked(
      await assessArticleProduction(input, options),
      availability === "archived" ? "CONTENT_ARCHIVED" : "PUBLICATION_DENIED",
    );
  });
test("future publication remains embargoed", async () => {
  const { input, options } = await synthetic();
  input.article.revision.authorization!.publishAt = "2026-09-10T12:00:00Z";
  const r = await assessArticleProduction(input, options);
  blocked(r, "PUBLICATION_DENIED");
  assert.deepEqual(r.evidence.publication, { outcome: "denied", reason: "scheduled" });
});
test("unresolved URL does not produce canonical or SEO identity", async () => {
  const { input, options } = await synthetic();
  blocked(
    await assessArticleProduction(input, { ...options, publicUrl: { state: "unresolved" } }),
    "PUBLIC_URL_UNRESOLVED",
  );
});
test("multiple independent blockers accumulate", async () => {
  const { input, options } = await synthetic("review-required");
  delete input.article.revision.authorization;
  const r = await assessArticleProduction(input, {
    ...options,
    publicUrl: { state: "unresolved" },
  });
  assert.equal(r.state, "BLOCKED");
  assert.deepEqual(
    r.blockers.map((b) => b.code),
    ["CONTENT_REVIEW_REQUIRED", "PUBLICATION_DENIED", "PUBLIC_URL_UNRESOLVED"],
  );
});
test("resolved URL must belong to exact assembly", async () => {
  const { input, options } = await synthetic();
  options.publicUrl.assemblyId = "old";
  blocked(await assessArticleProduction(input, options), "PUBLIC_URL_REVISION_MISMATCH");
});
test("invalid assembly leaves resolved URL association unevaluated, not mismatched", async () => {
  const { input, options } = await synthetic();
  for (const assemblyId of [options.publicUrl.assemblyId, "other-assembly"]) {
    const result = await assessArticleProduction(
      { ...input, binding: null },
      { ...options, publicUrl: { ...options.publicUrl, assemblyId } },
    );
    assert.equal(result.state, "BLOCKED");
    blocked(result, "INVALID_ASSEMBLY");
    assert.equal(result.evidence.url, "not-evaluated");
    assert.equal(result.evidence.publication, null);
    assert.deepEqual(
      result.blockers.map((b) => b.code),
      ["INVALID_ASSEMBLY"],
    );
  }
});
test("invalid assembly still reports independent unresolved or invalid URL input", async () => {
  const { input, options } = await synthetic();
  for (const [publicUrl, code, state] of [
    [{ state: "unresolved" }, "PUBLIC_URL_UNRESOLVED", "unresolved"],
    [
      { ...options.publicUrl, canonicalPath: "https://example.test/x" },
      "PUBLIC_URL_INVALID",
      "invalid",
    ],
  ] as const) {
    const result = await assessArticleProduction(
      { ...input, binding: null },
      { ...options, publicUrl },
    );
    assert.equal(result.state, "BLOCKED");
    blocked(result, "INVALID_ASSEMBLY");
    blocked(result, code);
    assert.equal(result.evidence.url, state);
    assert.ok(!result.blockers.some((b) => b.code === "PUBLIC_URL_REVISION_MISMATCH"));
  }
});
test("malformed/foreign URL decisions fail closed", async () => {
  const { input, options } = await synthetic();
  for (const canonicalPath of [
    "https://example.test/x",
    "//example.test/x",
    "/../x",
    "/%2e%2e/x",
    "/x?review=1",
  ])
    blocked(
      await assessArticleProduction(input, {
        ...options,
        publicUrl: { ...options.publicUrl, canonicalPath },
      }),
      "PUBLIC_URL_INVALID",
    );
});
test("native publication date requires verified evidence, not authorization timestamp", async () => {
  const { input, options } = await synthetic();
  blocked(
    await assessArticleProduction(input, { ...options, seoEvidence: undefined }),
    "SEO_INPUT_MISSING",
  );
});
test("empty summary no longer blocks production; SEO excerpt derives from canonical body text", async () => {
  const { input, options } = await synthetic("complete", false, "");
  const r = await assessArticleProduction(input, options);
  assert.equal(r.state, "READY");
  assert.equal(r.value.seoInput.excerpt, "Synthetic body.");
});
test("non-empty summary still drives the SEO excerpt unchanged", async () => {
  const { input, options } = await synthetic();
  const r = await assessArticleProduction(input, options);
  assert.equal(r.state, "READY");
  assert.equal(r.value.seoInput.excerpt, "Synthetic test-only summary.");
});
test("optional-summary behavior is identical for release and editorial kinds", async () => {
  const { input, options } = await synthetic("complete", false, "", "editorial");
  const r = await assessArticleProduction(input, options);
  assert.equal(r.state, "READY");
  assert.equal(r.value.seoInput.excerpt, "Synthetic body.");
  assert.equal(articleJsonLd(r.value.seoInput)["@type"], "Article");
});
test("SEO evidence belongs to assembly; invalid modified dates are not fabricated or repaired", async () => {
  const { input, options } = await synthetic();
  for (const seoEvidence of [
    { ...options.seoEvidence, assemblyId: "old" },
    { ...options.seoEvidence, dateModified: "2020-01-01T00:00:00Z" },
  ])
    blocked(await assessArticleProduction(input, { ...options, seoEvidence }), "SEO_INPUT_INVALID");
});
test("changed body and missing binding fail integrity before authorization", async () => {
  const { input, options } = await synthetic();
  blocked(await assessArticleProduction({ ...input, binding: null }, options), "INVALID_ASSEMBLY");
  input.body.document.blocks.length = 0;
  blocked(await assessArticleProduction(input, options), "INVALID_ASSEMBLY");
});
test("raw executable document fails assembly", async () => {
  const { input, options } = await synthetic();
  blocked(
    await assessArticleProduction(
      {
        ...input,
        body: {
          ...input.body,
          document: { version: 1, blocks: [{ type: "html", html: "<script>bad()</script>" }] },
        },
      },
      options,
    ),
    "INVALID_ASSEMBLY",
  );
});
for (const entry of listArticleReviewEntries())
  test(`pilot ${entry.fixture.article.revision.identity.contentId}: deterministic, unpublished, DEV unchanged`, async () => {
    const f = entry.fixture;
    const input = {
      article: f.article,
      body: f.body,
      binding: f.binding,
      snapshot: { articles: [f.article], organizations: [], cases: [], events: [], terms: [] },
    };
    const options = { now, review: f.review, publicUrl: { state: "unresolved" } };
    const original = structuredClone(f);
    const r = await assessArticleProduction(input, options);
    blocked(r, "PUBLIC_URL_UNRESOLVED");
    blocked(r, "PUBLICATION_DENIED");
    blocked(r, "CONTENT_REVIEW_REQUIRED");
    assert.deepEqual(r, await assessArticleProduction(input, options));
    assert.deepEqual(f, original);
    assert.equal(f.article.revision.authorization, undefined);
    assert.ok(!sitemapUrls().some((url) => url.includes(entry.reviewSlug)));
    assert.equal(
      (await loadArticleReview(entry.reviewSlug, { development: false, now })).ok,
      false,
    );
    assert.equal((await loadArticleReview(entry.reviewSlug, { development: true, now })).ok, true);
  });
test("DEV index remains three stories; production cannot consume review index", async () => {
  assert.equal((await loadReleasesReview({ development: true, now })).ok, true);
  assert.equal((await loadReleasesReview({ development: false, now })).ok, false);
});
