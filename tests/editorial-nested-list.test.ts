import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import type { EditorialDocument, NestedUnorderedList } from "../src/content/domain/document.ts";
import { editorialDocumentSchema } from "../src/content/validation/document.ts";
import {
  EditorialDocumentRenderer,
  type UnavailableMediaContext,
} from "../src/rendering/editorial-document/EditorialDocumentRenderer.ts";
import { validateEditorialRenderInput } from "../src/rendering/editorial-document/validate.ts";
import type { EditorialMediaResolver } from "../src/rendering/editorial-document/media.ts";
import { bodySchema, toEditorDocument, fromEditorDocument } from "../src/admin/body/document.ts";
import { transformArchivedHtmlToNativeDocument } from "../tools/wordpress-hydration/body-transform.ts";
import { buildArchiveAssetIndex } from "../tools/wordpress-hydration/body-transform.ts";

type Element = DefaultTreeAdapterTypes.Element;
type Node = DefaultTreeAdapterTypes.Node;
const dom = (html: string) => parseFragment(html);
function elements(node: Node): Element[] {
  return [
    ...("tagName" in node ? [node] : []),
    ...("childNodes" in node ? node.childNodes.flatMap(elements) : []),
  ];
}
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

const t = (text: string) => [{ type: "text" as const, text }];

const nestedList: NestedUnorderedList = {
  type: "nested-unordered-list",
  items: [
    { content: t("Evento global e virtual, direto de sua própria mesa"), children: [] },
    {
      content: t("Para participação individual, equipes e startups"),
      children: [
        t("O tamanho da equipe não deve ser maior do que sete pessoas"),
        t("Estudantes e profissionais"),
      ],
    },
    { content: t("5 a 7 de janeiro de 2022"), children: [] },
  ],
};

test("renderer emits semantic nested <ul>/<li>, only for the item that actually has children", () => {
  const html = render({ version: 1, blocks: [nestedList] });
  const outerLis = all(html, "li");
  // 3 outer <li> + 2 inner <li> (item 2's children) = 5 total.
  assert.equal(outerLis.length, 5);
  const uls = all(html, "ul");
  // 1 outer <ul> + 1 nested <ul> (only under item 2).
  assert.equal(uls.length, 2);
  assert.match(html, /Evento global e virtual/);
  assert.match(html, /Para participação individual/);
  assert.match(html, /O tamanho da equipe/);
  assert.match(html, /Estudantes e profissionais/);
});

test("renderer never emits a nested <ul> for an item with no children", () => {
  const singleFlatItem: NestedUnorderedList = {
    type: "nested-unordered-list",
    items: [{ content: t("Somente item"), children: [] }],
  };
  const html = render({ version: 1, blocks: [singleFlatItem] });
  assert.equal(all(html, "ul").length, 1);
  assert.equal(all(html, "li").length, 1);
});

test("nested-unordered-list round-trips through validation unchanged", () => {
  const doc: EditorialDocument = { version: 1, blocks: [nestedList] };
  const parsed = editorialDocumentSchema.parse(doc);
  assert.deepEqual(parsed, doc);
});

test("nested-unordered-list survives the admin editor round-trip byte/semantic-equivalent when untouched", () => {
  const doc: EditorialDocument = { version: 2, blocks: [nestedList] };
  const editorDoc = toEditorDocument(doc);
  const roundTripped = fromEditorDocument(editorDoc, 2);
  assert.deepEqual(roundTripped, doc);
});

test("opening a document containing a nested-unordered-list does not crash the editor (atomic, non-editable node)", () => {
  const doc: EditorialDocument = {
    version: 2,
    blocks: [{ type: "paragraph", content: t("Antes") }, nestedList],
  };
  const editorDoc = toEditorDocument(doc);
  const node = editorDoc.child(1);
  assert.equal(node.type.name, "nested_unordered_list_block");
  assert.equal(node.type.spec.atom, true);
  assert.equal(node.content.size, 0);
});

test("editing surrounding prose does not rewrite or delete the nested-unordered-list block", () => {
  const doc: EditorialDocument = {
    version: 2,
    blocks: [{ type: "paragraph", content: t("Original") }, nestedList],
  };
  const editorDoc = toEditorDocument(doc);
  const rebuilt = bodySchema.node("doc", null, [
    bodySchema.node("paragraph", null, bodySchema.text("Editado")),
    editorDoc.child(1),
  ]);
  const result = fromEditorDocument(rebuilt, 2);
  assert.deepEqual(result.blocks[0], { type: "paragraph", content: t("Editado") });
  assert.deepEqual(result.blocks[1], nestedList);
});

test("hydration passes the nested-unordered-list block through unchanged into the native v2 target document", () => {
  const html = `<ul>
    <li>Evento global e virtual, direto de sua própria mesa</li>
    <li>Para participação individual, equipes e startups
      <ul>
        <li>O tamanho da equipe não deve ser maior do que sete pessoas</li>
        <li>Estudantes e profissionais</li>
      </ul>
    </li>
    <li>5 a 7 de janeiro de 2022</li>
  </ul>`;
  const index = buildArchiveAssetIndex([]);
  const result = transformArchivedHtmlToNativeDocument({
    sourceKey: "wordpress:post:3",
    postId: 3,
    sourceUrl: "https://mmeditorial.com.br/fixture/",
    sourceRevision: "2020-01-01T00:00:00Z",
    html,
    assetIndex: index,
  });
  assert.equal(result.document.version, 2);
  const list = result.document.blocks.find(
    (b): b is Extract<(typeof result.document.blocks)[number], { type: "nested-unordered-list" }> =>
      b.type === "nested-unordered-list",
  );
  assert.ok(list);
  assert.equal(list.items.length, 3);
  assert.equal(list.items[1]!.children.length, 2);
});
