import assert from "node:assert/strict";
import { test } from "node:test";
import { wpPost, wpMedia, wpTerms, sampleEntry, extractionTime } from "./fixtures/wordpress.ts";
import { stagePost } from "../tools/wordpress-probe/staging.ts";
import { analyzePost } from "../tools/wordpress-probe/analyze.ts";
import { normalizeLegacyBody } from "../tools/wordpress-probe/normalize-body.ts";
import { assembleProbeArticle } from "../tools/wordpress-probe/assemble.ts";

function fixture() {
  const sample = sampleEntry(),
    raw = wpPost(),
    media = [wpMedia()];
  const stage = stagePost(raw, "https://mmeditorial.com.br/", extractionTime, sample).stage!;
  const candidate = analyzePost(stage, sample, media, wpTerms).candidate!;
  const body = normalizeLegacyBody({
    source: { key: stage.sourceKey, postId: raw.id, url: raw.link, revision: stage.responseHash },
    html: raw.content.rendered,
    media,
    featuredMediaId: raw.featured_media,
  });
  return { sample, stage, candidate, body, media };
}
test("probe adapter assembles exact unapproved candidate with generic trace and review requirements", async () => {
  const f = fixture(),
    before = structuredClone(f);
  const result = await assembleProbeArticle(
    f.stage,
    f.sample,
    f.candidate,
    f.body,
    f.media,
    wpTerms,
    extractionTime,
  );
  assert.equal(result.status, "assembled");
  if (result.status !== "assembled") return;
  assert.equal(result.valid, true);
  assert.equal(result.readiness.state, "review-required");
  assert.deepEqual(result.publication, { outcome: "denied", reason: "unauthorized" });
  assert.equal(result.deliverable, false);
  assert.deepEqual(result.bindingProposal.identity, f.candidate.revision.identity);
  assert.deepEqual(f, before);
});
test("unresolved Article does not get fabricated metadata merely because body exists", async () => {
  const f = fixture();
  const result = await assembleProbeArticle(
    f.stage,
    f.sample,
    null,
    f.body,
    f.media,
    wpTerms,
    extractionTime,
  );
  assert.equal(result.status, "unresolved-article");
  assert.equal("bindingProposal" in result, false);
  assert.ok(f.body.document);
});
test("adapter rejects stale source revision and different normalization input metadata", async () => {
  const f = fixture();
  f.body.trace.sourceRevision = "other";
  assert.equal(
    (
      await assembleProbeArticle(
        f.stage,
        f.sample,
        f.candidate,
        f.body,
        f.media,
        wpTerms,
        extractionTime,
      )
    ).status,
    "adapter-invalid",
  );
  const second = fixture();
  second.media[0]!.alt_text = "changed metadata";
  assert.equal(
    (
      await assembleProbeArticle(
        second.stage,
        second.sample,
        second.candidate,
        second.body,
        second.media,
        wpTerms,
        extractionTime,
      )
    ).status,
    "adapter-invalid",
  );
});
test("initial probe cannot mint binding proposals for approved or modified Article metadata", async () => {
  const f = fixture();
  f.candidate.title = "Changed metadata";
  assert.equal(
    (
      await assembleProbeArticle(
        f.stage,
        f.sample,
        f.candidate,
        f.body,
        f.media,
        wpTerms,
        extractionTime,
      )
    ).status,
    "adapter-invalid",
  );
  const second = fixture();
  second.candidate.revision.authorization = {
    ...second.candidate.revision.identity,
    approvedAt: extractionTime,
    publishAt: extractionTime,
  };
  assert.equal(
    (
      await assembleProbeArticle(
        second.stage,
        second.sample,
        second.candidate,
        second.body,
        second.media,
        wpTerms,
        extractionTime,
      )
    ).status,
    "adapter-invalid",
  );
});
