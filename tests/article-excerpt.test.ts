import assert from "node:assert/strict";
import { test } from "node:test";
import { deriveArticleSeoExcerpt } from "../src/content/article-excerpt.ts";
import type { EditorialBlock, EditorialDocument } from "../src/content/domain/document.ts";

const title = "Título de teste sintético";

function doc(blocks: EditorialBlock[]): EditorialDocument {
  return { version: 1, blocks };
}

test("non-empty summary is used verbatim, only trimmed", () => {
  const document = doc([
    { type: "paragraph", content: [{ type: "text", text: "Corpo irrelevante aqui." }] },
  ]);
  assert.equal(
    deriveArticleSeoExcerpt({ summary: "  Resumo editorial verificado.  ", document, title }),
    "Resumo editorial verificado.",
  );
});

test("empty or whitespace-only summary derives excerpt from canonical body text", () => {
  const document = doc([
    { type: "paragraph", content: [{ type: "text", text: "Primeiro parágrafo do corpo." }] },
  ]);
  for (const summary of ["", "   ", null, undefined])
    assert.equal(
      deriveArticleSeoExcerpt({ summary, document, title }),
      "Primeiro parágrafo do corpo.",
    );
});

test("derived excerpt reads headings, lists and blockquotes, joined in document order", () => {
  const document = doc([
    { type: "heading", level: 2, content: [{ type: "text", text: "Título de seção" }] },
    {
      type: "unordered-list",
      items: [[{ type: "text", text: "Item um" }], [{ type: "text", text: "Item dois" }]],
    },
    { type: "blockquote", paragraphs: [[{ type: "text", text: "Citação relevante" }]] },
  ]);
  assert.equal(
    deriveArticleSeoExcerpt({ summary: undefined, document, title }),
    "Título de seção Item um Item dois Citação relevante",
  );
});

test("derived excerpt resolves nested strong/emphasis/link text and normalizes line breaks/whitespace", () => {
  const document = doc([
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Texto  com   " },
        { type: "strong", children: [{ type: "text", text: "ênfase" }] },
        { type: "line-break" },
        {
          type: "link",
          href: "https://example.test/x",
          children: [{ type: "text", text: "e um link" }],
        },
      ],
    },
  ]);
  assert.equal(
    deriveArticleSeoExcerpt({ summary: undefined, document, title }),
    "Texto com ênfase e um link",
  );
});

test("derived excerpt never contains synthetic image/video labels or media URLs", () => {
  const document = doc([
    {
      type: "image",
      media: {
        role: "body",
        logicalId: null,
        originalUrl: "https://example.test/photo.jpg",
        alt: "Descrição da imagem",
        caption: [{ type: "text", text: "Legenda da imagem" }],
        sourceDimensions: null,
        legacy: {
          wordpressId: null,
          stagedMediaKey: null,
          htmlDimensions: { width: null, height: null },
          variants: [],
        },
      },
    },
    {
      type: "embed",
      provider: "youtube",
      resourceId: "abc123abc12",
      originalUrl: "https://youtu.be/abc123abc12",
    },
    { type: "paragraph", content: [{ type: "text", text: "Texto real do corpo." }] },
  ]);
  const excerpt = deriveArticleSeoExcerpt({ summary: undefined, document, title });
  assert.equal(excerpt, "Texto real do corpo.");
  assert.doesNotMatch(excerpt, /\[Imagem|\[YouTube|youtu\.be|example\.test/);
});

test("title is the final fallback when no usable textual body content exists", () => {
  const document = doc([
    {
      type: "image",
      media: {
        role: "body",
        logicalId: null,
        originalUrl: "https://example.test/photo.jpg",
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
    },
    { type: "horizontal-rule" },
  ]);
  assert.equal(deriveArticleSeoExcerpt({ summary: undefined, document, title }), title);
});

test("derived excerpt is bounded to a meta-description length, preserving whole words", () => {
  const longText = Array.from({ length: 40 }, (_, i) => `palavra${i}`).join(" ");
  const document = doc([{ type: "paragraph", content: [{ type: "text", text: longText }] }]);
  const excerpt = deriveArticleSeoExcerpt({ summary: undefined, document, title });
  assert.ok(excerpt.length <= 161, excerpt);
  assert.ok(excerpt.endsWith("…"));
  assert.ok(!excerpt.slice(0, -1).endsWith(" "));
  assert.ok(longText.startsWith(excerpt.slice(0, -1)));
});

test("derived excerpt is deterministic across repeated calls", () => {
  const document = doc([
    { type: "paragraph", content: [{ type: "text", text: "Corpo estável e determinístico." }] },
  ]);
  const input = { summary: undefined, document, title };
  assert.equal(deriveArticleSeoExcerpt(input), deriveArticleSeoExcerpt(input));
});
