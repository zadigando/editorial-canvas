import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildArchiveAssetIndex,
  resolveLegacyImage,
  stripLeadingTitleDateHeader,
  transformArchivedHtmlToNativeDocument,
  type ArchiveAssetCandidate,
} from "../tools/wordpress-hydration/body-transform.ts";
import type { EditorialBlockV2 } from "../src/content/domain/document.ts";
import { sha256 } from "../tools/wordpress-hydration/core.ts";

const SOURCE_URL = "https://mmeditorial.com.br/fixture-release/";
const INLINE_SHA = sha256("inline-bytes");
const UNRESOLVED_ID = 909090;

function baseCandidates(): ArchiveAssetCandidate[] {
  return [
    {
      wordpressMediaId: 501,
      variantRole: "full-size",
      sourceUrl: "https://mmeditorial.com.br/wp-content/uploads/2020/01/inline.png",
      sha256: INLINE_SHA,
      byteSize: 12345,
      mimeType: "image/png",
      width: 800,
      height: 600,
      disposition: "renderable",
      metadataAlt: null,
    },
  ];
}

test("real content replaces the placeholder: paragraphs, headings, lists survive", () => {
  const html = `<p>Primeiro parágrafo <strong>importante</strong>.</p>
    <h2>Um título</h2>
    <ul><li>Item um</li><li>Item dois</li></ul>`;
  const index = buildArchiveAssetIndex([]);
  const result = transformArchivedHtmlToNativeDocument({
    sourceKey: "wordpress:post:1",
    postId: 1,
    sourceUrl: SOURCE_URL,
    sourceRevision: "2020-01-01T00:00:00Z",
    html,
    assetIndex: index,
  });
  assert.equal(result.document.version, 2);
  const types = result.document.blocks.map((b) => b.type);
  assert.deepEqual(types, ["paragraph", "heading", "unordered-list"]);
});

test("script/style/event-handler content never reaches the document", () => {
  const html = `<p onclick="alert(1)">Texto</p><script>alert('x')</script><style>.a{}</style>`;
  const index = buildArchiveAssetIndex([]);
  const result = transformArchivedHtmlToNativeDocument({
    sourceKey: "wordpress:post:2",
    postId: 2,
    sourceUrl: SOURCE_URL,
    sourceRevision: "2020-01-01T00:00:00Z",
    html,
    assetIndex: index,
  });
  const serialized = JSON.stringify(result.document);
  assert.ok(!serialized.includes("alert"), "no script/handler text ever enters the document");
  assert.ok(!serialized.includes("onclick"));
});

test("PDF/DOCX links are preserved as ordinary link inline nodes, not fabricated or dropped", () => {
  const html = `<p>Baixe o <a href="https://mmeditorial.com.br/wp-content/uploads/relatorio.pdf">relatório</a>.</p>`;
  const index = buildArchiveAssetIndex([]);
  const result = transformArchivedHtmlToNativeDocument({
    sourceKey: "wordpress:post:3",
    postId: 3,
    sourceUrl: SOURCE_URL,
    sourceRevision: "2020-01-01T00:00:00Z",
    html,
    assetIndex: index,
  });
  const paragraph = result.document.blocks[0] as { type: "paragraph"; content: unknown[] };
  const link = paragraph.content.find(
    (n): n is { type: "link"; href: string } => (n as { type: string }).type === "link",
  );
  assert.ok(link, "link node present");
  assert.equal(link!.href, "https://mmeditorial.com.br/wp-content/uploads/relatorio.pdf");
});

test("an inline image resolvable in the archive is promoted to a native v2 image block", () => {
  const html = `<p><img src="https://mmeditorial.com.br/wp-content/uploads/2020/01/inline.png" class="wp-image-501" alt="Foto"/></p>`;
  const index = buildArchiveAssetIndex(baseCandidates());
  const result = transformArchivedHtmlToNativeDocument({
    sourceKey: "wordpress:post:4",
    postId: 4,
    sourceUrl: SOURCE_URL,
    sourceRevision: "2020-01-01T00:00:00Z",
    html,
    assetIndex: index,
  });
  const image = result.document.blocks.find((b) => b.type === "image") as
    { type: "image"; media: { source: "native"; mediaId: string; alt: string | null } } | undefined;
  assert.ok(image, "image block present");
  assert.equal(image!.media.source, "native");
  assert.equal(image!.media.mediaId, `native-image:${INLINE_SHA}`);
  assert.equal(image!.media.alt, "Foto");
  assert.equal(result.mediaAssetsToPromote.length, 1);
  assert.equal(result.mediaAssetsToPromote[0]!.mediaId, `native-image:${INLINE_SHA}`);
});

