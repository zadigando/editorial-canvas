import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { presentationPosts } from "../src/cms/mock/presentation-posts.ts";
import { getFotonReviewEvidence } from "../src/presentation/article-review/foton-evidence.ts";
import { fotonReviewFixture } from "../src/presentation/article-review/foton-fixture.ts";
import { composeArticleReview } from "../src/presentation/article-review/compose.ts";
import {
  loadArticleReview,
  loadReleasesReview,
} from "../src/presentation/article-review/registry.ts";
import { assembleArticleRevision } from "../src/content/assemble-article-revision.ts";
import {
  assessArticleReadiness,
  articleMediaReviewTargets,
} from "../src/content/article-readiness.ts";
import { articleReviewSchema } from "../src/content/validation/article-revision.ts";
import { articleMetadataFingerprint, contentFingerprint } from "../src/content/fingerprint.ts";
import { assessArticleProduction } from "../src/application/article-production.ts";
import { sitemapUrls } from "../src/seo/sitemap.ts";

const now = "2026-09-04T12:00:00Z";
const fixture = () => structuredClone(fotonReviewFixture);
function input(f = fixture()) {
  return {
    article: f.article,
    body: f.body,
    binding: f.binding,
    snapshot: { articles: [f.article], organizations: [], cases: [], events: [], terms: [] },
  };
}
async function assembly() {
  const result = await assembleArticleRevision(input());
  assert.equal(result.valid, true);
  return result.value;
}
function aspect(name: string) {
  const result = getFotonReviewEvidence()
    .checks.flatMap((c) => c.aspects ?? [])
    .find((a) => a.aspect === name);
  assert.ok(result);
  return result;
}

