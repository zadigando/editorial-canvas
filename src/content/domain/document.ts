/** Data only. No HTML escape hatch, renderer, environment flags or publication grants. */
export type EditorialInline =
  | { type: "text"; text: string }
  | { type: "strong" | "emphasis"; children: EditorialInline[] }
  | { type: "link"; href: string; children: EditorialInline[] }
  | { type: "line-break" };

/**
 * LEGACY/IMPORTED MEDIA (document version 1). Identity is WordPress migration
 * provenance: `logicalId` stays null until a source has been staged/matched,
 * and is never invented from the URL alone. Untouched by native media support —
 * every existing document/revision/fingerprint built on this shape keeps
 * parsing, validating and hashing exactly as before.
 */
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
/**
 * NATIVE/MANAGED MEDIA (document version 2 only). Introduced so a future
 * MM-authored image can exist without fabricating WordPress migration
 * provenance (`wordpressId`/`stagedMediaKey`) it never had. `mediaId` is a
 * distinct field from legacy `logicalId` on purpose: `logicalId` specifically
 * means "this legacy asset's identity has been resolved through WP staging"
 * (nullable, sometimes still pending); `mediaId` means "this is the asset's
 * own intrinsic identity" (always present — native media is never mid-import).
 * Contextual alt/caption/link/sourceDimensions are the exact same fields
 * legacy media already uses, not reinvented, so no metadata is duplicated
 * per-usage — only the identity/provenance half of the shape differs.
 * Resolution is identical in principle to legacy media: a stable identity
 * handed to the same trusted `EditorialMediaResolver`, never a URL the
 * document itself asserts.
 */
export type NativeEditorialMediaReference = {
  role: "body";
  source: "native";
  mediaId: string;
  link?: string | undefined;
  alt: string | null;
  caption: EditorialInline[];
  sourceDimensions: { width: number; height: number } | null;
};
/** Either family of media reference — the shape a resolver/renderer must accept. */
export type AnyEditorialMediaReference = EditorialMediaReference | NativeEditorialMediaReference;

export type EditorialParagraph = { type: "paragraph"; content: EditorialInline[] };
/** Every block type except "image" — identical across document versions. */
type EditorialNonImageBlock =
  | EditorialParagraph
  | { type: "heading"; level: 2 | 3 | 4 | 5 | 6; content: EditorialInline[] }
  | { type: "unordered-list"; items: EditorialInline[][] }
  | { type: "ordered-list"; start: number; items: EditorialInline[][] }
  | { type: "blockquote"; paragraphs: EditorialInline[][] }
  | { type: "embed"; provider: "youtube"; resourceId: string; originalUrl: string }
  | { type: "horizontal-rule" };
export type EditorialBlock =
  EditorialNonImageBlock | { type: "image"; media: EditorialMediaReference };
/** Document version 2's block union — same as v1 except native-only image media. */
export type EditorialBlockV2 =
  EditorialNonImageBlock | { type: "image"; media: NativeEditorialMediaReference };
export type AnyEditorialBlock = EditorialBlock | EditorialBlockV2;

/**
 * `version` is the deliberate seam for evolving this contract: v1 is exactly
 * what every existing imported document/revision/fingerprint already is, kept
 * byte/semantic identical. v2 exists so native media can be expressed without
 * either fabricating WordPress provenance or mutating v1's normalization.
 * Existing content is never mass-converted to v2 — it stays v1 permanently.
 */
export type EditorialDocument =
  { version: 1; blocks: EditorialBlock[] } | { version: 2; blocks: EditorialBlockV2[] };
