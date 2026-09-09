import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { parseFragment, type DefaultTreeAdapterTypes } from "parse5";
import type { EditorialDocument, EditorialBlock } from "../src/content/domain/document.ts";
import {
  EditorialDocumentRenderer,
  type UnavailableMediaContext,
} from "../src/rendering/editorial-document/EditorialDocumentRenderer.ts";
import { YouTubeEmbed } from "../src/rendering/editorial-document/YouTubeEmbed.ts";
import { validateEditorialRenderInput } from "../src/rendering/editorial-document/validate.ts";
import {
  inspectEditorialRendering,
  type EditorialMediaResolver,
} from "../src/rendering/editorial-document/media.ts";
import { rendererReviewDocument, reviewMedia, text } from "./fixtures/editorial-renderer.ts";

// Generic-renderer tests stay decoupled from review-only tooling: this mirrors
// the review-only originalSourceReviewResolver's behavior exactly, without
// importing it from src/presentation/article-review/**. This whole file only
// ever exercises version-1/legacy documents (see `documentOf`), so the native
// branch is unreachable here — it exists only to satisfy the resolver's
// widened (legacy | native) parameter type.
const passthroughResolver: EditorialMediaResolver = (reference) =>
  "originalUrl" in reference
    ? { src: reference.originalUrl, intrinsicDimensions: reference.sourceDimensions }
    : null;
const passthroughUnavailableMedia = (_context: UnavailableMediaContext) => null;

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
const contentText = (node: Node): string =>
  "value" in node
    ? node.value
    : "childNodes" in node
      ? node.childNodes.map(contentText).join("")
      : "";
const documentOf = (...blocks: EditorialBlock[]): EditorialDocument => ({ version: 1, blocks });
function render(
  input: unknown = rendererReviewDocument(),
  mediaResolver: EditorialMediaResolver = passthroughResolver,
  renderUnavailableMedia = passthroughUnavailableMedia,
) {
  const parsed = validateEditorialRenderInput(input);
  assert.equal(parsed.valid, true);
  if (!parsed.valid) throw new Error("Invalid test document");
  return renderToStaticMarkup(
    h(EditorialDocumentRenderer, {
      document: parsed.document,
      mediaResolver,
      renderUnavailableMedia,
    }),
  );
}

test("01 paragraph uses native p with escaped text", () => {
  const html = render(
    documentOf({ type: "paragraph", content: [text('<script>NOT_CODE</script> & "text"')] }),
  );
  assert.equal(all(html, "p").length, 1);
  assert.equal(contentText(all(html, "p")[0]!), '<script>NOT_CODE</script> & "text"');
  assert.equal(all(html, "script").length, 0);
});
test("02 H2–H6 preserve levels and wording", () => {
  const html = render();
  for (const level of [2, 3, 4, 5, 6])
    assert.equal(contentText(all(html, `h${level}`)[0]!), `Nível ${level}`);
});
test("03 no body H1, page metadata or article landmark is invented", () => {
  const html = render();
  for (const tag of ["h1", "article", "time", "header", "footer"])
    assert.equal(all(html, tag).length, 0);
});
test("04 strong uses strong, not a visual span", () =>
  assert.equal(contentText(all(render(), "strong")[0]!), "forte"));
test("05 emphasis uses em and line break uses br", () => {
  assert.equal(contentText(all(render(), "em")[0]!), "ênfase");
  assert.equal(all(render(), "br").length, 1);
});
test("06 safe internal/external anchors preserve href and readable labels", () => {
  const links = all(render(), "a");
  assert.equal(attr(links[0]!, "href"), "https://example.test/internal");
  assert.equal(attr(links[1]!, "href"), "https://external.example.test/story");
  assert.equal(contentText(links[1]!), "Referência externa");
});
test("07 mailto remains a usable native link", () =>
  assert.equal(attr(all(render(), "a")[2]!, "href"), "mailto:editor@example.test"));