test("Foton evidence is valid, detached and scoped to the retained assembly", async () => {
  const review = getFotonReviewEvidence();
  assert.equal(articleReviewSchema.safeParse(review).success, true);
  assert.equal(review.assemblyId, (await assembly()).assemblyId);
  review.checks.length = 0;
  assert.equal(getFotonReviewEvidence().checks.length, 2);
});
test("evidence from another assembly cannot clear Foton", async () => {
  const review = getFotonReviewEvidence();
  review.assemblyId = "another-assembly";
  const result = assessArticleReadiness(await assembly(), review);
  assert.equal(result.state, "blocked");
  assert.ok(result.diagnostics.some((d) => d.code === "REVIEW_REVISION_MISMATCH"));
});
test("mapping cannot become ready while its required decision is unsubstantiated", () => {
  const review = getFotonReviewEvidence();
  review.checks[0]!.state = "ready";
  assert.equal(articleReviewSchema.safeParse(review).success, false);
  review.checks[0]!.aspects!.find((a) => a.aspect === "mapping-decision")!.state = "ready";
  assert.equal(articleReviewSchema.safeParse(review).success, false);
  delete review.checks[0]!.aspects;
  assert.equal(articleReviewSchema.safeParse(review).success, false);
});
test("missing mapping evidence retains review-required, never invents a mapping", async () => {
  const review = getFotonReviewEvidence();
  delete review.checks[0]!.aspects;
  const result = assessArticleReadiness(await assembly(), review);
  assert.equal(result.state, "review-required");
  assert.ok(result.diagnostics.some((d) => d.code === "LEGACY_MAPPING_REVIEW_REQUIRED"));
  assert.equal(aspect("mapping-decision").state, "review-required");
  assert.deepEqual(aspect("mapping-decision").basis, []);
});
test("synthetic evidence-backed ready check requires a concrete cited fact", () => {
  // Contract example only; this does NOT add a decision to the real pilot.
  const review = {
    assemblyId: "synthetic-test-only",
    media: [],
    checks: [
      {
        category: "editorial",
        code: "SYNTHETIC_MAPPING",
        path: "synthetic.mapping",
        message: "Synthetic reviewed mapping",
        state: "ready",
        evidenceRequired: true,
        aspects: [
          {
            aspect: "mapping-decision",
            state: "ready",
            basis: [
              {
                record: "synthetic-test-only",
                fingerprint: "a".repeat(64),
                locator: "/decision",
                fact: "Synthetic explicit no-mapping decision (not real content)",
              },
            ],
          },
        ],
      },
    ],
  };
  assert.equal(articleReviewSchema.safeParse(review).success, true);
  review.checks[0]!.aspects[0]!.basis = [];
  assert.equal(articleReviewSchema.safeParse(review).success, false);
});
test("legacy association and source identity are proven separately from rights", () => {
  assert.equal(aspect("association").state, "ready");
  assert.equal(aspect("source-identity").state, "ready");
  assert.equal(aspect("rights").state, "review-required");
  for (const a of [aspect("association"), aspect("legacy-terms")])
    for (const b of a.basis) {
      assert.equal(b.record, fotonReviewFixture.body.trace.sourceKey);
      assert.equal(b.fingerprint, fotonReviewFixture.body.trace.sourceRevision);
    }
});
test("local asset identity is exact but is not rights or delivery approval", () => {
  const basis = aspect("delivery").basis[0]!;
  const bytes = readFileSync(new URL(`../${basis.record}`, import.meta.url));
  assert.equal(bytes.length, 107192);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), basis.fingerprint);
  assert.equal(aspect("rights").state, "review-required");
  assert.equal(aspect("delivery").state, "review-required");
});
test("presentation alt is retained exactly but never elevated to production accessibility", () => {
  const evidence = aspect("accessibility");
  assert.equal(evidence.state, "review-required");
  assert.equal(
    fotonReviewFixture.display.cover.alt,
    "Fila de caminhões Foton Aumark em pátio de concessionária",
  );
  assert.doesNotMatch(JSON.stringify(getFotonReviewEvidence()), /"alt"\s*:/);
});
// The basis below is retained evidence: `record` names one exact historical
// commit of presentation-posts.ts, and `fingerprint` is that commit's file
// hash — not a permanent lock on the current working-tree file. The source
// file is allowed to evolve structurally (e.g. body grammar migrations);
// only the cited historical record/fingerprint pair must never change, and
// separately, the current typed data must still carry the same alt/approval
// facts the evidence attests to.
test("accessibility evidence cites an immutable historical record, not the live file", () => {
  const basis = aspect("accessibility").basis[1]!;
  assert.equal(
    basis.record,
    "src/cms/mock/presentation-posts.ts@6902a118106fa4d0f107c4c4cf24f9526d85fb4e",
  );
  assert.equal(
    basis.fingerprint,
    "cae266ff52c637256c0dc12b978a89402d9fbbf1a0aa9ef0a2ea3bade824aeda",
  );
});
test("current presentation semantics for the Foton post still match what the evidence describes", () => {
  const post = presentationPosts.find((p) => p.id === "post-presentation-foton-rede");
  assert.ok(post);
  assert.equal(post.cover?.alt, "Fila de caminhões Foton Aumark em pátio de concessionária");
  assert.equal(post.publicationApproved, false);
  assert.equal(post.isPresentationContent, true);
  assert.equal(post.isSampleContent, false);
});
for (const name of ["accessibility", "rights", "delivery"]) {
  test(`missing ${name} evidence remains review-required; existence facts cannot clear it`, async () => {
    const review = getFotonReviewEvidence();
    const a = review.checks[1]!.aspects!.find((a) => a.aspect === name)!;
    a.basis = [];
    assert.equal(articleReviewSchema.safeParse(review).success, true);
    assert.equal(assessArticleReadiness(await assembly(), review).state, "review-required");
    a.state = "ready";
    assert.equal(articleReviewSchema.safeParse(review).success, false);
  });
}
test("aggregate media check cannot override any pending or blocked aspect", async () => {
  const review = getFotonReviewEvidence();
  review.checks[1]!.state = "ready";
  const result = assessArticleReadiness(await assembly(), review);
  assert.equal(result.state, "blocked");
  assert.ok(result.diagnostics.some((d) => d.code === "INVALID_REVIEW_EVIDENCE"));
  review.checks[1]!.state = "review-required";
  review.checks[1]!.aspects![0]!.state = "blocked";
  assert.equal(articleReviewSchema.safeParse(review).success, false);
  review.checks[1]!.state = "blocked";
  assert.equal(articleReviewSchema.safeParse(review).success, true);
  assert.equal(assessArticleReadiness(await assembly(), review).state, "blocked");
});
test("evidence schema rejects duplicate aspects, invalid digests and unknown fields", () => {
  const review = getFotonReviewEvidence();
  review.checks[0]!.aspects!.push(structuredClone(review.checks[0]!.aspects![0]!));
  assert.equal(articleReviewSchema.safeParse(review).success, false);
  const bad = getFotonReviewEvidence();
  bad.checks[0]!.aspects![0]!.basis[0]!.fingerprint = "not-a-digest";
  assert.equal(articleReviewSchema.safeParse(bad).success, false);
  assert.equal(
    articleReviewSchema.safeParse({ ...getFotonReviewEvidence(), authorization: {} }).success,
    false,
  );
});
test("Foton metadata/body/binding retain exact baseline fingerprints", async () => {
  const f = fixture();
  assert.equal(
    await articleMetadataFingerprint(f.article),
    "55f539106b0e8dc18f66ce4ed7bccf3e2440d3154e5ca156e9e660321f405b04",
  );
  assert.equal(
    await contentFingerprint(f.body.document),
    "802cdd39d834ba4e659c02ce9970f03e9aedbd085456853b757f4b743a19f507",
  );
  assert.equal(
    await contentFingerprint(f.body.trace),
    "ae49df5e4697770e8303e18594c2118c72f19c78c14dfa1b52f0573bab0fde6b",
  );
  assert.equal((await assembly()).assemblyId, getFotonReviewEvidence().assemblyId);
  assert.deepEqual(f.article.organizationRefs, []);
  assert.deepEqual(f.article.taxonomyRefs, []);
  assert.equal("mediaIds" in f.article, false);
  assert.equal("mmRelationship" in f.article, false);
  assert.deepEqual(articleMediaReviewTargets(await assembly()), []);
});
test("metadata changes fail stale binding and review composition without rebinding", async () => {
  const f = fixture();
  f.article.title += " changed";
  const result = await assembleArticleRevision(input(f));
  assert.equal(result.valid, false);
  assert.ok(result.diagnostics.some((d) => d.code === "METADATA_FINGERPRINT_MISMATCH"));
  assert.equal((await composeArticleReview(f, { development: true, now })).ok, false);
});
test("Foton readiness remains deterministic with both unresolved aggregate checks", async () => {
  const a = await assembly(),
    r = getFotonReviewEvidence();
  const result = assessArticleReadiness(a, r);
  assert.deepEqual(result, assessArticleReadiness(a, r));
  assert.equal(result.state, "review-required");
  assert.deepEqual(
    result.diagnostics.map((d) => d.code),
    ["LEGACY_MAPPING_REVIEW_REQUIRED", "FEATURED_MEDIA_REVIEW_REQUIRED"],
  );
});
test("Foton production remains blocked, unauthorized, URL unresolved and without SEO identity", async () => {
  const options = { now, review: getFotonReviewEvidence(), publicUrl: { state: "unresolved" } };
  const result = await assessArticleProduction(input(), options);
  assert.deepEqual(result, await assessArticleProduction(input(), options));
  assert.equal(result.state, "BLOCKED");
  assert.deepEqual(
    result.blockers.map((b) => b.code),
    ["CONTENT_REVIEW_REQUIRED", "PUBLICATION_DENIED", "PUBLIC_URL_UNRESOLVED"],
  );
  assert.deepEqual(result.evidence.publication, { outcome: "denied", reason: "unauthorized" });
  assert.equal(result.evidence.url, "unresolved");
  assert.equal("authorization" in fotonReviewFixture.article.revision, false);
  assert.equal("value" in result, false);
  assert.doesNotMatch(JSON.stringify(result), /canonicalPath|seoInput|"cover"/);
  assert.ok(sitemapUrls().every((url) => !url.includes("foton")));
});
test("DEV Foton/index remain available while production and presentation flag cannot unlock them", async () => {
  const slug = fotonReviewFixture.article.publicUrl.slug;
  assert.equal((await loadArticleReview(slug, { development: true, now })).ok, true);
  assert.equal((await loadReleasesReview({ development: true, now })).ok, true);
  const production = { development: false, now, VITE_PRESENTATION_MODE: true };
  assert.equal((await loadArticleReview(slug, production)).ok, false);
  assert.equal((await loadReleasesReview(production)).ok, false);
});
test("audit evidence stays out of public view model; no raw markup or probe dependency", async () => {
  const result = await composeArticleReview(fixture(), { development: true, now });
  assert.equal(result.ok, true);
  assert.equal("aspects" in result.value.review, false);
  assert.equal("basis" in result.value.cover, false);
  const code = readFileSync(
    new URL("../src/presentation/article-review/foton-evidence.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(
    code,
    /tools\/wordpress-probe|\bfetch\s*\(|dangerouslySetInnerHTML|<iframe|<p>|srcdoc/,
  );
});
