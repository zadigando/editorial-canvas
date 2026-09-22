import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { DOMParser } from "prosemirror-model";
import { EditorState, TextSelection } from "prosemirror-state";
import { toggleMark, setBlockType, wrapIn } from "prosemirror-commands";
import { wrapInList, splitListItem } from "prosemirror-schema-list";
import {
  bodySchema,
  toEditorDocument,
  fromEditorDocument,
  youtubeInput,
} from "../src/admin/body/document.ts";
import { cleanPastedHtml } from "../src/admin/body/paste.ts";
import {
  captionBreak,
  formatTextBlock,
  paragraphAfterDocument,
} from "../src/admin/body/commands.ts";
import { editorialDocumentSchema } from "../src/content/validation/document.ts";
import { authoringDocument, legacyDocument } from "./helpers/authoring-document.ts";

test("all canonical semantics round-trip exactly, including nested emphasis, H4–H6 and provenance", () => {
  for (const document of [authoringDocument, legacyDocument]) {
    const result = fromEditorDocument(toEditorDocument(document), document.version);
    assert.deepEqual(result, document);
    assert.deepEqual(editorialDocumentSchema.parse(result), document);
  }
});

test("changing one paragraph preserves all untouched blocks and native media exactly", () => {
  const state = EditorState.create({ doc: toEditorDocument(authoringDocument) });
  const next = state.apply(state.tr.insertText("Nova ", 1));
  const result = fromEditorDocument(next.doc, 2);
  assert.deepEqual(result.blocks.slice(1), authoringDocument.blocks.slice(1));
  assert.match(next.doc.textContent, /Nova Abertura/);
  editorialDocumentSchema.parse(result);
});

test("formatting and list keyboard commands produce valid canonical article blocks", () => {
  let state = EditorState.create({
    schema: bodySchema,
    doc: bodySchema.node(
      "doc",
      null,
      bodySchema.node("paragraph", null, bodySchema.text("Texto editorial")),
    ),
  });
  const dispatch = (tr: Parameters<typeof state.apply>[0]) => {
    state = state.apply(tr);
  };
  dispatch(state.tr.setSelection(TextSelection.create(state.doc, 1, 6)));
  assert.ok(toggleMark(bodySchema.marks["strong"]!)(state, dispatch));
  assert.ok(toggleMark(bodySchema.marks["em"]!)(state, dispatch));
  assert.ok(setBlockType(bodySchema.nodes["heading"]!, { level: 3 })(state, dispatch));
  let result = editorialDocumentSchema.parse(fromEditorDocument(state.doc, 2));
  assert.equal(result.blocks[0]?.type, "heading");
  assert.match(JSON.stringify(result), /"strong"/);
  assert.match(JSON.stringify(result), /"emphasis"/);
  assert.ok(setBlockType(bodySchema.nodes["paragraph"]!)(state, dispatch));
  assert.ok(wrapInList(bodySchema.nodes["bullet_list"]!)(state, dispatch));
  dispatch(state.tr.setSelection(TextSelection.create(state.doc, 8)));
  assert.ok(splitListItem(bodySchema.nodes["list_item"]!)(state, dispatch));
  result = editorialDocumentSchema.parse(fromEditorDocument(state.doc, 2));
  assert.equal(result.blocks[0]?.type, "unordered-list");
  if (result.blocks[0]?.type === "unordered-list") assert.equal(result.blocks[0].items.length, 2);
  state = EditorState.create({
    doc: bodySchema.node(
      "doc",
      null,
      bodySchema.node("paragraph", null, bodySchema.text("Citação")),
    ),
  });
  assert.ok(wrapIn(bodySchema.nodes["blockquote"]!)(state, dispatch));
  assert.equal(fromEditorDocument(state.doc, 2).blocks[0]?.type, "blockquote");
});

test("caption/alt edits preserve the media family, source identity and all imported evidence", () => {
  for (const source of [authoringDocument, legacyDocument]) {
    const doc = toEditorDocument(source);
    let position = 0;
    doc.forEach((node, pos) => {
      if (node.type.name === "image") position = pos;
    });
    const state = EditorState.create({ doc });
    const node = doc.nodeAt(position)!;
    const tr = state.tr.setNodeMarkup(position, undefined, {
      ...node.attrs,
      media: { ...node.attrs["media"], alt: "Nova descrição" },
    });
    tr.insertText("Nova legenda: ", position + 1);
    const result = fromEditorDocument(state.apply(tr).doc, source.version);
    const image = result.blocks.find((block) => block.type === "image")!;
    const original = source.blocks.find((block) => block.type === "image")!;
    assert.equal(image.media.alt, "Nova descrição");
    const { alt: _alt, caption: _caption, ...evidence } = image.media;
    const { alt: _oldAlt, caption: _oldCaption, ...oldEvidence } = original.media;
    assert.deepEqual(evidence, oldEvidence);
    editorialDocumentSchema.parse(result);
  }
});