test("08 links do not force new tabs or install navigation handlers", () => {
  for (const a of all(render(), "a")) {
    assert.equal(attr(a, "target"), undefined);
    assert.equal(attr(a, "onclick"), undefined);
    assert.equal(attr(a, "tabindex"), undefined);
  }
});
test("09 unordered list has native li preserving inline semantics", () => {
  const list = all(render(), "ul")[0]!;
  assert.equal(elements(list).filter((n) => n.tagName === "li").length, 2);
  assert.equal(elements(list).filter((n) => n.tagName === "strong").length, 1);
});
test("10 ordered list honors start including zero/negative values", () => {
  for (const start of [4, 0, -2]) {
    const html = render(
      documentOf({ type: "ordered-list", start, items: [[text("First")], [text("Second")]] }),
    );
    assert.equal(attr(all(html, "ol")[0]!, "start"), String(start));
    assert.equal(all(html, "li").length, 2);
  }
});
test("11 blockquote has real paragraphs without invented citation/author", () => {
  const quote = all(render(), "blockquote")[0]!;
  assert.equal(elements(quote).filter((e) => e.tagName === "p").length, 2);
  assert.equal(attr(quote, "cite"), undefined);
  assert.equal(contentText(quote), "Trecho citado.Segundo parágrafo.");
});
test("12 horizontal rule uses native hr", () => assert.equal(all(render(), "hr").length, 1));
test("13 source alt is used exactly, including escaping and spaces", () => {
  const alt = '  Editorial "description" <not markup>  ';
  const html = render(documentOf({ type: "image", media: reviewMedia({ alt }) }));
  assert.equal(attr(all(html, "img")[0]!, "alt"), alt);
});
test("14 missing alt withholds image; never substitutes caption/filename or decorative alt", () => {
  const doc = documentOf({
    type: "image",
    media: reviewMedia({ alt: null, caption: [text("Not alt")] }),
  });
  let calls = 0;
  const html = render(doc, () => {
    calls++;
    return null;
  });
  assert.equal(calls, 0);
  assert.equal(all(html, "img").length, 0);
  assert.equal(contentText(all(html, "figcaption")[0]!), "Not alt");
  assert.equal(inspectEditorialRendering(doc, passthroughResolver)[0]?.code, "IMAGE_ALT_MISSING");
});
test("15 figure caption retains inline semantics distinct from image alt", () => {
  const doc = documentOf({
    type: "image",
    media: reviewMedia({
      caption: [text("Caption "), { type: "strong", children: [text("only")] }],
    }),
  });
  const html = render(doc);
  assert.equal(all(html, "figure").length, 1);
  assert.equal(contentText(all(html, "figcaption")[0]!), "Caption only");
  assert.equal(attr(all(html, "img")[0]!, "alt"), "Descrição editorial fornecida");
  assert.equal(
    elements(all(html, "figcaption")[0]!).filter((n) => n.tagName === "strong").length,
    1,
  );
});
test("16 legacy 1x1 dimensions never become rendering dimensions", () => {
  const html = render(
    documentOf({ type: "image", media: reviewMedia({ sourceDimensions: null }) }),
  );
  const img = all(html, "img")[0]!;
  assert.equal(attr(img, "width"), undefined);
  assert.equal(attr(img, "height"), undefined);
});
test("17 source dimensions supply intrinsic size only through explicit resolver", () => {
  const img = all(render(documentOf({ type: "image", media: reviewMedia() })), "img")[0]!;
  assert.equal(attr(img, "width"), "1200");
  assert.equal(attr(img, "height"), "800");
});
test("18 legacy variants are not emitted as srcset or sizes", () => {
  const html = render();
  for (const img of all(html, "img")) {
    assert.equal(attr(img, "srcset"), undefined);
    assert.equal(attr(img, "sizes"), undefined);
  }
  assert.doesNotMatch(html, /resized\.jpg/);
});
test("19 linked image is inside native anchor, caption outside anchor", () => {
  const html = render(
    documentOf({
      type: "image",
      media: reviewMedia({
        link: "https://external.example.test/image",
        caption: [text("Caption")],
      }),
    }),
  );
  const a = all(html, "a")[0]!;
  assert.equal(attr(a, "href"), "https://external.example.test/image");
  assert.equal(elements(a).filter((n) => n.tagName === "img").length, 1);
  assert.equal(elements(a).filter((n) => n.tagName === "figcaption").length, 0);
});
test("20 YouTube resource constructs fixed privacy-conscious delivery URL", () => {
  const iframe = all(render(), "iframe")[0]!;
  assert.equal(attr(iframe, "src"), "https://www.youtube-nocookie.com/embed/AbCdEfGhI12");
  assert.equal(attr(iframe, "allow"), "fullscreen");
  assert.equal(attr(iframe, "loading"), "lazy");
  assert.equal(attr(iframe, "allowfullscreen"), "");
});
test("21 provenance URL/query cannot control embed delivery, even with bypassed caller types", () => {
  const embed = {
    type: "embed",
    provider: "youtube",
    resourceId: "AbCdEfGhI12",
    originalUrl: "javascript:bad",
  } as const;
  const html = renderToStaticMarkup(h(YouTubeEmbed, { embed }));
  assert.equal(
    attr(all(html, "iframe")[0]!, "src"),
    "https://www.youtube-nocookie.com/embed/AbCdEfGhI12",
  );
  assert.doesNotMatch(html, /javascript|autoplay|srcdoc/);
});
test("22 iframe has nonempty stable accessible title without inventing video title", () =>
  assert.equal(attr(all(render(), "iframe")[0]!, "title"), "Vídeo do YouTube (AbCdEfGhI12)"));

