import { z } from "zod";

export const INVENTORY_SOURCE_SITE = "https://mmeditorial.com.br/";
export const INVENTORY_SCHEMA_VERSION = "mm-wordpress-inventory/v1";
export const INVENTORY_MAX_POST_PAGES = 20;
export const INVENTORY_MAX_POSTS = 2_000;
export const INVENTORY_MAX_REQUESTS = 100;
export const INVENTORY_MAX_RESPONSE_BYTES = 12 * 1024 * 1024;

const renderedSchema = z.object({ rendered: z.string() });
const positiveId = z.number().int().positive().safe();
const nonnegativeId = z.number().int().nonnegative().safe();

export const inventoryPostSchema = z.object({
  id: positiveId,
  date: z.string(),
  date_gmt: z.string().nullable().optional(),
  modified: z.string(),
  modified_gmt: z.string().nullable().optional(),
  slug: z.string(),
  link: z.string(),
  status: z.literal("publish"),
  author: nonnegativeId,
  categories: z.array(positiveId),
  tags: z.array(positiveId),
  featured_media: nonnegativeId,
  title: renderedSchema,
  content: renderedSchema,
});
export type InventoryPostSource = z.infer<typeof inventoryPostSchema>;

export const inventoryTermSchema = z.object({
  id: positiveId,
  name: z.string(),
  slug: z.string(),
  taxonomy: z.enum(["category", "post_tag"]),
});
export type InventoryTermSource = z.infer<typeof inventoryTermSchema>;

export const inventoryMediaSchema = z.object({
  id: positiveId,
  mime_type: z.string(),
  source_url: z.string(),
  alt_text: z.string(),
  caption: renderedSchema,
  media_details: z
    .object({
      width: z.number().int().nonnegative().optional(),
      height: z.number().int().nonnegative().optional(),
    })
    .passthrough(),
});
export type InventoryMediaSource = z.infer<typeof inventoryMediaSchema>;

export type InventoryRequest = {
  endpoint: "posts" | "categories" | "tags" | "media" | "media-total";
  url: string;
  attempt: number;
  status: number | null;
  bytes: number | null;
  error: string | null;
};

export type InventoryResponse = {
  data: unknown;
  total: number | null;
  totalPages: number | null;
  url: string;
};

export type BodyFeatureRow = {
  postId: number;
  elements: number;
  paragraphs: number;
  headings: number;
  lists: number;
  blockquotes: number;
  tables: number;
  images: number;
  iframes: number;
  embeds: number;
  youtubeEmbeds: number;
  vimeoEmbeds: number;
  recognizedShortcodes: number;
  bracketConstructs: number;
  inlineStyles: number;
  activeMarkup: number;
  internalLinks: number;
  externalLinks: number;
  pageMarkers: number;
  gutenbergComments: number;
  unusualTags: string[];
  parserErrors: string[];
  simpleStructure: boolean;
};

export type PostInventoryRow = {
  id: number;
  publishedAt: string;
  modifiedAt: string;
  year: number;
  slug: string;
  title: string;
  sourceUrl: string;
  pathname: string | null;
  urlStatus: "valid" | "invalid" | "foreign-origin";
  authorId: number;
  categoryIds: number[];
  tagIds: number[];
  featuredMediaId: number | null;
};

export type TaxonomyInventoryRow = {
  kind: "category" | "tag";
  id: number;
  name: string | null;
  slug: string | null;
  associations: number;
  resolved: boolean;
};

export type FeaturedMediaInventoryRow = {
  id: number;
  postAssociations: number;
  resolved: boolean;
  mimeType: string | null;
  width: number | null;
  height: number | null;
  altPresent: boolean | null;
  captionPresent: boolean | null;
  sourceUrl: string | null;
  sourceHttps: boolean | null;
};

export type InventoryIssueCode =
  | "SOURCE_SHAPE"
  | "TAXONOMY_UNRESOLVED"
  | "FEATURED_MEDIA_UNRESOLVED"
  | "INVALID_LEGACY_URL"
  | "FOREIGN_LEGACY_URL"
  | "DUPLICATE_LEGACY_PATH"
  | "DUPLICATE_SLUG";

export type InventoryIssue = {
  code: InventoryIssueCode;
  subjectId: number | null;
  field: string;
  message: string;
};

export type InventorySummary = {
  schemaVersion: typeof INVENTORY_SCHEMA_VERSION;
  sourceSite: typeof INVENTORY_SOURCE_SITE;
  startedAt: string;
  completedAt: string;
  snapshotId: string;
  reportedPostTotal: number;
  fetchedPostTotal: number;
  postPages: number;
  requestCount: number;
  retryCount: number;
  earliestPost: { id: number; publishedAt: string } | null;
  latestPost: { id: number; publishedAt: string } | null;
  postsByYear: { year: number; posts: number }[];
  postsByLatestMonth: { month: string; posts: number }[];
  substantiallyModifiedPosts: number;
  scopeCohorts: {
    entireArchive: number;
    from2020: number;
    from2022: number;
    from2024: number;
    from2025: number;
    latest24Months: number;
    latest24MonthsCutoff: string;
  };
  uniqueCategories: number;
  uniqueTags: number;
  distinctAuthorIds: number;
  authorPostCountDistribution: number[];
  postsWithFeaturedMedia: number;
  postsWithoutFeaturedMedia: number;
  uniqueFeaturedMedia: number;
  resolvedFeaturedMedia: number;
  unresolvedFeaturedMedia: number;
  featuredMediaWithAlt: number;
  featuredMediaWithoutAlt: number;
  featuredMediaWithCaption: number;
  mediaLibraryTotal: number | null;
  bodyCohorts: Record<string, number>;
  uniqueLegacyPaths: number;
  invalidLegacyUrls: number;
  foreignLegacyUrls: number;
  duplicateLegacyPaths: number;
  duplicateSlugs: number;
  knownPilotIdsFound: number[];
  issues: InventoryIssue[];
};

export type InventorySnapshot = {
  summary: InventorySummary;
  posts: PostInventoryRow[];
  taxonomy: TaxonomyInventoryRow[];
  featuredMedia: FeaturedMediaInventoryRow[];
  bodyFeatures: BodyFeatureRow[];
  requests: InventoryRequest[];
};