test("a safe clickable-image link survives authoring/document conversion, validates, and can be cleared again", () => {
  for (const source of [authoringDocument, legacyDocument]) {
    const doc = toEditorDocument(source);
    let position = 0;
    doc.forEach((node, pos) => {
      if (node.type.name === "image") position = pos;
    });
    const state = EditorState.create({ doc });
    const node = doc.nodeAt(position)!;
    // Add a safe link — same shape BodyEditor's dialog would produce.
    const linked = state.apply(
      state.tr.setNodeMarkup(position, undefined, {
        ...node.attrs,
        media: { ...node.attrs["media"], link: "https://example.test/saiba-mais" },
      }),
    );
    const withLink = fromEditorDocument(linked.doc, source.version);
    const linkedImage = withLink.blocks.find((block) => block.type === "image")!;
    assert.equal(linkedImage.media.link, "https://example.test/saiba-mais");
    editorialDocumentSchema.parse(withLink);
    // All other identity/evidence fields stay exactly as they were.
    const original = source.blocks.find((block) => block.type === "image")!;
    const { alt: _alt, caption: _caption, link: _link, ...evidence } = linkedImage.media;
    const { alt: _oldAlt, caption: _oldCaption, link: _oldLink, ...oldEvidence } = original.media;
    assert.deepEqual(evidence, oldEvidence);
    // Clearing the link removes media.link entirely (not merely sets it empty).
    const clearedNode = linked.doc.nodeAt(position)!;
    const { link: _removed, ...mediaWithoutLink } = clearedNode.attrs["media"];
    const cleared = linked.apply(
      linked.tr.setNodeMarkup(position, undefined, {
        ...clearedNode.attrs,
        media: mediaWithoutLink,
      }),
    );
    const withoutLink = fromEditorDocument(cleared.doc, source.version);
    const unlinkedImage = withoutLink.blocks.find((block) => block.type === "image")!;
    assert.ok(!("link" in unlinkedImage.media) || unlinkedImage.media.link === undefined);
    editorialDocumentSchema.parse(withoutLink);
  }
});

test("removing an image block deletes only that block — no adjacent text/captions lost, works first/last/only/mid-body", () => {
  const paragraph = (text: string) => bodySchema.node("paragraph", null, bodySchema.text(text));
  const imageNode = () =>
    bodySchema.node("image", {
      media: {
        role: "body",
        source: "native",
        mediaId: "removable",
        alt: "Imagem removível",
        caption: [],
        sourceDimensions: { width: 10, height: 10 },
      },
    });

  function removeFirstImage(doc: ReturnType<typeof bodySchema.node>) {
    let state = EditorState.create({ doc });
    let position: number | null = null;
    state.doc.forEach((node, pos) => {
      if (position === null && node.type.name === "image") position = pos;
    });
    const node = state.doc.nodeAt(position!)!;
    state = state.apply(state.tr.delete(position!, position! + node.nodeSize));
    return fromEditorDocument(state.doc, 2);
  }

  // Only block in the document — becomes a genuinely empty document, not a
  // fake paragraph (see fromEditorDocument's own "pristine" comment).
  assert.deepEqual(removeFirstImage(bodySchema.node("doc", null, [imageNode()])), {
    version: 2,
    blocks: [],
  });

  // Between two paragraphs — both survive untouched, no blank block left behind.
  const between = removeFirstImage(
    bodySchema.node("doc", null, [paragraph("Antes"), imageNode(), paragraph("Depois")]),
  );
  assert.deepEqual(
    between.blocks.map((block) => block.type),
    ["paragraph", "paragraph"],
  );
  editorialDocumentSchema.parse(between);

  // First position in the body.
  const first = removeFirstImage(bodySchema.node("doc", null, [imageNode(), paragraph("Depois")]));
  assert.deepEqual(
    first.blocks.map((block) => block.type),
    ["paragraph"],
  );

  // Last position in the body.
  const last = removeFirstImage(bodySchema.node("doc", null, [paragraph("Antes"), imageNode()]));
  assert.deepEqual(
    last.blocks.map((block) => block.type),
    ["paragraph"],
  );
});

test("Word/Docs paste preserves supported meaning and removes fonts, colors, unsafe links and active HTML", () => {
  const dom = new JSDOM();
  const document = dom.window.document;
  const cleaned = cleanPastedHtml(
    '<h2 style="color:red">Título</h2><p style="font-family:Other"><span style="font-weight:700;font-style:italic">Texto</span> <a href="https://example.test">Fonte</a><a href="javascript:alert(1)">Perigoso</a></p><ul><li>Um</li><li>Dois</li></ul><script>alert(1)</script>',
    document,
  );
  assert.ok(cleaned.simplified);
  assert.doesNotMatch(cleaned.html, /style=|font-family|javascript:|<script/);
  const container = document.createElement("div");
  container.innerHTML = cleaned.html;
  const result = editorialDocumentSchema.parse(
    fromEditorDocument(DOMParser.fromSchema(bodySchema).parse(container), 2),
  );
  assert.deepEqual(
    result.blocks.map((block) => block.type),
    ["heading", "paragraph", "unordered-list"],
  );
  assert.match(JSON.stringify(result), /"strong"/);
  assert.match(JSON.stringify(result), /"emphasis"/);
  assert.match(JSON.stringify(result), /Perigoso/);
  assert.match(JSON.stringify(result), /https:\/\/example.test/);
  dom.window.close();
});