test("an inline image with no archived match becomes an explicit, visible, non-fabricated marker", () => {
  const html = `<p><img src="https://mmeditorial.com.br/wp-content/uploads/2020/01/missing.png" class="wp-image-${UNRESOLVED_ID}" alt="Legenda original"/></p>`;
  const index = buildArchiveAssetIndex(baseCandidates());
  const result = transformArchivedHtmlToNativeDocument({
    sourceKey: "wordpress:post:5",
    postId: 5,
    sourceUrl: SOURCE_URL,
    sourceRevision: "2020-01-01T00:00:00Z",
    html,
    assetIndex: index,
  });
  assert.ok(!result.document.blocks.some((b) => b.type === "image"), "no fabricated image block");
  const paragraph = result.document.blocks[0] as {
    type: "paragraph";
    content: { type: string; text?: string }[];
  };
  assert.match(paragraph.content[0]!.text ?? "", /não recuperada/);
  assert.match(paragraph.content[0]!.text ?? "", /Legenda original/);
  assert.equal(result.mediaAssetsToPromote.length, 0);
  assert.ok(result.diagnostics.some((d) => d.code === "INLINE_MEDIA_UNRESOLVED"));
});

test("an inline image whose archived mime is unsupported (e.g. GIF) is never force-promoted", () => {
  const candidates: ArchiveAssetCandidate[] = [
    {
      ...baseCandidates()[0]!,
      wordpressMediaId: 777,
      mimeType: "image/gif",
      sourceUrl: "https://mmeditorial.com.br/wp-content/uploads/anim.gif",
    },
  ];
  const html = `<p><img src="https://mmeditorial.com.br/wp-content/uploads/anim.gif" class="wp-image-777"/></p>`;
  const index = buildArchiveAssetIndex(candidates);
  const result = transformArchivedHtmlToNativeDocument({
    sourceKey: "wordpress:post:6",
    postId: 6,
    sourceUrl: SOURCE_URL,
    sourceRevision: "2020-01-01T00:00:00Z",
    html,
    assetIndex: index,
  });
  assert.ok(!result.document.blocks.some((b) => b.type === "image"));
  assert.equal(result.mediaAssetsToPromote.length, 0);
  assert.ok(result.diagnostics.some((d) => d.code === "INLINE_MEDIA_UNSUPPORTED_MIME"));
});

test("resolveLegacyImage falls back to exact source-URL match when no wp-image-N class id is present", () => {
  const candidates = baseCandidates();
  const index = buildArchiveAssetIndex(candidates);
  const resolution = resolveLegacyImage(
    {
      role: "body",
      logicalId: null,
      originalUrl: candidates[0]!.sourceUrl,
      alt: null,
      caption: [],
      sourceDimensions: null,
      legacy: {
        wordpressId: null,
        stagedMediaKey: null,
        htmlDimensions: { width: null, height: null },
        variants: [],
      },
    },
    index,
  );
  assert.equal(resolution.outcome, "promoted");
});

test("normalization result that would be blocked (resource-limit) is surfaced, not silently emptied", () => {
  const html = "<div>" + "<span>x</span>".repeat(20_000) + "</div>";
  const index = buildArchiveAssetIndex([]);
  const result = transformArchivedHtmlToNativeDocument({
    sourceKey: "wordpress:post:7",
    postId: 7,
    sourceUrl: SOURCE_URL,
    sourceRevision: "2020-01-01T00:00:00Z",
    html,
    assetIndex: index,
  });
  assert.equal(result.status, "blocked");
});

const TITLE = "FPT Industrial equipa máquinas de construção presentes na M&T Expo 2015";
const titleParagraph = (text: string): EditorialBlockV2 => ({
  type: "paragraph",
  content: [{ type: "strong", children: [{ type: "text", text }] }],
});
const dateParagraph = (text: string): EditorialBlockV2 => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});
const realContent: EditorialBlockV2 = {
  type: "unordered-list",
  items: [[{ type: "text", text: "Conteúdo real." }]],
};

