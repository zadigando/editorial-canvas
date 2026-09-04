import type {
  EditorialDocument,
  EditorialInline,
  EditorialMediaReference,
} from "../../src/content/domain/document.ts";

/** Small synthetic shapes only. No MM articles, publication flags or application fixtures. */
export const text = (value: string): EditorialInline => ({ type: "text", text: value });
export const reviewMedia = (
  overrides: Partial<EditorialMediaReference> = {},
): EditorialMediaReference => ({
  role: "body",
  logicalId: "test-media-1",
  originalUrl: "https://images.example.test/original.jpg",
  alt: "Descrição editorial fornecida",
  caption: [],
  sourceDimensions: { width: 1200, height: 800 },
  legacy: {
    wordpressId: 1,
    stagedMediaKey: "https://source.example.test/|media|1",
    htmlDimensions: { width: 1, height: 1 },
    variants: [{ url: "https://images.example.test/resized.jpg", width: 300, height: 200 }],
  },
  ...overrides,
});
export function rendererReviewDocument(): EditorialDocument {
  return {
    version: 1,
    blocks: [
      {
        type: "paragraph",
        content: [
          text("Texto "),
          { type: "strong", children: [text("forte")] },
          text(" e "),
          { type: "emphasis", children: [text("ênfase")] },
          { type: "line-break" },
          {
            type: "link",
            href: "https://example.test/internal",
            children: [text("Referência interna")],
          },
          text(" "),
          {
            type: "link",
            href: "https://external.example.test/story",
            children: [text("Referência externa")],
          },
          text(" "),
          {
            type: "link",
            href: "mailto:editor@example.test",
            children: [text("Contato editorial")],
          },
        ],
      },
      ...([2, 3, 4, 5, 6] as const).map((level) => ({
        type: "heading" as const,
        level,
        content: [text(`Nível ${level}`)],
      })),
      {
        type: "unordered-list",
        items: [[text("Item "), { type: "strong", children: [text("um")] }], [text("Item dois")]],
      },
      { type: "ordered-list", start: 4, items: [[text("Quarto")], [text("Quinto")]] },
      { type: "blockquote", paragraphs: [[text("Trecho citado.")], [text("Segundo parágrafo.")]] },
      { type: "horizontal-rule" },
      { type: "image", media: reviewMedia() },
      {
        type: "image",
        media: reviewMedia({
          caption: [text("Legenda "), { type: "emphasis", children: [text("independente")] }],
        }),
      },
      { type: "image", media: reviewMedia({ link: "https://external.example.test/image" }) },
      {
        type: "image",
        media: reviewMedia({ alt: null, caption: [text("Legenda preservada sem inventar alt.")] }),
      },
      { type: "image", media: reviewMedia({ alt: "" }) },
      {
        type: "embed",
        provider: "youtube",
        resourceId: "AbCdEfGhI12",
        originalUrl: "https://www.youtube.com/embed/AbCdEfGhI12?autoplay=1",
      },
    ],
  };
}