test("unsupported paste layouts retain their text and disclose media/structural simplification", () => {
  const dom = new JSDOM();
  const cleaned = cleanPastedHtml(
    '<table><tr><td>Célula A</td><td>Célula B</td></tr></table><ul><li>Pai<ul><li>Filho</li></ul></li><li>Irmão</li></ul><img src="https://remote.test/photo.jpg" alt="Descrição original"><p><u>Sublinhado</u></p>',
    dom.window.document,
  );
  assert.ok(cleaned.simplified);
  const container = dom.window.document.createElement("div");
  container.innerHTML = cleaned.html;
  const parsed = DOMParser.fromSchema(bodySchema).parse(container);
  for (const text of [
    "Célula A",
    "Célula B",
    "Pai",
    "Filho",
    "Irmão",
    "Descrição original",
    "Sublinhado",
  ])
    assert.ok(parsed.textContent.includes(text));
  const result = editorialDocumentSchema.parse(fromEditorDocument(parsed, 2));
  assert.ok(result.blocks.every((block) => block.type !== "image"));
  assert.doesNotMatch(JSON.stringify(result), /remote.test/);
  dom.window.close();
});

test("empty documents and paragraph breaks save safely; unknown blocks fail instead of disappearing", () => {
  assert.deepEqual(fromEditorDocument(toEditorDocument({ version: 2, blocks: [] }), 2), {
    version: 2,
    blocks: [],
  });
  const doc = bodySchema.node("doc", null, [
    bodySchema.node("paragraph"),
    bodySchema.node("paragraph", null, bodySchema.text("Depois")),
  ]);
  assert.equal(editorialDocumentSchema.parse(fromEditorDocument(doc, 2)).blocks.length, 2);
  assert.throws(() =>
    toEditorDocument({ version: 2, blocks: [{ type: "future-block" }] } as never),
  );
});

test("YouTube authoring accepts normal watch/share links but persists only supported canonical embeds", () => {
  for (const url of [
    "https://youtu.be/Abcdef12345",
    "https://www.youtube.com/watch?v=Abcdef12345",
    "https://www.youtube.com/embed/Abcdef12345",
  ]) {
    const embed = youtubeInput(url);
    assert.ok(embed);
    editorialDocumentSchema.parse({
      version: 2,
      blocks: [{ type: "embed", provider: "youtube", ...embed }],
    });
  }
  for (const url of [
    "http://youtu.be/Abcdef12345",
    "https://youtube.com.evil.test/watch?v=Abcdef12345",
    "javascript:alert(1)",
  ])
    assert.equal(youtubeInput(url), null);
});

test("YouTube shorts and /live/<id> links normalize to the same canonical embed representation as watch/embed", () => {
  for (const url of [
    "https://www.youtube.com/shorts/Abcdef12345",
    "https://www.youtube.com/live/Abcdef12345",
    "https://www.youtube.com/live/Abcdef12345/",
  ]) {
    const embed = youtubeInput(url);
    assert.deepEqual(embed, {
      resourceId: "Abcdef12345",
      originalUrl: "https://www.youtube.com/embed/Abcdef12345",
    });
    editorialDocumentSchema.parse({
      version: 2,
      blocks: [{ type: "embed", provider: "youtube", ...embed }],
    });
  }
  // Malformed live URL: wrong-length/missing resource id.
  for (const url of [
    "https://www.youtube.com/live/tooshort",
    "https://www.youtube.com/live/",
    "https://www.youtube.com/live",
  ])
    assert.equal(youtubeInput(url), null);
  // Wrong host: a valid-looking /live/<id> path on a non-YouTube host.
  for (const url of [
    "https://vimeo.com/live/Abcdef12345",
    "https://www.youtube.com.evil.test/live/Abcdef12345",
  ])
    assert.equal(youtubeInput(url), null);
});

test("caption Enter cannot split an image and block formatting cannot discard its reference", () => {
  let state = EditorState.create({ doc: toEditorDocument(legacyDocument) });
  const dispatch = (tr: Parameters<typeof state.apply>[0]) => {
    state = state.apply(tr);
  };
  dispatch(state.tr.setSelection(TextSelection.create(state.doc, 4)));
  assert.equal(formatTextBlock(2)(state, dispatch), false);
  assert.equal(captionBreak(state, dispatch), true);
  const document = editorialDocumentSchema.parse(fromEditorDocument(state.doc, 1));
  assert.equal(document.blocks.filter((block) => block.type === "image").length, 1);
  const first = document.blocks[0]!;
  assert.equal(first.type, "image");
  if (first.type === "image") {
    assert.ok(first.media.caption.some((node) => node.type === "line-break"));
    assert.deepEqual(
      first.media.sourceDimensions,
      legacyDocument.blocks[0]?.type === "image"
        ? legacyDocument.blocks[0].media.sourceDimensions
        : undefined,
    );
  }
  assert.ok(paragraphAfterDocument(state, dispatch));
  assert.equal(state.selection.$from.parent.type.name, "paragraph");
  assert.equal(state.selection.$from.parentOffset, 0);
});