test("stripLeadingTitleDateHeader removes an exact title+own-date leading pair (ISO date)", () => {
  const result = stripLeadingTitleDateHeader(
    [titleParagraph(TITLE), dateParagraph("2015-06-09"), realContent],
    TITLE,
    "2015-06-09",
  );
  assert.deepEqual(result.blocks, [realContent]);
  assert.equal(result.removed, "2015-06-09");
});

test("stripLeadingTitleDateHeader recognizes DD-MM-YYYY (real production example: wp-post:11354)", () => {
  const result = stripLeadingTitleDateHeader(
    [titleParagraph(TITLE), dateParagraph("09-06-2015"), realContent],
    TITLE,
    "2015-06-09",
  );
  assert.deepEqual(result.blocks, [realContent]);
});

test("stripLeadingTitleDateHeader recognizes DD/MM/YYYY (real production example: wp-post:11350)", () => {
  const result = stripLeadingTitleDateHeader(
    [titleParagraph(TITLE), dateParagraph("03/06/2015"), realContent],
    TITLE,
    "2015-06-03",
  );
  assert.deepEqual(result.blocks, [realContent]);
});

test("stripLeadingTitleDateHeader recognizes DD.MM.YYYY (real production example: wp-post:11595, corpus-wide stop-ship finding)", () => {
  const result = stripLeadingTitleDateHeader(
    [titleParagraph(TITLE), dateParagraph("03.11.2015"), realContent],
    TITLE,
    "2015-11-03",
  );
  assert.deepEqual(result.blocks, [realContent]);
});

test("a genuine year mismatch (source says 14.12.2016, frozen editorial date is 2015-12-14) is correctly left untouched — real production example: wp-post:11533", () => {
  const blocks = [titleParagraph(TITLE), dateParagraph("14.12.2016"), realContent];
  const result = stripLeadingTitleDateHeader(blocks, TITLE, "2015-12-14");
  assert.deepEqual(
    result.blocks,
    blocks,
    "day/month match is not enough — the year must match exactly too, never guessed at",
  );
});

test("real production regression: a title split across THREE separate sibling <strong> nodes is still recognized (wp-post:11586: <strong>MA8 C</strong><strong>onsulting </strong><strong>participa...</strong>)", () => {
  const title =
    "MA8 Consulting participa da Fenatran 2015 e anuncia programa inovador de Pós-Venda para concessionárias e montadoras";
  const splitTitleParagraph: EditorialBlockV2 = {
    type: "paragraph",
    content: [
      { type: "strong", children: [{ type: "text", text: "MA8 C" }] },
      { type: "strong", children: [{ type: "text", text: "onsulting " }] },
      {
        type: "strong",
        children: [
          {
            type: "text",
            text: "participa da Fenatran 2015 e anuncia programa inovador de Pós-Venda para concessionárias e montadoras",
          },
        ],
      },
    ],
  };
  const result = stripLeadingTitleDateHeader(
    [splitTitleParagraph, dateParagraph("09.11.2015"), realContent],
    title,
    "2015-11-09",
  );
  assert.deepEqual(result.blocks, [realContent]);
});

test("wp-post:11588's variant (leading logo image, THEN the same split-strong header) also has its header removed once the image is gone", () => {
  const title =
    "MA8 Consulting participa da Fenatran 2015 e anuncia programa inovador de Pós-Venda para concessionárias e montadoras";
  const splitTitleParagraph: EditorialBlockV2 = {
    type: "paragraph",
    content: [
      { type: "strong", children: [{ type: "text", text: "MA8 C" }] },
      { type: "strong", children: [{ type: "text", text: "onsulting " }] },
      {
        type: "strong",
        children: [
          {
            type: "text",
            text: "participa da Fenatran 2015 e anuncia programa inovador de Pós-Venda para concessionárias e montadoras",
          },
        ],
      },
    ],
  };
  // Simulates post-decorative-suppression state: the leading logo block is
  // already gone by the time stripLeadingTitleDateHeader runs.
  const result = stripLeadingTitleDateHeader(
    [splitTitleParagraph, dateParagraph("09.11.2015"), realContent],
    title,
    "2015-11-09",
  );
  assert.deepEqual(result.blocks, [realContent]);
});

