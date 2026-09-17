import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import { isDocumentLinkUrl, isDocumentTelUrl } from "../src/content/domain/document-urls.ts";
import { editorialDocumentSchema } from "../src/content/validation/document.ts";
import { toEditorDocument, fromEditorDocument } from "../src/admin/body/document.ts";
import type { EditorialDocument } from "../src/content/domain/document.ts";
import { EditorialDocumentRenderer } from "../src/rendering/editorial-document/EditorialDocumentRenderer.ts";

type Element = DefaultTreeAdapterTypes.Element;
type Node = DefaultTreeAdapterTypes.Node;
function elements(node: Node): Element[] {
  return [
    ...("tagName" in node ? [node] : []),
    ...("childNodes" in node ? node.childNodes.flatMap(elements) : []),
  ];
}
const attr = (node: Element, name: string) => node.attrs.find((a) => a.name === name)?.value;
const all = (html: string, tag: string) =>
  elements(parseFragment(html)).filter((e) => e.tagName === tag);

test("01 canonical tel policy accepts normalized E.164-shaped hrefs", () => {
  for (const href of [
    "tel:+5511900000000",
    "tel:+5521900001111",
    "tel:+5531900002222",
    "tel:+1234567890123",
    "tel:+15555555555",
  ]) {
    assert.equal(isDocumentTelUrl(href), true, href);
    assert.equal(isDocumentLinkUrl(href), true, href);
  }
});

test("02 canonical tel policy rejects malformed/noncanonical forms", () => {
  for (const href of [
    "tel:",
    "tel:5511900000000",
    "tel:+55 11 90000-0000",
    "tel:+55-11-90000-0000",
    "tel:+5511900000000?foo=bar",
    "tel:+5511900000000#x",
    "tel:+5511900000000;ext=123",
    "tel:%2B5511900000000",
    "tel:+000000",
    "tel:+1234567890123456", // 16 digits: exceeds E.164 max
    "javascript:alert(1)",
    "data:text/html,attack",
  ]) {
    assert.equal(isDocumentTelUrl(href), false, href);
    assert.equal(isDocumentLinkUrl(href), false, href);
  }
});

test("03 canonical EditorialDocument validation accepts tel links and rejects malformed ones", () => {
  const validDoc = {
    version: 1,
    blocks: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Tel: " },
          {
            type: "link",
            href: "tel:+5511900000000",
            children: [{ type: "text", text: "+55 11 90000-0000" }],
          },
        ],
      },
    ],
  };
  assert.equal(editorialDocumentSchema.safeParse(validDoc).success, true);
  const invalidDoc = {
    version: 1,
    blocks: [
      {
        type: "paragraph",
        content: [
          {
            type: "link",
            href: "tel:+55 11 90000-0000",
            children: [{ type: "text", text: "+55 11 90000-0000" }],
          },
        ],
      },
    ],
  };
  assert.equal(editorialDocumentSchema.safeParse(invalidDoc).success, false);
});

test("04 editor/canonical round-trip preserves a tel link exactly like an existing mailto link", () => {
  const document: EditorialDocument = {
    version: 1,
    blocks: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Tel: " },
          {
            type: "link",
            href: "tel:+5511900000000",
            children: [{ type: "text", text: "+55 11 90000-0000" }],
          },
        ],
      },
    ],
  };
  const editorNode = toEditorDocument(document);
  const roundTripped = fromEditorDocument(editorNode, 1);
  assert.deepEqual(roundTripped, document);
});

test('05 renderer emits a plain <a href="tel:..."> using existing link presentation', () => {
  const document: EditorialDocument = {
    version: 1,
    blocks: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Tel: " },
          {
            type: "link",
            href: "tel:+5511900000000",
            children: [{ type: "text", text: "+55 11 90000-0000" }],
          },
        ],
      },
    ],
  };
  const html = renderToStaticMarkup(
    h(EditorialDocumentRenderer, {
      document,
      mediaResolver: () => null,
      renderUnavailableMedia: () => null,
    }),
  );
  const links = all(html, "a");
  assert.equal(links.length, 1);
  assert.equal(attr(links[0]!, "href"), "tel:+5511900000000");
  assert.equal(attr(links[0]!, "target"), undefined);
  assert.equal(attr(links[0]!, "onclick"), undefined);
  assert.match(html, />\+55 11 90000-0000<\/a>/);
});

test("09 existing mailto links are unaffected by the new tel policy", () => {
  assert.equal(isDocumentLinkUrl("mailto:press@example.test"), true);
  assert.equal(isDocumentLinkUrl("mailto:press@example.test?body=x"), false);
});
