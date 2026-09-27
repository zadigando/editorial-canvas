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
        : b.type === "nested-unordered-list"
          ? b.items
              .map((item) =>
                [inlinesText(item.content), ...item.children.map(inlinesText)].join(" "),
              )
              .join(" ")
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
test("07 unordered list is distinct; a nested list shape this slice cannot represent (meaningful prose AFTER the nested <ul>) is explicitly blocked, not silently flattened or guessed at", () => {
  const r = normalize(
    "<ul><li>Outer<ul><li>Nested meaning</li></ul>after</li></ul><p>Following</p>",
  );
  assert.equal(r.status, "blocked");
  assert.equal(
    r.document?.blocks.some(
      (b) => b.type === "unordered-list" || b.type === "nested-unordered-list",
    ),
    false,
  );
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
test('an exact empty legacy image placeholder (<img alt="">) produces no image block and no UNSAFE_URL, document remains complete', () => {
  const r = normalize('<p>Before</p><img alt="">');
  assert.equal(r.status, "complete");
  assert.deepEqual(
    r.document?.blocks.map((b) => b.type),
    ["paragraph"],
  );
  assert.equal(
    r.document?.blocks.some((b) => b.type === "image"),
    false,
  );
  assert.ok(!r.diagnostics.some((d) => d.code === "UNSAFE_URL"));
  assert.ok(
    r.diagnostics.some(
      (d) =>
        d.code === "EMPTY_IMAGE_PLACEHOLDER_IGNORED" &&
        d.severity === "info" &&
        d.decision === "normalized",
    ),
  );
});
test("multiple empty legacy image placeholders are all ignored deterministically, surrounding paragraph order is preserved", () => {
  const r = normalize('<p>Before</p><img alt=""><p>Middle</p><img alt=""><p>After</p>');
  assert.equal(r.status, "complete");
  assert.deepEqual(
    r.document?.blocks.map((b) => b.type),
    ["paragraph", "paragraph", "paragraph"],
  );
  assert.equal(documentText(r.document!), "Before Middle After");
  assert.equal(r.diagnostics.filter((d) => d.code === "EMPTY_IMAGE_PLACEHOLDER_IGNORED").length, 2);
});
test("an empty legacy image placeholder inside an otherwise-empty <figure> emits no fake block", () => {
  const r = normalize('<p>Before</p><figure><img alt=""></figure><p>After</p>');
  assert.equal(r.status, "complete");
  assert.deepEqual(
    r.document?.blocks.map((b) => b.type),
    ["paragraph", "paragraph"],
  );
  assert.equal(documentText(r.document!), "Before After");
});
test("a <figure> with an empty (no-src) image but a real caption is NOT treated as an empty placeholder — it has caption evidence, so it fails closed like any other missing-src image", () => {
  const r = normalize('<figure><img alt=""><figcaption>Real caption text</figcaption></figure>');
  assert.equal(r.status, "blocked");
  assert.ok(r.diagnostics.some((d) => d.code === "UNSAFE_URL" && d.severity === "error"));
  assert.ok(!r.diagnostics.some((d) => d.code === "EMPTY_IMAGE_PLACEHOLDER_IGNORED"));
});
test("a missing-src <img> with NON-EMPTY alt does not silently disappear and remains fail-closed", () => {
  const r = normalize('<p>Before</p><img alt="A meaningful description"><p>After</p>');
  assert.equal(r.status, "blocked");
  assert.ok(r.diagnostics.some((d) => d.code === "UNSAFE_URL" && d.severity === "error"));
  assert.ok(!r.diagnostics.some((d) => d.code === "EMPTY_IMAGE_PLACEHOLDER_IGNORED"));
});
test("a missing-src <img> with a srcset remains fail-closed/review-visible under existing behavior", () => {
  const r = normalize(
    '<img alt="" srcset="https://mmeditorial.com.br/wp-content/uploads/image-300x225.jpg 300w">',
  );
  assert.equal(r.status, "blocked");
  assert.ok(r.diagnostics.some((d) => d.code === "UNSAFE_URL" && d.severity === "error"));
  assert.ok(!r.diagnostics.some((d) => d.code === "EMPTY_IMAGE_PLACEHOLDER_IGNORED"));
});
test("a missing-src <img> with data-src/data-lazy-src/data-original resource evidence does not qualify as an empty placeholder", () => {
  for (const attr of ["data-src", "data-lazy-src", "data-original"]) {
    const r = normalize(
      `<img alt="" ${attr}="https://mmeditorial.com.br/wp-content/uploads/lazy.jpg">`,
    );
    assert.equal(r.status, "blocked");
    assert.ok(r.diagnostics.some((d) => d.code === "UNSAFE_URL" && d.severity === "error"));
    assert.ok(!r.diagnostics.some((d) => d.code === "EMPTY_IMAGE_PLACEHOLDER_IGNORED"));
  }
});
test("a legitimate image with src is completely unchanged by the empty-placeholder rule", () => {
  const r = normalize(image);
  assert.notEqual(r.status, "blocked");
  const b = r.document!.blocks[0]!;
  assert.equal(b.type, "image");
  if (b.type !== "image") return;
  assert.equal(b.media.originalUrl, "http://mmeditorial.com.br/wp-content/uploads/image.jpg");
  assert.equal(b.media.alt, "Source alt");
  assert.ok(!r.diagnostics.some((d) => d.code === "EMPTY_IMAGE_PLACEHOLDER_IGNORED"));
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
test("protocol-relative //www.youtube.com/embed/<id> iframe normalizes into a canonical https embed", () => {
  const r = normalize('<iframe src="//www.youtube.com/embed/4on2aryxvSw"></iframe>');
  assert.equal(r.status, "complete");
  assert.deepEqual(r.document?.blocks, [
    {
      type: "embed",
      provider: "youtube",
      resourceId: "4on2aryxvSw",
      originalUrl: "https://www.youtube.com/embed/4on2aryxvSw",
    },
  ]);
});
test("protocol-relative YouTube embed with a trailing query string preserves it in originalUrl and still resolves the same resourceId", () => {
  const r = normalize(
    '<iframe src="//www.youtube.com/embed/krOUrqiinrk?ab_channel=LibrelatoImplementosRodovi"></iframe>',
  );
  assert.equal(r.status, "complete");
  assert.deepEqual(r.document?.blocks, [
    {
      type: "embed",
      provider: "youtube",
      resourceId: "krOUrqiinrk",
      originalUrl:
        "https://www.youtube.com/embed/krOUrqiinrk?ab_channel=LibrelatoImplementosRodovi",
    },
  ]);
});
test("protocol-relative youtube-nocookie.com embed also normalizes, matching youtubeResource()'s own allowlist", () => {
  const r = normalize('<iframe src="//www.youtube-nocookie.com/embed/4on2aryxvSw"></iframe>');
  assert.equal(r.status, "complete");
  assert.deepEqual(r.document?.blocks, [
    {
      type: "embed",
      provider: "youtube",
      resourceId: "4on2aryxvSw",
      originalUrl: "https://www.youtube-nocookie.com/embed/4on2aryxvSw",
    },
  ]);
});
test("existing absolute https YouTube embed behavior is unchanged by protocol-relative canonicalization", () => {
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
test("protocol-relative non-YouTube, spoofed, credentialed, ported, malformed or srcdoc iframes remain withheld — canonicalization is narrow, not general protocol-relative support", () => {
  for (const html of [
    '<iframe src="//unknown.example/video"></iframe>',
    '<iframe src="//www.youtube.com.evil.example/embed/4on2aryxvSw"></iframe>',
    '<iframe src="//user:pass@www.youtube.com/embed/4on2aryxvSw"></iframe>',
    '<iframe src="//www.youtube.com:8443/embed/4on2aryxvSw"></iframe>',
    '<iframe src="//www.youtube.com/embed/short"></iframe>',
    '<iframe src="//www.youtube.com/embed/4on2ary\\xvSw"></iframe>',
    '<iframe src="/embed/4on2aryxvSw"></iframe>',
    '<iframe src="//www.youtube.com/embed/4on2aryxvSw" srcdoc="&lt;script&gt;evil&lt;/script&gt;"></iframe>',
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
test("production-shaped SoundCloud iframe (wp-post:12656) now normalizes into a soundcloud embed (see tests/editorial-soundcloud.test.ts for the full slice)", () => {
  const r = normalize(
    '<iframe src="https://w.soundcloud.com/player/?url=https%3A//api.soundcloud.com/tracks/433971804"></iframe>',
  );
  assert.equal(r.status, "complete");
  assert.deepEqual(r.document?.blocks, [
    {
      type: "embed",
      provider: "soundcloud",
      resourceId: "433971804",
      originalUrl:
        "https://w.soundcloud.com/player/?url=https%3A//api.soundcloud.com/tracks/433971804",
    },
  ]);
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
test("18 a simple safe table is preserved as a structured block, while unknown wrappers retain safe children", () => {
  const r = normalize(
    "<p>Before</p><table><tr><td>Tabular meaning</td></tr></table><custom-block><p>After <strong>safe</strong></p></custom-block>",
  );
  assert.notEqual(r.status, "blocked");
  const table = r.document?.blocks.find((b) => b.type === "table");
  assert.ok(table && table.type === "table");
  assert.deepEqual(table.rows, [
    {
      cells: [
        {
          kind: "data",
          rowSpan: 1,
          colSpan: 1,
          paragraphs: [[{ type: "text", text: "Tabular meaning" }]],
        },
      ],
    },
  ]);
  assert.equal(editorialDocumentSchema.safeParse(r.document).success, true);
  assert.ok(r.diagnostics.some((d) => d.tag === "custom-block" && d.decision === "unwrapped"));
});
test("18b a genuinely unsupported table (malformed rowspan) still blocks the whole table, not silently dropped", () => {
  const r = normalize('<table><tr><td rowspan="0">X</td></tr></table>');
  assert.equal(r.status, "blocked");
  assert.equal(
    r.document?.blocks.some((b) => b.type === "table"),
    false,
  );
  assert.ok(
    r.diagnostics.some((d) => d.code === "UNSUPPORTED_STRUCTURE" && d.decision === "withheld"),
  );
});
test("18c real <th> vs <td> is preserved exactly; bold text in a <td> stays a data cell", () => {
  const r = normalize(
    "<table><tr><th>Motor</th><th>Especificação</th></tr><tr><td><strong>CURSOR 9 GNV</strong></td><td>Multi Ponto</td></tr></table>",
  );
  assert.notEqual(r.status, "blocked");
  const table = r.document!.blocks.find((b) => b.type === "table")!;
  assert.ok(table.type === "table");
  assert.equal(table.rows[0]!.cells[0]!.kind, "header");
  assert.equal(table.rows[0]!.cells[1]!.kind, "header");
  assert.equal(table.rows[1]!.cells[0]!.kind, "data");
  assert.deepEqual(table.rows[1]!.cells[0]!.paragraphs, [
    [{ type: "strong", children: [{ type: "text", text: "CURSOR 9 GNV" }] }],
  ]);
});
test("18d rowspan/colspan are preserved exactly (real wp-post:13774-style shape)", () => {
  const r = normalize(
    '<table><tr><th colspan="2">Recomendações</th></tr><tr><td rowspan="2">Item 1</td><td>Risco A</td></tr><tr><td>Risco B</td></tr></table>',
  );
  assert.notEqual(r.status, "blocked");
  const table = r.document!.blocks.find((b) => b.type === "table")!;
  assert.ok(table.type === "table");
  assert.equal(table.rows[0]!.cells[0]!.colSpan, 2);
  assert.equal(table.rows[0]!.cells[0]!.rowSpan, 1);
  assert.equal(table.rows[1]!.cells[0]!.rowSpan, 2);
  assert.equal(table.rows[1]!.cells[0]!.colSpan, 1);
  assert.equal(table.rows.length, 3);
  assert.equal(table.rows[2]!.cells.length, 1);
});
test("18e multiple <p> in one cell stay separate paragraphs; <br>/emphasis/safe link are preserved", () => {
  const r = normalize(
    '<table><tr><td><p>Primeiro parágrafo</p><p>Segundo <em>com ênfase</em><br>e quebra</p><p>Ver <a href="https://mmeditorial.com.br/fonte">fonte</a></p></td></tr></table>',
  );
  assert.notEqual(r.status, "blocked");
  const table = r.document!.blocks.find((b) => b.type === "table")!;
  assert.ok(table.type === "table");
  const cell = table.rows[0]!.cells[0]!;
  assert.equal(cell.paragraphs.length, 3);
  assert.deepEqual(cell.paragraphs[0], [{ type: "text", text: "Primeiro parágrafo" }]);
  assert.deepEqual(cell.paragraphs[1], [
    { type: "text", text: "Segundo " },
    { type: "emphasis", children: [{ type: "text", text: "com ênfase" }] },
    { type: "line-break" },
    { type: "text", text: "e quebra" },
  ]);
  assert.deepEqual(cell.paragraphs[2], [
    { type: "text", text: "Ver " },
    {
      type: "link",
      href: "https://mmeditorial.com.br/fonte",
      children: [{ type: "text", text: "fonte" }],
    },
  ]);
});
test("18f source layout/style attributes on table/row/cell never enter document data", () => {
  const r = normalize(
    '<table border="1" cellpadding="4" cellspacing="0" class="fancy" style="width:100%"><tr><td width="200" valign="top" style="color:red" class="cell">Conteúdo</td></tr></table>',
  );
  assert.notEqual(r.status, "blocked");
  const table = r.document!.blocks.find((b) => b.type === "table")!;
  assert.doesNotMatch(
    JSON.stringify(table),
    /border|cellpadding|cellspacing|valign|color:red|"fancy"|"cell"|width/,
  );
});
test("18g nested table remains blocked", () => {
  const r = normalize("<table><tr><td><table><tr><td>Inner</td></tr></table></td></tr></table>");
  assert.equal(r.status, "blocked");
  assert.equal(
    r.document?.blocks.some((b) => b.type === "table"),
    false,
  );
  assert.ok(r.diagnostics.some((d) => /[Nn]ested table/.test(d.message)));
});
test("18h an unsupported meaningful block inside a cell (nested list) blocks the whole table, not just that cell", () => {
  const r = normalize(
    "<table><tr><td>Text</td><td><ul><li>One</li><li>Two</li></ul></td></tr></table>",
  );
  assert.equal(r.status, "blocked");
  assert.equal(
    r.document?.blocks.some((b) => b.type === "table"),
    false,
  );
});
test("18j <caption> inside <table> blocks the whole table rather than silently disappearing", () => {
  const r = normalize("<table><caption>Resumo</caption><tr><td>Valor</td></tr></table>");
  assert.equal(r.status, "blocked");
  assert.equal(
    r.document?.blocks.some((b) => b.type === "table"),
    false,
  );
  assert.ok(
    r.diagnostics.some(
      (d) => d.code === "UNSUPPORTED_STRUCTURE" && /Unexpected content/.test(d.message),
    ),
  );
});
test("18k <colgroup> inside <table> blocks the whole table rather than silently disappearing", () => {
  const r = normalize(
    "<table><colgroup><col><col></colgroup><tr><td>A</td><td>B</td></tr></table>",
  );
  assert.equal(r.status, "blocked");
  assert.equal(
    r.document?.blocks.some((b) => b.type === "table"),
    false,
  );
});
test("18l an unexpected element directly inside a table section (<tbody>) blocks the whole table (note: most stray elements are relocated OUT of the table by the HTML5 parser's own foster-parenting rules before this code ever sees them — <script> is one of the few tags the parser leaves genuinely nested in place, which is exactly why it is used here to exercise this path)", () => {
  const r = normalize("<table><tbody><script>x()</script><tr><td>A</td></tr></tbody></table>");
  assert.equal(r.status, "blocked");
  assert.equal(
    r.document?.blocks.some((b) => b.type === "table"),
    false,
  );
});
test("18m an unexpected element directly inside a <tr> blocks the whole table (same <script> rationale as the previous test)", () => {
  const r = normalize("<table><tr><script>x()</script><td>A</td></tr></table>");
  assert.equal(r.status, "blocked");
  assert.equal(
    r.document?.blocks.some((b) => b.type === "table"),
    false,
  );
});
test("18n whitespace-only text and HTML comments between table structural elements are ignored, not treated as unexpected content", () => {
  const r = normalize("<table>\n  <!-- header row -->\n  <tr>\n    <td>A</td>\n  </tr>\n</table>");
  assert.notEqual(r.status, "blocked");
  const table = r.document!.blocks.find((b) => b.type === "table")!;
  assert.ok(table.type === "table");
  assert.equal(table.rows.length, 1);
});
test("18i a one-cell press-contact-style table (real wp-post:11388/13122 shape) is preserved faithfully, not deleted by a content-specific heuristic", () => {
  const r = normalize(
    "<table><tr><td>Assessoria de Imprensa<br>contato@mmeditorial.com.br</td></tr></table>",
  );
  assert.notEqual(r.status, "blocked");
  const table = r.document!.blocks.find((b) => b.type === "table")!;
  assert.ok(table.type === "table");
  assert.equal(table.rows.length, 1);
  assert.equal(table.rows[0]!.cells.length, 1);
});
const REAL_14432_HTML = `<ul>
<li>Evento global e virtual, direto de sua própria mesa</li>
<li>Para participação individual, equipes e startups
<ul>
<li>O tamanho da equipe não deve ser maior do que sete pessoas</li>
<li>Estudantes e profissionais</li>
</ul>
</li>
<li>5 a 7 de janeiro de 2022</li>
<li>Abertura durante a CES transmitido do estande da ZF</li>
<li>Cerimônia de encerramento e premiação durante o CES no estande da ZF</li>
<li>Prêmio: dez mil dólares para a ideia mais promissora em caso de implantação e modelo de negócio, com suporte para venda do produto ao mercado.</li>
</ul>`;

test("18y an ordinary flat <ul> with no nested list anywhere still produces the existing unordered-list block, unchanged", () => {
  const r = normalize("<ul><li>Um</li><li>Dois</li><li>Três</li></ul>");
  assert.notEqual(r.status, "blocked");
  assert.equal(r.document?.blocks[0]?.type, "unordered-list");
  assert.deepEqual(
    r.document?.blocks[0]?.type === "unordered-list"
      ? r.document.blocks[0].items.map((i) => (i[0] as { text: string }).text)
      : null,
    ["Um", "Dois", "Três"],
  );
});
test("18z the exact real wp-post:14432 structure produces the new nested-unordered-list block with all six outer items in order and item 2's exact two children in order", () => {
  const r = normalize(REAL_14432_HTML);
  assert.notEqual(r.status, "blocked");
  const list = r.document?.blocks.find((b) => b.type === "nested-unordered-list");
  assert.ok(list && list.type === "nested-unordered-list");
  assert.equal(list.items.length, 6);
  const outerText = (i: number) => (list.items[i]!.content[0] as { text: string }).text;
  assert.equal(outerText(0), "Evento global e virtual, direto de sua própria mesa");
  assert.equal(outerText(1), "Para participação individual, equipes e startups");
  assert.equal(outerText(2), "5 a 7 de janeiro de 2022");
  assert.equal(outerText(3), "Abertura durante a CES transmitido do estande da ZF");
  assert.equal(
    outerText(4),
    "Cerimônia de encerramento e premiação durante o CES no estande da ZF",
  );
  assert.match(outerText(5), /Prêmio: dez mil dólares/);
  assert.equal(list.items[1]!.children.length, 2);
  assert.equal(
    (list.items[1]!.children[0]![0] as { text: string }).text,
    "O tamanho da equipe não deve ser maior do que sete pessoas",
  );
  assert.equal(
    (list.items[1]!.children[1]![0] as { text: string }).text,
    "Estudantes e profissionais",
  );
  for (const i of [0, 2, 3, 4, 5]) assert.deepEqual(list.items[i]!.children, []);
});
test("18z2 strong/emphasis/safe links survive in both parent and child nested-list content", () => {
  const r = normalize(
    '<ul><li><strong>Parent</strong> <a href="https://mmeditorial.com.br/x">link</a><ul><li><em>Child</em> item</li></ul></li></ul>',
  );
  assert.notEqual(r.status, "blocked");
  const list = r.document?.blocks.find((b) => b.type === "nested-unordered-list");
  assert.ok(list && list.type === "nested-unordered-list");
  assert.ok(list.items[0]!.content.some((n) => n.type === "strong"));
  assert.ok(list.items[0]!.content.some((n) => n.type === "link"));
  assert.ok(list.items[0]!.children[0]!.some((n) => n.type === "emphasis"));
});
test("18z3 a second nested list level remains blocked", () => {
  const r = normalize("<ul><li>A<ul><li>B<ul><li>C</li></ul></li></ul></li></ul>");
  assert.equal(r.status, "blocked");
  assert.equal(
    r.document?.blocks.some(
      (b) => b.type === "nested-unordered-list" || b.type === "unordered-list",
    ),
    false,
  );
});
test("18z4 an <ol> nested inside an outer <li> remains blocked", () => {
  const r = normalize("<ul><li>A<ol><li>B</li></ol></li></ul>");
  assert.equal(r.status, "blocked");
  assert.equal(
    r.document?.blocks.some(
      (b) => b.type === "nested-unordered-list" || b.type === "unordered-list",
    ),
    false,
  );
});
test("18z5 more than one nested <ul> inside one outer <li> remains blocked", () => {
  const r = normalize("<ul><li>A<ul><li>B</li></ul><ul><li>C</li></ul></li></ul>");
  assert.equal(r.status, "blocked");
  assert.equal(
    r.document?.blocks.some(
      (b) => b.type === "nested-unordered-list" || b.type === "unordered-list",
    ),
    false,
  );
});
test("18z6 unsupported block content inside a nested child item remains blocked", () => {
  const r = normalize(`<ul><li>A<ul><li>${image}</li></ul></li></ul>`);
  assert.equal(r.status, "blocked");
  assert.equal(
    r.document?.blocks.some(
      (b) => b.type === "nested-unordered-list" || b.type === "unordered-list",
    ),
    false,
  );
});
test("18z7 meaningful parent prose AFTER the nested <ul> fails the whole list closed rather than reordering or guessing", () => {
  const r = normalize("<ul><li>Before<ul><li>Child</li></ul>After</li></ul>");
  assert.equal(r.status, "blocked");
  assert.equal(
    r.document?.blocks.some(
      (b) => b.type === "nested-unordered-list" || b.type === "unordered-list",
    ),
    false,
  );
  assert.ok(
    r.diagnostics.some((d) => d.code === "UNSUPPORTED_STRUCTURE" && d.decision === "withheld"),
  );
});
test("18o real wp-post:11484 <pre> press-contact block (exact archived text-node shape: blank lines, bare line breaks, inline-boundary single spaces) normalizes as ordinary prose", () => {
  // Reproduces the EXACT raw text-node evidence inspected from the real
  // archive (span > strong > strong/em/em/em, including the blank line
  // after the date and the interior line break inside the nested <strong>)
  // — not an approximation.
  const html =
    "<pre><span><strong>São Paulo, 25 de fevereiro de 2016\n\n" +
    "<strong>INFORMAÇÕES PARA IMPRENSA\nMM Editorial</strong>\n" +
    "<em>Marta de Souza</em> – marta@mmeditorial.com.br\n" +
    "<em>Simone Sabatini</em> – simone@mmeditorial.com.br\n" +
    "<em>(11)2941-7568</em>\n" +
    "www.mmeditorial.com.br\n" +
    "</strong></span></pre>";
  const r = normalize(html);
  assert.notEqual(r.status, "blocked");
  assert.equal(r.status, "complete");
  assert.equal(
    r.document?.blocks.some((b) => b.type === "paragraph"),
    true,
  );
  assert.ok(
    r.diagnostics.some(
      (d) => d.code === "PRE_NORMALIZED" && d.decision === "normalized" && d.severity === "info",
    ),
  );
  assert.ok(!r.diagnostics.some((d) => d.code === "UNSUPPORTED_STRUCTURE"));
  const text = documentText(r.document!);
  assert.match(text, /São Paulo, 25 de fevereiro de 2016/);
  assert.match(text, /INFORMAÇÕES PARA IMPRENSA MM Editorial/);
  assert.match(text, /Marta de Souza/);
  assert.match(text, /marta@mmeditorial.com.br/);
  assert.match(text, /\(11\)2941-7568/);
  assert.match(text, /www.mmeditorial.com.br/);
});
test("18o2 multiple ordinary line breaks and blank lines alone do not block an accepted <pre>", () => {
  const r = normalize(
    "<pre>Primeira linha.\n\nSegunda linha.\nTerceira linha.\n\n\nQuarta linha.</pre>",
  );
  assert.notEqual(r.status, "blocked");
  assert.ok(!r.diagnostics.some((d) => d.code === "UNSUPPORTED_STRUCTURE"));
});
test("18o3 a single inline-boundary space around an inline element is ordinary prose, never mistaken for indentation", () => {
  const r = normalize("<pre>Contato: <em>Fulano</em> – fulano@mmeditorial.com.br</pre>");
  assert.notEqual(r.status, "blocked");
  const paragraph = r.document?.blocks.find((b) => b.type === "paragraph");
  assert.ok(paragraph && paragraph.type === "paragraph");
  const text = documentText(r.document!);
  assert.match(text, /Contato: Fulano – fulano@mmeditorial\.com\.br/);
});
test("18p strong/emphasis inside an accepted <pre> survive as real inline nodes, not flattened text", () => {
  const r = normalize("<pre>Texto <strong>importante</strong> e <em>ênfase</em>.</pre>");
  assert.notEqual(r.status, "blocked");
  const paragraph = r.document?.blocks.find((b) => b.type === "paragraph");
  assert.ok(paragraph && paragraph.type === "paragraph");
  assert.ok(paragraph.content.some((n) => n.type === "strong"));
  assert.ok(paragraph.content.some((n) => n.type === "emphasis"));
});
test("18q a safe link inside an accepted <pre> survives", () => {
  const r = normalize('<pre>Veja <a href="https://mmeditorial.com.br/fonte">a fonte</a>.</pre>');
  assert.notEqual(r.status, "blocked");
  const paragraph = r.document?.blocks.find((b) => b.type === "paragraph");
  assert.ok(paragraph && paragraph.type === "paragraph");
  const link = paragraph.content.find((n) => n.type === "link");
  assert.ok(link && link.type === "link");
  assert.equal(link.href, "https://mmeditorial.com.br/fonte");
});
test("18r an explicit safe <br> inside an accepted <pre> survives as a line-break node", () => {
  const r = normalize("<pre>Linha um<br>Linha dois</pre>");
  assert.notEqual(r.status, "blocked");
  const paragraph = r.document?.blocks.find((b) => b.type === "paragraph");
  assert.ok(paragraph && paragraph.type === "paragraph");
  assert.ok(paragraph.content.some((n) => n.type === "line-break"));
});
test("18s a tab character inside <pre> keeps it blocked", () => {
  const r = normalize("<pre>col1\tcol2\tcol3</pre>");
  assert.equal(r.status, "blocked");
  assert.equal(
    r.document?.blocks.some((b) => b.type === "paragraph" && JSON.stringify(b).includes("col1")),
    false,
  );
  assert.ok(
    r.diagnostics.some((d) => d.code === "UNSUPPORTED_STRUCTURE" && d.decision === "withheld"),
  );
});
test("18t multi-line indentation / fixed-width layout inside <pre> keeps it blocked (not silently collapsed into prose)", () => {
  const r = normalize("<pre>function foo() {\n    return 1;\n}</pre>");
  assert.equal(r.status, "blocked");
  assert.ok(r.diagnostics.some((d) => d.code === "UNSUPPORTED_STRUCTURE"));
});
test("18u column-aligned preformatted text (double-space alignment) keeps <pre> blocked", () => {
  const r = normalize("<pre>Nome       Valor\nAlfa       10\nBeta       20</pre>");
  assert.equal(r.status, "blocked");
  assert.ok(r.diagnostics.some((d) => d.code === "UNSUPPORTED_STRUCTURE"));
});
test("18v block content inside <pre> (a list) keeps it blocked", () => {
  const r = normalize("<pre><ul><li>Um</li><li>Dois</li></ul></pre>");
  assert.equal(r.status, "blocked");
  assert.ok(r.diagnostics.some((d) => d.code === "UNSUPPORTED_STRUCTURE"));
});
test("18w image/table/embed inside <pre> keep it blocked", () => {
  for (const inner of [
    '<img src="https://mmeditorial.com.br/x.jpg" alt="x">',
    "<table><tr><td>A</td></tr></table>",
    '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>',
  ]) {
    const r = normalize(`<pre>${inner}</pre>`);
    assert.equal(r.status, "blocked", `expected blocked for: ${inner}`);
  }
});
test("18x ordinary genuinely-preformatted <pre> (unsupported shape) still fails closed exactly as before", () => {
  const r = normalize("<pre>  const x = 1;\n  const y = 2;\n  return x + y;</pre>");
  assert.equal(r.status, "blocked");
  assert.ok(
    r.diagnostics.some(
      (d) =>
        d.code === "UNSUPPORTED_STRUCTURE" && d.severity === "error" && d.decision === "withheld",
    ),
  );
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
function normalizeAs(overrides: Partial<typeof source>, html: string) {
  return normalizeLegacyBody({
    source: { ...source, ...overrides },
    html,
    media: [wpMedia()],
    featuredMediaId: 12345,
  });
}
const REVIEWED_15374_SOURCE = {
  key: "wordpress:post:15374",
  postId: 15374,
  url: "https://mmeditorial.com.br/zf-chega-aos-65-anos-de-atuacao-no-brasil-preparada-para-o-futuro/",
};
function reviewed15374Html(): string {
  const paragraphs = Array.from({ length: 60 }, (_, i) => `<p>Parágrafo ${i + 1} do release.</p>`);
  return (
    "<blockquote>" +
    "<p>Inovações, pioneirismos e grandes transformações marcam o período</p>" +
    "<ul><li>Unidades da empresa no País estão entre as mais tecnológicas de todo o Grupo no mundo</li></ul>" +
    paragraphs.join("") +
    "<ul><li>Empresa opera com processos robustos e possui iniciativas locais de destaque global</li></ul>" +
    "</blockquote>"
  );
}
test("reviewed wp-post:15374 whole-document <blockquote> wrapper unwraps into ordinary body blocks, preserving both <ul> blocks in source order, never as one giant blockquote", () => {
  const r = normalizeAs(REVIEWED_15374_SOURCE, reviewed15374Html());
  assert.equal(r.status, "complete");
  const types = r.document?.blocks.map((b) => b.type) ?? [];
  assert.equal(types[0], "paragraph");
  assert.equal(types[1], "unordered-list");
  assert.equal(types.at(-1), "unordered-list");
  assert.equal(types.includes("blockquote"), false);
  assert.equal(types.filter((t) => t === "paragraph").length, 61);
  assert.equal(types.filter((t) => t === "unordered-list").length, 2);
  assert.ok(
    r.diagnostics.some(
      (d) =>
        d.code === "REVIEWED_WRAPPER_UNWRAPPED" &&
        d.severity === "info" &&
        d.decision === "normalized",
    ),
  );
  assert.ok(!r.diagnostics.some((d) => d.severity === "error"));
});
test("an ordinary unrelated prose-only blockquote (unrelated post ID) still normalizes as a semantic blockquote block", () => {
  const r = normalizeAs(
    { postId: 99999, key: "https://mmeditorial.com.br/|post|99999" },
    "<blockquote><p>Uma citação real</p></blockquote>",
  );
  assert.notEqual(r.status, "blocked");
  assert.equal(r.document?.blocks[0]?.type, "blockquote");
});
test("an unrelated blockquote (different post ID) containing a <ul> remains blocked — ordinary blockquote semantics are unchanged", () => {
  const r = normalizeAs(
    { postId: 99999, key: "https://mmeditorial.com.br/|post|99999" },
    "<blockquote><p>Text</p><ul><li>Item</li></ul></blockquote>",
  );
  assert.equal(r.status, "blocked");
  assert.equal(r.document?.blocks[0]?.type, "blockquote");
  assert.ok(!r.diagnostics.some((d) => d.code === "REVIEWED_WRAPPER_UNWRAPPED"));
});
test("the exact same structural shape (whole-document blockquote wrapper with 61 paragraphs + 2 lists) from a DIFFERENT post ID does NOT receive the reviewed exception and remains blocked", () => {
  const r = normalizeAs(
    {
      postId: 15375,
      key: "wordpress:post:15375",
      url: "https://mmeditorial.com.br/some-other-release/",
    },
    reviewed15374Html(),
  );
  assert.equal(r.status, "blocked");
  assert.equal(r.document?.blocks[0]?.type, "blockquote");
  assert.ok(!r.diagnostics.some((d) => d.code === "REVIEWED_WRAPPER_UNWRAPPED"));
});
test("the correct wp-post:15374 identity but a mismatching wrapper shape (an attribute on the blockquote) fails closed via the ordinary blockquote path instead of unwrapping", () => {
  const html = reviewed15374Html().replace(
    "<blockquote>",
    '<blockquote cite="https://example.test">',
  );
  const r = normalizeAs(REVIEWED_15374_SOURCE, html);
  assert.equal(r.status, "blocked");
  assert.ok(!r.diagnostics.some((d) => d.code === "REVIEWED_WRAPPER_UNWRAPPED"));
});
test("the correct wp-post:15374 identity but more than one top-level element fails closed via the ordinary blockquote path instead of unwrapping", () => {
  const r = normalizeAs(
    REVIEWED_15374_SOURCE,
    `${reviewed15374Html()}<p>Trailing top-level content</p>`,
  );
  assert.equal(r.status, "blocked");
  assert.ok(!r.diagnostics.some((d) => d.code === "REVIEWED_WRAPPER_UNWRAPPED"));
});
test("the correct wp-post:15374 identity but a descendant blockquote inside the wrapper fails closed instead of unwrapping", () => {
  const html = reviewed15374Html().replace(
    "<p>Parágrafo 1 do release.</p>",
    "<blockquote><p>Nested</p></blockquote>",
  );
  const r = normalizeAs(REVIEWED_15374_SOURCE, html);
  assert.equal(r.status, "blocked");
  assert.ok(!r.diagnostics.some((d) => d.code === "REVIEWED_WRAPPER_UNWRAPPED"));
});
test("the old/incorrect historical staging-key convention for post ID 15374 does NOT activate the exception", () => {
  const r = normalizeAs(
    { postId: 15374, key: "https://mmeditorial.com.br/|post|15374" },
    reviewed15374Html(),
  );
  assert.equal(r.status, "blocked");
  assert.equal(r.document?.blocks[0]?.type, "blockquote");
  assert.ok(!r.diagnostics.some((d) => d.code === "REVIEWED_WRAPPER_UNWRAPPED"));
});
test("the correct real sourceKey and postId but a mismatching URL does NOT activate the exception", () => {
  const r = normalizeAs(
    { postId: 15374, key: "wordpress:post:15374", url: "https://mmeditorial.com.br/wrong-url/" },
    reviewed15374Html(),
  );
  assert.equal(r.status, "blocked");
  assert.equal(r.document?.blocks[0]?.type, "blockquote");
  assert.ok(!r.diagnostics.some((d) => d.code === "REVIEWED_WRAPPER_UNWRAPPED"));
});
test("the correct real URL and postId but a mismatching sourceKey does NOT activate the exception", () => {
  const r = normalizeAs(
    { postId: 15374, key: "wordpress:post:99999", url: REVIEWED_15374_SOURCE.url },
    reviewed15374Html(),
  );
  assert.equal(r.status, "blocked");
  assert.equal(r.document?.blocks[0]?.type, "blockquote");
  assert.ok(!r.diagnostics.some((d) => d.code === "REVIEWED_WRAPPER_UNWRAPPED"));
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
