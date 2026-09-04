import assert from "node:assert/strict";
import { test } from "node:test";
import type { EditorialDocument, EditorialInline } from "../src/content/domain/document.ts";
import { editorialDocumentSchema } from "../src/content/validation/document.ts";
import { normalizeLegacyBody } from "../tools/wordpress-probe/normalize-body.ts";
import { normalizeText } from "../tools/wordpress-probe/html-analysis.ts";
import { wpMedia, wpPost, sampleEntry, extractionTime } from "./fixtures/wordpress.ts";
import { analyzePost } from "../tools/wordpress-probe/analyze.ts";
import { stagePost } from "../tools/wordpress-probe/staging.ts";
import { evaluatePublication } from "../src/content/domain/evaluate-publication.ts";

const source = {
  key: "https://mmeditorial.com.br/|post|11323",
  postId: 11323,
  url: "https://mmeditorial.com.br/story/",
  revision: "source-fingerprint",
};
const input = (html: string) => ({ source, html, media: [wpMedia()], featuredMediaId: 12345 });
const normalize = (html: string) => normalizeLegacyBody(input(html));
const inlinesText = (nodes: EditorialInline[]): string =>
  nodes
    .map((n): string =>
      n.type === "text" ? n.text : "children" in n ? inlinesText(n.children) : " ",
    )
    .join("");
function documentText(document: EditorialDocument): string {
  return document.blocks
    .map((b) =>
      "content" in b
        ? inlinesText(b.content)
        : "items" in b
          ? b.items.map(inlinesText).join(" ")
          : b.type === "blockquote"
            ? b.paragraphs.map(inlinesText).join(" ")
            : b.type === "image"
              ? inlinesText(b.media.caption)
              : "",
    )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}
const image =
  '<img class="wp-image-11326" src="http://mmeditorial.com.br/wp-content/uploads/image.jpg" alt="Source alt" width="1" height="1">';
const youtube =
  '<iframe src="https://www.youtube.com/embed/ShQMDTPBYtE" width="560" height="315"></iframe>';