test("a title split across strong+emphasis nesting, or containing a line-break, still flattens to exact text (structure-tolerant, not text-fuzzy)", () => {
  const withLineBreak: EditorialBlockV2 = {
    type: "paragraph",
    content: [
      {
        type: "strong",
        children: [
          { type: "text", text: TITLE.slice(0, 20) },
          { type: "line-break" },
          { type: "text", text: TITLE.slice(20) },
        ],
      },
    ],
  };
  // The line-break is read as a space, so the expected title must have one there too.
  const expectedWithSpace = TITLE.slice(0, 20) + " " + TITLE.slice(20);
  const result = stripLeadingTitleDateHeader(
    [withLineBreak, dateParagraph("2015-06-09"), realContent],
    expectedWithSpace,
    "2015-06-09",
  );
  assert.deepEqual(result.blocks, [realContent]);
});

test("a title paragraph containing a link is refused, not guessed at (unproven structure)", () => {
  const withLink: EditorialBlockV2 = {
    type: "paragraph",
    content: [
      { type: "link", href: "https://example.com/", children: [{ type: "text", text: TITLE }] },
    ],
  };
  const blocks = [withLink, dateParagraph("2015-06-09"), realContent];
  const result = stripLeadingTitleDateHeader(blocks, TITLE, "2015-06-09");
  assert.deepEqual(
    result.blocks,
    blocks,
    "a link inside the leading paragraph is a genuinely different, unproven shape — never matched",
  );
});

test("a title echo NOT immediately followed by a matching date paragraph is left untouched", () => {
  const blocks = [titleParagraph(TITLE), realContent];
  const result = stripLeadingTitleDateHeader(blocks, TITLE, "2015-06-09");
  assert.deepEqual(
    result.blocks,
    blocks,
    "no date pairing — an ordinary title mention is never removed alone",
  );
  assert.equal(result.removed, null);
});

test("a date-only paragraph not preceded by an exact title match is left untouched", () => {
  const blocks: EditorialBlockV2[] = [
    { type: "paragraph", content: [{ type: "text", text: "Introdução qualquer." }] },
    dateParagraph("2015-06-09"),
    realContent,
  ];
  const result = stripLeadingTitleDateHeader(blocks, TITLE, "2015-06-09");
  assert.deepEqual(result.blocks, blocks);
});

test("a date paragraph matching the WRONG date (not the Release's own editorial date) is left untouched", () => {
  const blocks = [titleParagraph(TITLE), dateParagraph("2015-06-10"), realContent];
  const result = stripLeadingTitleDateHeader(blocks, TITLE, "2015-06-09");
  assert.deepEqual(
    result.blocks,
    blocks,
    "date must match the Release's OWN frozen editorial date exactly, not merely look like a date",
  );
});

test("ordinary prose mentioning the date later in the body is preserved (only the leading exact pair is ever touched)", () => {
  const prose: EditorialBlockV2 = {
    type: "paragraph",
    content: [
      { type: "text", text: "O acordo foi assinado em 09-06-2015, após meses de negociação." },
    ],
  };
  const blocks = [titleParagraph(TITLE), dateParagraph("09-06-2015"), realContent, prose];
  const result = stripLeadingTitleDateHeader(blocks, TITLE, "2015-06-09");
  assert.deepEqual(
    result.blocks,
    [realContent, prose],
    "the leading pair is removed, but a later mention of the same date in real prose is untouched",
  );
});