const rendererFiles = [
  "EditorialDocumentRenderer.ts",
  "YouTubeEmbed.ts",
  "media.ts",
  "validate.ts",
];
const implementation = () =>
  rendererFiles
    .map((name) =>
      readFileSync(new URL(`../src/rendering/editorial-document/${name}`, import.meta.url), "utf8"),
    )
    .join("\n");
test("23 no dangerouslySetInnerHTML implementation", () =>
  assert.doesNotMatch(implementation(), /dangerouslySetInnerHTML/));
test("24 no raw-source HTML renderer path or DOM escape hatches", () => {
  assert.doesNotMatch(
    implementation(),
    /innerHTML|outerHTML|insertAdjacentHTML|DOMParser|eval\s*\(/,
  );
  for (const input of [
    "<p>Raw</p>",
    { version: 1, blocks: [{ type: "html", html: "<p>Raw</p>" }] },
    { content: { rendered: "<p>Raw</p>" } },
  ]) {
    const result = validateEditorialRenderInput(input);
    assert.equal(result.valid, false);
    assert.equal("document" in result, false);
  }
});
test("25 renderer has no WordPress tooling/provider imports", () =>
  assert.doesNotMatch(
    implementation(),
    /wordpress-probe|src\/cms|providers\/|normalizeLegacyBody/,
  ));
test("26 renderer does not call publication policy or read environment/time", () =>
  assert.doesNotMatch(
    implementation(),
    /evaluatePublication|import\.meta|process\.env|Date\(|Math\.random|window\.|useLayoutEffect|fetch\(/,
  ));
test("27 all fixture blocks SSR render without network or DOM APIs", () => {
  const fetchMock = mock.method(globalThis, "fetch", () => {
    throw new Error("Unexpected network");
  });
  try {
    const element = h(EditorialDocumentRenderer, {
      document: rendererReviewDocument(),
      mediaResolver: passthroughResolver,
      renderUnavailableMedia: passthroughUnavailableMedia,
    });
    assert.equal(renderToString(element), renderToStaticMarkup(element));
    assert.equal(fetchMock.mock.callCount(), 0);
  } finally {
    fetchMock.mock.restore();
  }
});
test("28 same document and resolver produce deterministic markup without source mutation", () => {
  const doc = rendererReviewDocument(),
    before = structuredClone(doc);
  assert.equal(render(doc), render(doc));
  assert.deepEqual(doc, before);
});
test("29 validation rejects unknown/executable nodes, attributes and unsafe URLs", () => {
  const invalid: unknown[] = [
    { type: "script", content: "attack" },
    { type: "object", data: "https://example.test" },
    { type: "paragraph", onclick: "attack", content: [text("Visible")] },
    { type: "paragraph", content: [{ type: "text", text: "Visible", onerror: "attack" }] },
    {
      type: "paragraph",
      content: [{ type: "link", href: "javascript:alert(1)", children: [text("Visible")] }],
    },
    {
      type: "paragraph",
      content: [{ type: "link", href: "data:text/html,attack", children: [text("Visible")] }],
    },
    { type: "image", media: reviewMedia({ originalUrl: "javascript:attack" }) },
    { type: "image", media: reviewMedia({ link: "javascript:attack" }) },
    {
      type: "embed",
      provider: "other",
      resourceId: "AbCdEfGhI12",
      originalUrl: "https://example.test",
    },
    {
      type: "embed",
      provider: "youtube",
      resourceId: "AbCdEfGhI12",
      originalUrl: "https://evil.example.test/embed/AbCdEfGhI12",
    },
    {
      type: "embed",
      provider: "youtube",
      resourceId: "AbCdEfGhI12",
      originalUrl: "https://www.youtube.com/embed/AbCdEfGhI12",
      srcdoc: "<script>attack</script>",
    },
    { type: "heading", level: 1, content: [text("Invalid")] },
  ];
  for (const block of invalid) {
    const result = validateEditorialRenderInput({ version: 1, blocks: [block] });
    assert.equal(result.valid, false);
    assert.equal("document" in result, false);
  }
});
test("30 invalid document fails closed before render; direct unknown node is not silently repaired", () => {
  assert.equal(validateEditorialRenderInput(null).valid, false);
  const invalid = { version: 1, blocks: [{ type: "unknown" }] } as unknown as EditorialDocument;
  assert.equal(validateEditorialRenderInput(invalid).valid, false);
  assert.throws(
    () =>
      renderToStaticMarkup(
        h(EditorialDocumentRenderer, {
          document: invalid,
          mediaResolver: passthroughResolver,
          renderUnavailableMedia: passthroughUnavailableMedia,
        }),
      ),
    /Unsupported/,
  );
});
test("explicit empty alt stays empty with review diagnostic; linked empty alt is withheld", () => {
  const doc = documentOf({ type: "image", media: reviewMedia({ alt: "" }) });
  assert.equal(attr(all(render(doc), "img")[0]!, "alt"), "");
  assert.equal(inspectEditorialRendering(doc, passthroughResolver)[0]?.code, "IMAGE_ALT_EMPTY");
  const linked = documentOf({
    type: "image",
    media: reviewMedia({ alt: "", link: "https://example.test/image" }),
  });
  assert.equal(all(render(linked), "a").length, 0);
  assert.equal(all(render(linked), "img").length, 0);
  assert.equal(
    inspectEditorialRendering(linked, passthroughResolver)[0]?.code,
    "LINKED_IMAGE_ALT_EMPTY",
  );
});
test("whitespace-only alt is unresolved, not a fabricated description", () => {
  const doc = documentOf({ type: "image", media: reviewMedia({ alt: "   " }) });
  assert.equal(all(render(doc), "img").length, 0);
  assert.equal(inspectEditorialRendering(doc, passthroughResolver)[0]?.code, "IMAGE_ALT_MISSING");
});
test("replaceable resolver controls delivery only, never alt or caption", () => {
  const doc = documentOf({ type: "image", media: reviewMedia({ caption: [text("Caption")] }) });
  const resolver: EditorialMediaResolver = () => ({
    src: "https://delivery.example.test/asset",
    intrinsicDimensions: { width: 600, height: 400 },
  });
  const html = render(doc, resolver),
    img = all(html, "img")[0]!;
  assert.equal(attr(img, "src"), "https://delivery.example.test/asset");
  assert.equal(attr(img, "width"), "600");
  assert.equal(attr(img, "alt"), "Descrição editorial fornecida");
  assert.equal(contentText(all(html, "figcaption")[0]!), "Caption");
});
test("unsafe/invalid resolver descriptors cannot become browser resource URLs or dimensions", () => {
  const doc = documentOf({ type: "image", media: reviewMedia() });
  for (const result of [
    { src: "javascript:bad", intrinsicDimensions: null },
    { src: "data:image/svg+xml,attack", intrinsicDimensions: null },
    { src: "https://example.test/image", intrinsicDimensions: { width: -1, height: 2 } },
  ]) {
    const resolver: EditorialMediaResolver = () => result;
    assert.equal(all(render(doc, resolver), "img").length, 0);
    assert.equal(inspectEditorialRendering(doc, resolver).at(-1)?.code, "MEDIA_DESCRIPTOR_INVALID");
  }
});
test("resolver exceptions/unavailable media preserve surrounding prose and caption", () => {
  const doc = documentOf(
    { type: "paragraph", content: [text("Before")] },
    { type: "image", media: reviewMedia({ caption: [text("Caption")] }) },
    { type: "paragraph", content: [text("After")] },
  );
  for (const resolver of [
    () => null,
    () => {
      throw Error("Failure");
    },
  ]) {
    const html = render(doc, resolver);
    assert.equal(all(html, "img").length, 0);
    assert.match(html, /Before/);
    assert.match(html, /After/);
    assert.match(html, /Caption/);
    assert.equal(inspectEditorialRendering(doc, resolver)[0]?.code, "MEDIA_UNAVAILABLE");
  }
});
test("resolver extra executable properties are never spread into markup", () => {
  const resolver = () => ({
    src: "https://example.test/image",
    intrinsicDimensions: null,
    onerror: "ATTACK",
    style: "bad",
    srcSet: "ATTACK",
    alt: "Invented",
  });
  const html = render(documentOf({ type: "image", media: reviewMedia() }), resolver);
  assert.doesNotMatch(html, /ATTACK|Invented|style=/);
});
test("native focus/navigation semantics need no positive tabindex or invented ARIA roles", () => {
  for (const el of elements(dom(render()))) {
    assert.equal(attr(el, "tabindex"), undefined);
    assert.equal(attr(el, "role"), undefined);
    assert.equal(attr(el, "style"), undefined);
    assert.equal(attr(el, "id"), undefined);
  }
});
test("opt-in stylesheet covers native lists, visible focus and responsive media without page layout", () => {
  const css = readFileSync(
    new URL("../src/rendering/editorial-document/editorial-document.css", import.meta.url),
    "utf8",
  );
  for (const part of [
    "focus-visible",
    "list-style-type: disc",
    "list-style-type: decimal",
    "aspect-ratio: 16 / 9",
    "max-width: 100%",
    "height: auto",
    "--font-family-body",
  ])
    assert.ok(css.includes(part), part);
  assert.doesNotMatch(css, /position:\s*fixed|@import|animation:|transition:|outline:\s*(none|0)/);
});
