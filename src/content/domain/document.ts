/** Data only. No HTML escape hatch, renderer, environment flags or publication grants. */
export type EditorialInline =
  | { type: "text"; text: string }
  | { type: "strong" | "emphasis"; children: EditorialInline[] }
  | { type: "link"; href: string; children: EditorialInline[] }
  | { type: "line-break" };

export type EditorialMediaReference = {
  role: "body";
  /** Null until source identity is supported. URL alone is not an invented asset ID. */
  logicalId: string | null;
  originalUrl: string;
  link?: string | undefined;
  alt: string | null;
  caption: EditorialInline[];
  sourceDimensions: { width: number; height: number } | null;
  legacy: {
    wordpressId: number | null;
    stagedMediaKey: string | null;
    /** Evidence, never a layout constraint. */
    htmlDimensions: { width: number | null; height: number | null };
    variants: { url: string; width?: number | undefined; height?: number | undefined }[];
  };
};
export type EditorialParagraph = { type: "paragraph"; content: EditorialInline[] };
export type EditorialBlock =
  | EditorialParagraph
  | { type: "heading"; level: 2 | 3 | 4 | 5 | 6; content: EditorialInline[] }
  | { type: "unordered-list"; items: EditorialInline[][] }
  | { type: "ordered-list"; start: number; items: EditorialInline[][] }
  | { type: "blockquote"; paragraphs: EditorialInline[][] }
  | { type: "image"; media: EditorialMediaReference }
  | { type: "embed"; provider: "youtube"; resourceId: string; originalUrl: string }
  | { type: "horizontal-rule" };
export type EditorialDocument = { version: 1; blocks: EditorialBlock[] };
