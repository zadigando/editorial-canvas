import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import type { EditorialDocument, EditorialTable } from "../src/content/domain/document.ts";
import { editorialDocumentSchema } from "../src/content/validation/document.ts";
import {
  EditorialDocumentRenderer,
  type UnavailableMediaContext,
} from "../src/rendering/editorial-document/EditorialDocumentRenderer.ts";
import { validateEditorialRenderInput } from "../src/rendering/editorial-document/validate.ts";
import type { EditorialMediaResolver } from "../src/rendering/editorial-document/media.ts";
import { bodySchema, toEditorDocument, fromEditorDocument } from "../src/admin/body/document.ts";

type Element = DefaultTreeAdapterTypes.Element;
type Node = DefaultTreeAdapterTypes.Node;
const dom = (html: string) => parseFragment(html);
function elements(node: Node): Element[] {
  return [
    ...("tagName" in node ? [node] : []),
    ...("childNodes" in node ? node.childNodes.flatMap(elements) : []),
  ];
}
const attr = (node: Element, name: string) => node.attrs.find((a) => a.name === name)?.value;
const all = (html: string, tag: string) => elements(dom(html)).filter((e) => e.tagName === tag);

const passthroughResolver: EditorialMediaResolver = (reference) =>
  "originalUrl" in reference
    ? { src: reference.originalUrl, intrinsicDimensions: reference.sourceDimensions }
    : null;
const passthroughUnavailableMedia = (_context: UnavailableMediaContext) => null;

function render(document: EditorialDocument): string {
  const parsed = validateEditorialRenderInput(document);
  assert.equal(parsed.valid, true);
  if (!parsed.valid) throw new Error("Invalid test document");
  return renderToStaticMarkup(
    h(EditorialDocumentRenderer, {
      document: parsed.document,
      mediaResolver: passthroughResolver,
      renderUnavailableMedia: passthroughUnavailableMedia,
    }),
  );
}

const financialTable: EditorialTable = {
  type: "table",
  rows: [
    {
      cells: [
        {
          kind: "header",
          rowSpan: 1,
          colSpan: 1,
          paragraphs: [[{ type: "text", text: "Indicador" }]],
        },
        { kind: "header", rowSpan: 1, colSpan: 1, paragraphs: [[{ type: "text", text: "2019" }]] },
        { kind: "header", rowSpan: 1, colSpan: 1, paragraphs: [[{ type: "text", text: "2018" }]] },
      ],
    },
    {
      cells: [
        { kind: "data", rowSpan: 1, colSpan: 1, paragraphs: [[{ type: "text", text: "Receita" }]] },
        { kind: "data", rowSpan: 1, colSpan: 1, paragraphs: [[{ type: "text", text: "R$ 100M" }]] },
        { kind: "data", rowSpan: 1, colSpan: 1, paragraphs: [[{ type: "text", text: "R$ 90M" }]] },
      ],
    },
  ],
};

const rowspanTable: EditorialTable = {
  type: "table",
  rows: [
    {
      cells: [
        {
          kind: "header",
          rowSpan: 1,
          colSpan: 2,
          paragraphs: [[{ type: "text", text: "Recomendações" }]],
        },
      ],
    },
    {
      cells: [
        { kind: "data", rowSpan: 2, colSpan: 1, paragraphs: [[{ type: "text", text: "Item 1" }]] },
        { kind: "data", rowSpan: 1, colSpan: 1, paragraphs: [[{ type: "text", text: "Risco A" }]] },
      ],
    },
    {
      cells: [
        { kind: "data", rowSpan: 1, colSpan: 1, paragraphs: [[{ type: "text", text: "Risco B" }]] },
      ],
    },
  ],
};

test("renderer emits semantic table/tr/td/th with real rowSpan/colSpan attributes", () => {
  const html = render({ version: 1, blocks: [rowspanTable] });
  const ths = all(html, "th");
  const tds = all(html, "td");
  assert.equal(ths.length, 1);
  assert.equal(tds.length, 3);
  assert.equal(attr(ths[0]!, "colspan"), "2");
  assert.equal(attr(tds[0]!, "rowspan"), "2");
  assert.equal(
    attr(tds[1]!, "rowspan"),
    undefined,
    "default span of 1 is never emitted as an explicit attribute",
  );
  assert.equal(all(html, "tr").length, 3);
});

