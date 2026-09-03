import { z } from "zod";
import type { Article } from "../../src/content/domain/archive.ts";

export type DiagnosticCode =
  | "SOURCE_FETCH"
  | "SOURCE_SHAPE"
  | "SOURCE_DATE"
  | "TITLE_NORMALIZATION"
  | "BODY_UNSUPPORTED"
  | "BODY_ARTIFACT"
  | "BODY_LEGACY_SIZING"
  | "MEDIA_MISSING"
  | "MEDIA_ALT_MISSING"
  | "MEDIA_HTTP"
  | "MEDIA_INLINE"
  | "MEDIA_VARIANTS"
  | "MEDIA_METADATA_INVALID"
  | "TAXONOMY_UNMAPPED"
  | "ARTICLE_KIND_UNRESOLVED"
  | "ORGANIZATION_MAPPING_UNREVIEWED"
  | "URL_COLLISION"
  | "URL_INVALID"
  | "DUPLICATE_SLUG_CANDIDATE"
  | "DUPLICATE_TITLE_CANDIDATE"
  | "INVALID_DOMAIN_CANDIDATE"
  | "PROBE_LIMIT";
export type Diagnostic = {
  code: DiagnosticCode;
  postId: number;
  sourceUrl: string;
  severity: "info" | "warning" | "error";
  field: string;
  message: string;
};
export type Classification =
  | { status: "confirmed" | "proposed"; kind: Article["kind"]; basis: string }
  | { status: "unresolved"; basis: string };
export type SampleEntry = {
  id: number;
  url: string;
  reason: string;
  classification: Classification;
};

const rendered = z.object({ rendered: z.string() });
const wpId = z.number().int().nonnegative().safe();
/** Only this subset crosses into staging; unknown REST fields stay in the raw envelope. */
export const postSchema = z.object({
  id: wpId.positive(),
  type: z.literal("post"),
  status: z.string(),
  link: z.string().url(),
  slug: z.string(),
  date: z.string(),
  date_gmt: z.string().nullable(),
  modified: z.string(),
  modified_gmt: z.string().nullable(),
  title: rendered,
  excerpt: rendered,
  content: rendered,
  author: wpId,
  categories: z.array(wpId.positive()),
  tags: z.array(wpId.positive()),
  featured_media: wpId,
  _embedded: z.unknown().optional(),
});
export type RawPost = z.infer<typeof postSchema>;
export type StagedPost = {
  sourceSystem: "wordpress";
  sourceSite: string;
  sourceType: "post";
  sourceKey: string;
  extractedAt: string;
  responseHash: string;
  raw: RawPost;
};
export const termSchema = z.object({
  id: wpId.positive(),
  name: z.string(),
  slug: z.string(),
  taxonomy: z.enum(["category", "post_tag"]),
});
export type LegacyTerm = z.infer<typeof termSchema>;
const sizeSchema = z.object({
  file: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  mime_type: z.string().optional(),
  source_url: z.string().optional(),
});
export const mediaSchema = z.object({
  id: wpId.positive(),
  source_url: z.string(),
  mime_type: z.string(),
  alt_text: z.string(),
  caption: rendered,
  description: rendered,
  media_details: z.object({
    file: z.string().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
    sizes: z.record(sizeSchema).optional(),
  }),
});
export type LegacyMedia = z.infer<typeof mediaSchema>;
export type BodyAnalysis = {
  tags: Record<string, number>;
  paragraphs: number;
  headings: number;
  emphasis: number;
  lists: number;
  captions: number;
  links: { href: string; download: boolean }[];
  images: {
    src: string;
    alt: string | null;
    width: string | null;
    height: string | null;
    mediaId: number | null;
    srcset: string | null;
  }[];
  embeds: { tag: string; src: string | null }[];
  unsupportedTags: string[];
  parserErrors: string[];
  activeAttributes: string[];
  artifactPatterns: string[];
};