test("01 paragraph wording, entity decoding, NFC and case are preserved", () => {
  const result = normalize("<p>  Cafe\u0301 &amp; Product [pro]&nbsp;REMAINS. </p>");
  assert.equal(result.status, "complete");
  assert.deepEqual(result.document, {
    version: 1,
    blocks: [
      { type: "paragraph", content: [{ type: "text", text: "Café & Product [pro] REMAINS." }] },
    ],
  });
});
test("02 strong/emphasis and spaces on either side of formatting boundaries survive", () => {
  for (const html of [
    "<p>click <strong>here</strong> <em>now</em></p>",
    "<p><strong>click </strong>here <em>now</em></p>",
    "<p>click<strong> here </strong><em>now</em></p>",
  ]) {
    const doc = normalize(html).document!;
    assert.equal(documentText(doc), "click here now");
    assert.equal(doc.blocks[0]?.type, "paragraph");
    assert.match(JSON.stringify(doc), /"strong"/);
    assert.match(JSON.stringify(doc), /"emphasis"/);
  }
});
test("03 HTTP(S), relative, fragment and plain mailto links are preserved without fetching", () => {
  const doc = normalize(
    '<p><a href="/old/?x=1#part">Internal</a> <a href="https://external.example/file.pdf">PDF</a> <a href="mailto:press@example.com">Contact</a></p>',
  ).document!;
  assert.equal(documentText(doc), "Internal PDF Contact");
  assert.match(JSON.stringify(doc), /https:\/\/mmeditorial.com.br\/old\/\?x=1#part/);
  assert.match(JSON.stringify(doc), /mailto:press@example.com/);
});
test("04 unsafe href is diagnosed but readable link text/strong emphasis survive", () => {
  for (const href of [
    "javascript:alert(1)",
    "data:text/html,evil",
    "vbscript:evil",
    "java&#x09;script:evil",
    "ftp://example.com",
    "mailto:press@example.com?body=payload",
  ]) {
    const r = normalize(`<p>Use <a href="${href}"><strong>this link</strong></a> today.</p>`);
    assert.equal(documentText(r.document!), "Use this link today.");
    assert.ok(r.diagnostics.some((d) => d.code === "UNSAFE_URL"));
    assert.doesNotMatch(JSON.stringify(r.document), /"href"/);
  }
});
test("05 source H1 becomes body H2; other levels and text stay intact", () => {
  const r = normalize("<h1>Main</h1><h3>Detail</h3>");
  assert.deepEqual(
    r.document?.blocks.map((b) => b.type === "heading" && b.level),
    [2, 3],
  );
  assert.equal(documentText(r.document!), "Main Detail");
  assert.ok(r.diagnostics.some((d) => d.code === "HEADING_LEVEL"));
});
test("06 ordered list preserves source start and inline semantics", () => {
  const r = normalize('<ol start="3"><li>First <b>point</b></li><li>Second<br>line</li></ol>');
  assert.equal(r.document?.blocks[0]?.type, "ordered-list");
  assert.equal(r.document?.blocks[0]?.type === "ordered-list" && r.document.blocks[0].start, 3);
  assert.equal(documentText(r.document!), "First point Second line");
});
test("07 unordered list is distinct; nested list is explicitly blocked, not silently flattened", () => {
  const r = normalize(
    "<ul><li>Outer<ul><li>Nested meaning</li></ul>after</li></ul><p>Following</p>",
  );
  assert.equal(r.status, "blocked");
  assert.equal(r.document?.blocks[0]?.type, "unordered-list");
  assert.ok(r.diagnostics.some((d) => d.tag === "ul" && d.decision === "withheld"));
  assert.match(documentText(r.document!), /Following/);
});
test("08 inline image becomes body media between surrounding paragraphs in source order", () => {
  const r = normalize(`<p>Before ${image} After</p>`);
  assert.deepEqual(
    r.document?.blocks.map((b) => b.type),
    ["paragraph", "image", "paragraph"],
  );
  const media = r.document!.blocks[1]!;
  assert.equal(media.type, "image");
  assert.equal(media.type === "image" && media.media.role, "body");
});
test("09 featured selection never inserts an image or changes inline media into a cover", () => {
  const plain = input("<p>Only prose.</p>");
  assert.deepEqual(
    normalizeLegacyBody(plain).document,
    normalizeLegacyBody({ ...plain, featuredMediaId: 11326 }).document,
  );
  assert.equal(
    normalizeLegacyBody({ ...input(image), featuredMediaId: 0 }).document?.blocks.length,
    1,
  );
  assert.equal(
    normalizeLegacyBody(plain).document?.blocks.some((b) => b.type === "image"),
    false,
  );
});
test("10 captions preserve inline semantics separately from alt and attachment caption", () => {
  const r = normalize(
    `<figure>${image}<figcaption>A <strong>caption</strong></figcaption></figure>`,
  );
  assert.equal(r.document?.blocks.length, 1);
  const block = r.document!.blocks[0]!;
  assert.equal(block.type, "image");
  if (block.type !== "image") return;
  assert.equal(block.media.alt, "Source alt");
  assert.equal(inlinesText(block.media.caption), "A caption");
  assert.match(JSON.stringify(block.media.caption), /strong/);
  const noCaption = normalize(image).document!.blocks[0]!;
  assert.equal(noCaption.type === "image" && noCaption.media.caption.length, 0);
});
test("11 legacy 1x1 dimensions remain audit evidence, not layout fields", () => {
  const r = normalize(image);
  const b = r.document!.blocks[0]!;
  assert.equal(b.type, "image");
  if (b.type !== "image") return;
  assert.deepEqual(b.media.legacy.htmlDimensions, { width: 1, height: 1 });
  assert.deepEqual(b.media.sourceDimensions, { width: 1200, height: 900 });
  assert.equal("width" in b, false);
  assert.equal("width" in b.media, false);
  assert.ok(r.diagnostics.some((d) => d.code === "LEGACY_DIMENSIONS"));
});
test("12 size variants and repeated source images share logical identity without collapsing occurrences", () => {
  const resized = image.replace("uploads/image.jpg", "uploads/image-300x225.jpg");
  const r = normalize(image + resized + image);
  assert.equal(r.document?.blocks.length, 3);
  const refs = r.document!.blocks.flatMap((b) => (b.type === "image" ? [b.media] : []));
  assert.equal(new Set(refs.map((m) => m.logicalId)).size, 1);
  assert.ok(refs.every((m) => m.logicalId && m.legacy.variants.length === 2));
  assert.notEqual(r.trace.blockPaths[0], r.trace.blockPaths[1]);
});
test("13 known YouTube iframe becomes only a provider/resource reference", () => {
  const r = normalize(youtube);
  assert.equal(r.status, "complete");
  assert.deepEqual(r.document?.blocks, [
    {
      type: "embed",
      provider: "youtube",
      resourceId: "ShQMDTPBYtE",
      originalUrl: "https://www.youtube.com/embed/ShQMDTPBYtE",
    },
  ]);
});
test("14 unknown iframe, host spoofing, srcdoc and object/embed are withheld; other prose remains", () => {
  for (const html of [
    '<iframe src="https://unknown.example/video"></iframe>',
    '<iframe src="https://www.youtube.com.evil.example/embed/ShQMDTPBYtE"></iframe>',
    youtube.replace('width="560"', 'srcdoc="&lt;script&gt;evil&lt;/script&gt;"'),
    '<object data="https://example.com/thing"></object>',
    '<embed src="data:text/html,payload">',
  ]) {
    const r = normalize(`<p>Before</p>${html}<p>After</p>`);
    assert.equal(r.status, "blocked");
    assert.equal(documentText(r.document!), "Before After");
    assert.equal(
      r.document?.blocks.some((b) => b.type === "embed"),
      false,
    );
    assert.ok(r.diagnostics.some((d) => d.code === "EMBED_WITHHELD"));
  }
});
test("15 scripts/event handlers cannot survive as executable nodes or attributes", () => {
  const r = normalize(
    `<script>ATTACK_PAYLOAD()</script><p onclick="ATTACK_PAYLOAD()">Safe</p>${image.replace('alt="Source alt"', 'onerror="ATTACK_PAYLOAD()" alt="Source alt"')}`,
  );
  assert.doesNotMatch(JSON.stringify(r.document), /ATTACK_PAYLOAD|onclick|onerror|"html"|"script"/);
  assert.ok(r.diagnostics.some((d) => d.code === "ACTIVE_ATTRIBUTE"));
  assert.equal(editorialDocumentSchema.safeParse(r.document).success, true);
});
test("16 Page 1/2 is retained with a diagnostic, including adjacent source date", () => {
  const r = normalize("<p>Page 1/2, 2015-05-13</p><p>Story</p>");
  assert.equal(documentText(r.document!), "Page 1/2, 2015-05-13 Story");
  assert.equal(r.status, "review-required");
  assert.ok(r.diagnostics.some((d) => d.code === "PAGE_ARTIFACT"));
});
test("17 ordinary bracketed text remains untouched; known shortcodes are retained for review", () => {
  assert.equal(
    documentText(normalize("<p>Product [pro] [not a shortcode]</p>").document!),
    "Product [pro] [not a shortcode]",
  );
  assert.equal(normalize("<p>[pro]</p>").status, "complete");
  const r = normalize('<p>[gallery ids="12"]</p>');
  assert.ok(r.diagnostics.some((d) => d.code === "SHORTCODE_REVIEW"));
  assert.match(documentText(r.document!), /gallery/);
});
test("18 unsupported table is blocked locally, while unknown wrappers retain safe children", () => {
  const r = normalize(
    "<p>Before</p><table><tr><td>Tabular meaning</td></tr></table><custom-block><p>After <strong>safe</strong></p></custom-block>",
  );
  assert.equal(r.status, "blocked");
  assert.equal(documentText(r.document!), "Before After safe");
  assert.ok(r.diagnostics.some((d) => d.tag === "table" && d.decision === "withheld"));
  assert.ok(r.diagnostics.some((d) => d.tag === "custom-block" && d.decision === "unwrapped"));
});
test("19 malformed HTML repair produces deterministic diagnostic and readable prose", () => {
  const html = '<p class="one" class="two">Malformed <strong>but readable';
  const a = normalize(html),
    b = normalize(html);
  assert.deepEqual(a, b);
  assert.equal(documentText(a.document!), "Malformed but readable");
  assert.ok(a.diagnostics.some((d) => d.code === "PARSE_REPAIR"));
});
test("20 same inputs produce byte-equivalent document/diagnostics and do not mutate staging", () => {
  const raw = input(`<h1>Title</h1><p>Some <em>text</em></p>${image}${youtube}`),
    before = structuredClone(raw);
  assert.equal(JSON.stringify(normalizeLegacyBody(raw)), JSON.stringify(normalizeLegacyBody(raw)));
  assert.deepEqual(raw, before);
  assert.equal(normalizeLegacyBody(raw).trace.sourceRevision, source.revision);
});
test("21 unresolved Article kind does not block independently normalized body", () => {
  const raw = wpPost(11340),
    sample = {
      ...sampleEntry(11340),
      classification: { status: "unresolved", basis: "Review" } as const,
    };
  const stage = stagePost(raw, "https://mmeditorial.com.br/", extractionTime, sample).stage!;
  assert.equal(analyzePost(stage, sample, [], []).candidate, null);
  const r = normalizeLegacyBody({
    source: { key: stage.sourceKey, postId: raw.id, url: raw.link, revision: stage.responseHash },
    html: raw.content.rendered,
    media: [],
  });
  assert.ok(r.document);
  assert.ok(r.document.blocks.some((b) => b.type === "paragraph"));
});
test("22 body completeness never supplies Article publication authorization", () => {
  const raw = wpPost(),
    sample = sampleEntry(),
    stage = stagePost(raw, "https://mmeditorial.com.br/", extractionTime, sample).stage!;
  const article = analyzePost(stage, sample, [], []).candidate!;
  const r = normalize("<p>Complete prose.</p>");
  assert.equal(r.status, "complete");
  assert.equal("authorization" in r, false);
  assert.equal(article.revision.authorization, undefined);
  assert.deepEqual(
    evaluatePublication({
      revision: article.revision,
      exposure: "standard",
      channel: "public",
      now: extractionTime,
    }),
    { outcome: "denied", reason: "unauthorized" },
  );
});
test("image javascript/data URLs cannot enter any media node", () => {
  for (const src of ["javascript:ATTACK()", "data:image/svg+xml,ATTACK", "vbscript:ATTACK()"]) {
    const r = normalize(`<p>Before<img src="${src}">After</p>`);
    assert.equal(r.status, "blocked");
    assert.equal(documentText(r.document!), "Before After");
    assert.equal(
      r.document?.blocks.some((b) => b.type === "image"),
      false,
    );
    assert.doesNotMatch(JSON.stringify(r.document), /ATTACK/);
  }
});
test("missing alt stays null/empty, unknown media identity stays unresolved", () => {
  const r = normalize('<img src="https://images.example/unknown.jpg">');
  const b = r.document!.blocks[0]!;
  assert.equal(b.type, "image");
  if (b.type !== "image") return;
  assert.equal(b.media.alt, null);
  assert.equal(b.media.logicalId, null);
  assert.equal(b.media.legacy.stagedMediaKey, null);
  assert.ok(r.diagnostics.some((d) => d.code === "MEDIA_UNRESOLVED"));
});
test("blockquote paragraphs and horizontal rule are explicit semantic blocks", () => {
  const r = normalize("<blockquote><p>One <em>quote</em></p><p>Second</p></blockquote><hr>");
  assert.deepEqual(
    r.document?.blocks.map((b) => b.type),
    ["blockquote", "horizontal-rule"],
  );
  assert.equal(documentText(r.document!), "One quote Second");
});
test("image click-through reference preserves safe wrapping link without raw attributes", () => {
  const r = normalize(`<a href="https://example.com/large">${image}</a>`);
  const b = r.document!.blocks[0]!;
  assert.equal(b.type === "image" && b.media.link, "https://example.com/large");
});
test("schema rejects arbitrary HTML blocks, extra executable properties and invalid structures", () => {
  for (const block of [
    { type: "html", html: "<iframe>" },
    { type: "paragraph", content: [{ type: "html", html: "<b>" }] },
    { type: "heading", level: 1, content: [{ type: "text", text: "X" }] },
    { type: "paragraph", content: [{ type: "text", text: "X", onclick: "bad" }] },
    { type: "unordered-list", items: [{ html: "bad" }] },
    {
      type: "embed",
      provider: "other",
      resourceId: "ShQMDTPBYtE",
      originalUrl: "https://example.com/",
    },
  ])
    assert.equal(editorialDocumentSchema.safeParse({ version: 1, blocks: [block] }).success, false);
});
test("schema validates embed URL/provider/resource agreement and safe link schemes", () => {
  for (const block of [
    {
      type: "embed",
      provider: "youtube",
      resourceId: "ShQMDTPBYtE",
      originalUrl: "https://evil.example/embed/ShQMDTPBYtE",
    },
    {
      type: "paragraph",
      content: [{ type: "link", href: "javascript:bad", children: [{ type: "text", text: "X" }] }],
    },
  ])
    assert.equal(editorialDocumentSchema.safeParse({ version: 1, blocks: [block] }).success, false);
});
test("structural budgets reject excessive/cyclic document inputs without recursive overflow", () => {
  const value: { self?: unknown } = {};
  value.self = value;
  assert.equal(editorialDocumentSchema.safeParse(value).success, false);
  const r = normalize("<div>".repeat(30) + "Text" + "</div>".repeat(30));
  assert.equal(r.status, "blocked");
  assert.ok(r.diagnostics.some((d) => d.code === "RESOURCE_LIMIT"));
});
test("malformed metadata does not discard a safe body; invalid input is explicit", () => {
  const r = normalizeLegacyBody({ ...input("<p>Prose</p>"), media: [{ id: 1 }] });
  assert.equal(documentText(r.document!), "Prose");
  assert.equal(r.status, "review-required");
  assert.equal(normalizeLegacyBody(null).status, "blocked");
});
test("paragraph boundaries and inline whitespace preserve normalized source prose", () => {
  for (const html of [
    "<p>one <strong>two </strong>three</p>",
    "<p><em> one </em> <strong>two</strong></p>",
    "<p><span>A&nbsp;</span>B &lt; C</p>",
    "<p>Repeat.</p><p>Repeat.</p>",
  ])
    assert.equal(documentText(normalize(html).document!), normalizeText(html));
});
test("caption before or after image is associated once, never duplicated", () => {
  for (const html of [
    `<figure><figcaption>Caption <em>one</em></figcaption>${image}</figure>`,
    `<figure>${image}<figcaption>Caption <em>one</em></figcaption></figure>`,
  ]) {
    const r = normalize(html);
    assert.equal(r.document?.blocks.length, 1);
    assert.equal(documentText(r.document!), "Caption one");
  }
  const r = normalize(
    '<figure><figcaption>Keep caption</figcaption><img src="javascript:bad"></figure>',
  );
  assert.equal(documentText(r.document!), "Keep caption");
  assert.equal(r.status, "blocked");
});
test("unsupported numbering is withheld explicitly, not silently renumbered", () => {
  for (const html of [
    "<ol reversed><li>First</li></ol>",
    '<ol start="bad"><li>First</li></ol>',
    '<ol><li value="8">First</li></ol>',
  ]) {
    const r = normalize(`${html}<p>Following prose</p>`);
    assert.equal(r.status, "blocked");
    assert.equal(documentText(r.document!), "Following prose");
    assert.ok(r.diagnostics.some((d) => d.code === "LIST_STRUCTURE" && d.decision === "withheld"));
  }
});
test("unexpected malformed metadata blocks only its body normalization", () => {
  const cyclic: { self?: unknown } = {};
  cyclic.self = cyclic;
  const results = [
    normalizeLegacyBody({ ...input("<p>A</p>"), media: [cyclic] }),
    normalize("<p>B</p>"),
  ];
  assert.equal(results[0]?.status, "blocked");
  assert.equal(results[1]?.status, "complete");
});