test("renderer never emits source-style/class/layout attributes on the table itself or its rows/cells (the outer .mm-table-scroll wrapper is the renderer's own, not source-derived)", () => {
  const html = render({ version: 1, blocks: [financialTable] });
  const forbidden = [
    "style",
    "class",
    "border",
    "cellpadding",
    "cellspacing",
    "valign",
    "width",
    "height",
  ];
  for (const tag of ["table", "tr", "td", "th"]) {
    for (const node of all(html, tag)) {
      for (const name of forbidden)
        assert.equal(
          attr(node, name),
          undefined,
          `<${tag}> must never carry a "${name}" attribute`,
        );
    }
  }
});

test("renderer wraps the table in a horizontally-scrollable container without altering global layout classes", () => {
  const html = render({ version: 1, blocks: [financialTable] });
  const wrapper = all(html, "div").find((d) => attr(d, "class") === "mm-table-scroll");
  assert.ok(wrapper);
});

test("financial-comparison 3-column table (real production shape) round-trips through validation and renders every cell's text", () => {
  const doc: EditorialDocument = { version: 1, blocks: [financialTable] };
  assert.equal(editorialDocumentSchema.safeParse(doc).success, true);
  const html = render(doc);
  for (const text of ["Indicador", "2019", "2018", "Receita", "R$ 100M", "R$ 90M"])
    assert.ok(html.includes(text));
});

test("table survives the admin editor round-trip byte/semantic-equivalent when untouched", () => {
  const doc: EditorialDocument = { version: 2, blocks: [rowspanTable] };
  const editorDoc = toEditorDocument(doc);
  const roundTripped = fromEditorDocument(editorDoc, 2);
  assert.deepEqual(roundTripped, doc);
});

test("opening a document containing a table does not crash the editor (toEditorDocument succeeds, node is atomic/non-editable)", () => {
  const doc: EditorialDocument = {
    version: 2,
    blocks: [{ type: "paragraph", content: [{ type: "text", text: "Antes" }] }, rowspanTable],
  };
  const editorDoc = toEditorDocument(doc);
  assert.equal(editorDoc.childCount, 2);
  const tableNode = editorDoc.child(1);
  assert.equal(tableNode.type.name, "table_block");
  assert.equal(tableNode.type.spec.atom, true);
  assert.equal(tableNode.content.size, 0, "the table node carries no editable ProseMirror content");
});

test("editing surrounding prose does not rewrite or delete the table block", () => {
  const doc: EditorialDocument = {
    version: 2,
    blocks: [{ type: "paragraph", content: [{ type: "text", text: "Original" }] }, rowspanTable],
  };
  const editorDoc = toEditorDocument(doc);
  // A plain node-level edit elsewhere in the doc: rebuild with a new first
  // block, keeping the table node (untouched, same object) as the second.
  const rebuilt = bodySchema.node("doc", null, [
    bodySchema.node("paragraph", null, bodySchema.text("Editado")),
    editorDoc.child(1),
  ]);
  const result = fromEditorDocument(rebuilt, 2);
  assert.deepEqual(result.blocks[0], {
    type: "paragraph",
    content: [{ type: "text", text: "Editado" }],
  });
  assert.deepEqual(result.blocks[1], rowspanTable);
});

test("existing non-table v1 document serialization/validation is unchanged by the widened grammar", () => {
  const v1: EditorialDocument = {
    version: 1,
    blocks: [
      { type: "paragraph", content: [{ type: "text", text: "Olá" }] },
      { type: "heading", level: 2, content: [{ type: "text", text: "Título" }] },
      { type: "unordered-list", items: [[{ type: "text", text: "Um" }]] },
    ],
  };
  const parsed = editorialDocumentSchema.parse(v1);
  assert.deepEqual(parsed, v1);
  assert.equal(JSON.stringify(parsed), JSON.stringify(v1));
});

test("existing non-table v2 document serialization/validation is unchanged by the widened grammar", () => {
  const v2: EditorialDocument = {
    version: 2,
    blocks: [
      { type: "paragraph", content: [{ type: "text", text: "Olá" }] },
      {
        type: "image",
        media: {
          role: "body",
          source: "native",
          mediaId: "native-image:" + "a".repeat(64),
          alt: "desc",
          caption: [],
          sourceDimensions: { width: 10, height: 10 },
        },
      },
    ],
  };
  const parsed = editorialDocumentSchema.parse(v2);
  assert.deepEqual(parsed, v2);
  assert.equal(JSON.stringify(parsed), JSON.stringify(v2));
});
