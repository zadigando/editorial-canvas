import type {
  EditorialDocument,
  EditorialMediaReference,
} from "../../src/content/domain/document.ts";

export const authoringDocument: EditorialDocument = {
  version: 2,
  blocks: [
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Abertura " },
        {
          type: "emphasis",
          children: [{ type: "strong", children: [{ type: "text", text: "com ênfase" }] }],
        },
        { type: "line-break" },
        {
          type: "link",
          href: "https://example.test/pauta",
          children: [{ type: "text", text: "Fonte" }],
        },
      ],
    },
    { type: "heading", level: 2, content: [{ type: "text", text: "Subtítulo" }] },
    { type: "heading", level: 3, content: [{ type: "text", text: "Detalhe" }] },
    { type: "heading", level: 6, content: [{ type: "text", text: "Título importado" }] },
    {
      type: "unordered-list",
      items: [[{ type: "text", text: "Primeiro item" }], [{ type: "text", text: "Segundo item" }]],
    },
    {
      type: "ordered-list",
      start: 4,
      items: [[{ type: "strong", children: [{ type: "text", text: "Item numerado" }] }]],
    },
    {
      type: "blockquote",
      paragraphs: [[{ type: "text", text: "Citação" }], [{ type: "text", text: "Continuação" }]],
    },
    { type: "horizontal-rule" },
    {
      type: "embed",
      provider: "youtube",
      resourceId: "Abcdef12345",
      originalUrl: "https://www.youtube.com/embed/Abcdef12345",
    },
    {
      type: "image",
      media: {
        role: "body",
        source: "native",
        mediaId: "managed-existing",
        alt: "Equipe em entrevista",
        caption: [{ type: "emphasis", children: [{ type: "text", text: "Legenda contextual" }] }],
        sourceDimensions: { width: 800, height: 600 },
      },
    },
  ],
};
export const legacyMedia: EditorialMediaReference = {
  role: "body",
  logicalId: null,
  originalUrl: "https://example.test/original.jpg",
  alt: null,
  caption: [{ type: "text", text: "Legenda importada" }],
  sourceDimensions: null,
  legacy: {
    wordpressId: 42,
    stagedMediaKey: null,
    htmlDimensions: { width: 700, height: null },
    variants: [{ url: "https://example.test/small.jpg", width: 320 }],
  },
};
export const legacyDocument: EditorialDocument = {
  version: 1,
  blocks: [
    { type: "image", media: legacyMedia },
    { type: "heading", level: 5, content: [{ type: "text", text: "Legado" }] },
  ],
};