test("end-to-end: a legitimate repeated image separated by real content (bullet list, paragraph) is preserved in every occurrence — matches real wp-post:11332 finding", () => {
  const sha = sha256("trw-plant-sommer-photo");
  const candidates: ArchiveAssetCandidate[] = [
    {
      wordpressMediaId: 700,
      variantRole: "source",
      sourceUrl: "https://mmeditorial.com.br/wp-content/uploads/photo.jpg",
      sha256: sha,
      byteSize: 2_601_446,
      mimeType: "image/jpeg",
      width: 2400,
      height: 3300,
      disposition: "renderable",
      metadataAlt: null,
    },
  ];
  const html =
    "<p><strong>Título</strong></p>" +
    '<p><img src="https://mmeditorial.com.br/wp-content/uploads/photo.jpg" class="wp-image-700" alt="foto"/></p>' +
    "<ul><li>Item real um</li><li>Item real dois</li></ul>" +
    '<p><img src="https://mmeditorial.com.br/wp-content/uploads/photo.jpg" class="wp-image-700" alt="foto"/></p>' +
    "<p>Parágrafo real de conteúdo entre as imagens.</p>" +
    '<p><img src="https://mmeditorial.com.br/wp-content/uploads/photo.jpg" class="wp-image-700" alt="foto"/></p>';
  const index = buildArchiveAssetIndex(candidates);
  const result = transformArchivedHtmlToNativeDocument({
    sourceKey: "wordpress:post:700",
    postId: 700,
    sourceUrl: SOURCE_URL,
    sourceRevision: "2015-05-15T00:00:00Z",
    html,
    assetIndex: index,
  });
  const imageBlocks = result.document.blocks.filter((b) => b.type === "image");
  assert.equal(
    imageBlocks.length,
    3,
    "no automatic dedup: every occurrence separated by real content is preserved, matching the conservative policy proven against real data",
  );
});

test("buildArchiveAssetIndex inline ranking: full-size > source > derived > direct", () => {
  const base = {
    wordpressMediaId: 700,
    sourceUrl: "https://mmeditorial.com.br/wp-content/uploads/2020/01/x.jpg",
    byteSize: 100,
    mimeType: "image/jpeg",
    width: 100,
    height: 100,
    disposition: "renderable" as const,
    metadataAlt: null,
  };
  const index = buildArchiveAssetIndex([
    { ...base, variantRole: "direct", sha256: sha256("direct") },
    { ...base, variantRole: "derived", sha256: sha256("derived") },
    { ...base, variantRole: "source", sha256: sha256("source") },
    { ...base, variantRole: "full-size", sha256: sha256("full-size") },
  ]);
  const ordered = index.byWordpressMediaId(700);
  assert.deepEqual(
    ordered.map((c) => c.variantRole),
    ["full-size", "source", "derived", "direct"],
  );
});

test("adding 'derived' to the inline rank map cannot change resolution for unrelated existing media with no 'derived' candidate present", () => {
  const candidates: ArchiveAssetCandidate[] = [
    {
      wordpressMediaId: 501,
      variantRole: "full-size",
      sourceUrl: "https://mmeditorial.com.br/wp-content/uploads/2020/01/inline.png",
      sha256: INLINE_SHA,
      byteSize: 12345,
      mimeType: "image/png",
      width: 800,
      height: 600,
      disposition: "renderable",
      metadataAlt: null,
    },
  ];
  const index = buildArchiveAssetIndex(candidates);
  const resolution = resolveLegacyImage(
    {
      role: "body",
      logicalId: null,
      originalUrl: candidates[0]!.sourceUrl,
      alt: null,
      caption: [],
      sourceDimensions: null,
      legacy: {
        wordpressId: 501,
        stagedMediaKey: null,
        htmlDimensions: { width: null, height: null },
        variants: [],
      },
    },
    index,
  );
  assert.equal(resolution.outcome, "promoted");
});

test("hydration preserves a table block unchanged from the normalized source into the native v2 target document (real financial-comparison shape)", () => {
  const html = `<p>Resultados financeiros:</p>
    <table><tr><th>Indicador</th><th>2019</th><th>2018</th></tr><tr><td>Receita</td><td>R$ 100M</td><td>R$ 90M</td></tr></table>`;
  const index = buildArchiveAssetIndex([]);
  const result = transformArchivedHtmlToNativeDocument({
    sourceKey: "wordpress:post:2",
    postId: 2,
    sourceUrl: SOURCE_URL,
    sourceRevision: "2020-01-01T00:00:00Z",
    html,
    assetIndex: index,
  });
  assert.equal(result.document.version, 2);
  const table = result.document.blocks.find(
    (b): b is Extract<EditorialBlockV2, { type: "table" }> => b.type === "table",
  );
  assert.ok(table);
  assert.equal(table.rows.length, 2);
  assert.equal(table.rows[0]!.cells[0]!.kind, "header");
  assert.deepEqual(table.rows[1]!.cells[0]!.paragraphs, [[{ type: "text", text: "Receita" }]]);
});
