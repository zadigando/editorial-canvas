import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeBody, normalizeText } from "../tools/wordpress-probe/html-analysis.ts";
import { stagePost, sourceKey, fingerprint } from "../tools/wordpress-probe/staging.ts";
import { analyzePost, collisionDiagnostics } from "../tools/wordpress-probe/analyze.ts";
import { evaluatePublication } from "../src/content/domain/evaluate-publication.ts";
import { wpPost, wpMedia, wpTerms, sampleEntry, extractionTime } from "./fixtures/wordpress.ts";
const site = "https://mmeditorial.com.br/";
function analyze(raw = wpPost(), sample = sampleEntry(raw.id), at = extractionTime) {
  const result = stagePost(raw, site, at, sample);
  assert.ok(result.stage);
  return analyzePost(result.stage, sample, [wpMedia()], wpTerms);
}
test("WordPress parsing preserves raw timestamps, rendered fields, IDs and embedded metadata separately", () => {
  const raw = wpPost();
  const result = stagePost(
    { ...raw, arbitraryExtra: "stays in response envelope" },
    site,
    extractionTime,
    sampleEntry(),
  );
  assert.ok(result.stage);
  assert.deepEqual(result.stage.raw, raw);
  assert.equal(result.stage.sourceSystem, "wordpress");
  assert.equal(result.stage.sourceType, "post");
  assert.equal(result.stage.raw.content.rendered, raw.content.rendered);
  assert.equal("arbitraryExtra" in result.stage.raw, false);
});
test("normalization strips actual markup, decodes HTML entities once and preserves case/product brackets", () => {
  assert.equal(
    normalizeText("<strong>ZF [pro]</strong>&nbsp;&amp; &#8220;MOTION&#8221;"),
    "ZF [pro] & “MOTION”",
  );
  assert.equal(normalizeText("A &lt; B &amp;lt; C"), "A < B &lt; C");
  assert.equal(normalizeText("Name [unknown]"), "Name [unknown]");
  assert.equal(normalizeText("One<strong>Two</strong>"), "OneTwo");
  assert.equal(normalizeText("<p>One</p><p>Two</p>"), "One Two");
});
test("normalization never executes scripts or handlers and does not return their script text", () => {
  assert.equal(
    normalizeText('<script>throw Error("execute")</script><b onclick="throw 1">Title</b>'),
    "Title",
  );
  assert.equal(
    normalizeText(
      '<style>body{}</style><iframe src="https://example.invalid">untrusted</iframe>Text',
    ),
    "Text",
  );
});
test("raw title/excerpt/body remain recoverable; normalized summary is plain text", () => {
  const record = analyze();
  assert.equal(record.rawTitle, wpPost().title.rendered);
  assert.equal(record.title, "Product [pro] & partners");
  assert.equal(record.summary, "A short & factual excerpt.");
  assert.ok(record.diagnostics.some((d) => d.code === "TITLE_NORMALIZATION"));
  assert.equal("body" in record.candidate!, false);
});
test("missing featured media is not filled using an inline image", () => {
  const record = analyze();
  assert.ok(
    record.diagnostics.some((d) => d.code === "MEDIA_MISSING" && d.field === "featured_media"),
  );
  assert.equal(record.candidate?.mediaIds, undefined);
});
test("empty media alt, HTTP variants and inline 1x1 sizing are diagnosed without inventing repairs", () => {
  const record = analyze();
  for (const code of [
    "MEDIA_ALT_MISSING",
    "MEDIA_HTTP",
    "MEDIA_VARIANTS",
    "MEDIA_INLINE",
    "BODY_LEGACY_SIZING",
  ])
    assert.ok(
      record.diagnostics.some((d) => d.code === code),
      code,
    );
  assert.equal(record.media[0]?.alt_text, "");
  assert.equal(record.media[0]?.media_details.file, "2016/04/image.jpg");
});
test("body analysis inventories paragraphs, headings, links/downloads, lists, emphasis and captions", () => {
  const result = analyzeBody(
    '<h2>Heading</h2><p><strong>Bold</strong> <em>Emphasis</em><a href="/doc.pdf">PDF</a></p><ul><li>Item</li></ul><figure><figcaption>Caption</figcaption></figure>',
  );
  assert.equal(result.paragraphs, 1);
  assert.equal(result.headings, 1);
  assert.equal(result.emphasis, 2);
  assert.equal(result.lists, 1);
  assert.equal(result.captions, 1);
  assert.deepEqual(result.links, [{ href: "/doc.pdf", download: true }]);
});
test("iframe and inline image detection never follows their URLs", () => {
  const result = analyzeBody(
    '<iframe src="https://www.youtube.com/embed/ShQMDTPBYtE"></iframe><img class="wp-image-11326" src="http://example.invalid/a.jpg" srcset="a.jpg 1x, b.jpg 2x">',
  );
  assert.deepEqual(result.embeds, [
    { tag: "iframe", src: "https://www.youtube.com/embed/ShQMDTPBYtE" },
  ]);
  assert.deepEqual(result.unsupportedTags, ["iframe"]);
  assert.equal(result.images[0]?.mediaId, 11326);
  assert.equal(result.images[0]?.srcset, "a.jpg 1x, b.jpg 2x");
});
test("unknown constructs, active attributes, page artifacts and shortcodes become diagnostics", () => {
  const raw = wpPost();
  raw.content.rendered =
    '<custom-widget onclick="doBad()">Page 1/2 [gallery ids="1"] [pro]</custom-widget><script>doBad()</script><table><tr><td>A</td></tr></table>';
  const record = analyze(raw);
  assert.ok(record.diagnostics.some((d) => d.code === "BODY_UNSUPPORTED"));
  assert.ok(record.diagnostics.some((d) => d.code === "BODY_ARTIFACT"));
  assert.ok(record.body.unsupportedTags.includes("table"));
  assert.ok(record.body.activeAttributes.includes("custom-widget.onclick"));
  assert.deepEqual(analyzeBody("Product [pro]").artifactPatterns, []);
});
test("duplicate title is a review candidate, not automatic deletion or merged identity", () => {
  const records = [analyze(wpPost(11323)), analyze(wpPost(11332))];
  const diagnostics = collisionDiagnostics(records);
  assert.equal(records.length, 2);
  assert.equal(diagnostics.filter((d) => d.code === "DUPLICATE_TITLE_CANDIDATE").length, 2);
  assert.notEqual(
    records[0]?.candidate?.revision.identity.contentId,
    records[1]?.candidate?.revision.identity.contentId,
  );
});
test("legacy category/tag stays staging data; proposals do not create Organizations or relationships", () => {
  const record = analyze();
  assert.deepEqual(record.legacyTerms, wpTerms);
  assert.equal(record.organizationProposals.length, 2);
  assert.ok(
    record.organizationProposals.every((p) => p.status === "proposed" && p.review === "unreviewed"),
  );
  assert.deepEqual(record.candidate?.organizationRefs, []);
  assert.deepEqual(record.candidate?.taxonomyRefs, []);
  assert.equal(record.candidate?.byline, undefined);
});
test("original canonical path is retained without a releases prefix or slug-derived identity", () => {
  const raw = wpPost(11340);
  raw.link = site + "11340-2/";
  raw.slug = "11340-2";
  assert.equal(analyze(raw).candidate?.publicUrl?.canonicalPath, "/11340-2/");
});
test("WordPress origin never supplies new-site approval or authorization", () => {
  const candidate = analyze().candidate!;
  assert.equal(candidate.revision.authorization, undefined);
  assert.equal(candidate.revision.provenance.system, "wordpress");
  assert.deepEqual(
    evaluatePublication({
      revision: candidate.revision,
      channel: "public",
      exposure: "standard",
      now: extractionTime,
    }),
    { outcome: "denied", reason: "unauthorized" },
  );
});
test("unchanged source across two extractions retains staging/content/revision identities", () => {
  const a = analyze();
  const b = analyze(wpPost(), sampleEntry(), "2026-09-04T00:00:00Z");
  assert.equal(a.sourceKey, b.sourceKey);
  assert.deepEqual(a.candidate?.revision.identity, b.candidate?.revision.identity);
  assert.equal(sourceKey(site, 1), sourceKey(site.slice(0, -1), 1));
  assert.notEqual(sourceKey(site, 1), sourceKey("https://other.example/", 1));
  assert.equal(fingerprint({ b: 1, a: 2 }), fingerprint({ a: 2, b: 1 }));
});
test("changed metadata or classification cannot silently reuse candidate revision identity", () => {
  const before = analyze().candidate!.revision.identity;
  const raw = wpPost();
  raw.title.rendered = "Changed title";
  const after = analyze(raw).candidate!.revision.identity;
  assert.equal(before.contentId, after.contentId);
  assert.notEqual(before.revisionId, after.revisionId);
  const sample = sampleEntry();
  sample.classification = {
    status: "confirmed",
    kind: "editorial",
    basis: "Reviewed test mapping",
  };
  assert.notEqual(
    analyze(wpPost(), sample).candidate!.revision.identity.revisionId,
    before.revisionId,
  );
});
test("proposed and unresolved classification do not generate fabricated Article kinds", () => {
  for (const classification of [
    { status: "unresolved", basis: "Unknown" },
    { status: "proposed", kind: "editorial", basis: "Needs review" },
  ] as const) {
    const record = analyze(wpPost(), { ...sampleEntry(), classification });
    assert.equal(record.candidate, null);
    assert.ok(record.diagnostics.some((d) => d.code === "ARTICLE_KIND_UNRESOLVED"));
  }
});
test("malformed record reports field paths rather than throwing", () => {
  for (const input of [null, { ...wpPost(), title: null }, { ...wpPost(), id: 1 }]) {
    const result = stagePost(input, site, extractionTime, sampleEntry());
    assert.equal(result.stage, null);
    assert.ok(result.diagnostics.every((d) => d.code === "SOURCE_SHAPE" && d.postId === 16905));
  }
});
test("missing GMT date is diagnosed; local time is retained, never assigned a guessed timezone", () => {
  const raw = { ...wpPost(), date_gmt: null, modified_gmt: null };
  const staged = stagePost(raw, site, extractionTime, sampleEntry()).stage!;
  const record = analyzePost(staged, sampleEntry(), [], []);
  assert.equal(staged.raw.date, raw.date);
  assert.ok(record.diagnostics.some((d) => d.code === "SOURCE_DATE"));
  assert.equal(
    record.candidate?.revision.provenance.system === "wordpress" &&
      record.candidate.revision.provenance.originalPublishedAt,
    undefined,
  );
});
test("invalid domain metadata blocks candidate and reports diagnostics", () => {
  const raw = wpPost();
  raw.title.rendered = "<p> </p>";
  const record = analyze(raw);
  assert.equal(record.candidate, null);
  assert.ok(record.diagnostics.some((d) => d.code === "INVALID_DOMAIN_CANDIDATE"));
});
test("malformed source paths are diagnosed even while Article kind remains unresolved", () => {
  for (const path of [
    "/a/../b/",
    "/%2e%2e/story/",
    "/bad%escape/",
    "/story/?q=1",
    "/story/#part",
  ]) {
    const raw = wpPost();
    raw.link = site.slice(0, -1) + path;
    const sample = {
      ...sampleEntry(),
      classification: { status: "unresolved", basis: "Review" } as const,
    };
    const record = analyze(raw, sample);
    assert.equal(record.candidate, null);
    assert.ok(
      record.diagnostics.some((d) => d.code === "URL_INVALID"),
      path,
    );
  }
});
test("source URL collision and duplicate slugs are diagnosed separately from duplicate titles", () => {
  const a = wpPost(1),
    b = wpPost(2);
  b.slug = a.slug;
  b.link = a.link;
  const diagnostics = collisionDiagnostics([analyze(a), analyze(b)]);
  assert.equal(diagnostics.filter((d) => d.code === "URL_COLLISION").length, 2);
  assert.equal(diagnostics.filter((d) => d.code === "DUPLICATE_SLUG_CANDIDATE").length, 2);
});
