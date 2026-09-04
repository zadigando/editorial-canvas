import { createHash } from "node:crypto";
import { normalizeText } from "../wordpress-probe/html-analysis.ts";
import { analyzeInventoryBody } from "./body-features.ts";
import {
  INVENTORY_MAX_POST_PAGES,
  INVENTORY_MAX_POSTS,
  INVENTORY_SCHEMA_VERSION,
  INVENTORY_SOURCE_SITE,
  inventoryMediaSchema,
  inventoryPostSchema,
  inventoryTermSchema,
  type FeaturedMediaInventoryRow,
  type InventoryIssue,
  type InventoryMediaSource,
  type InventoryResponse,
  type InventorySnapshot,
  type InventorySummary,
  type InventoryTermSource,
  type PostInventoryRow,
  type TaxonomyInventoryRow,
} from "./contracts.ts";
import type { InventoryClient } from "./read-client.ts";

const POST_PAGE_SIZE = 100;
const METADATA_CHUNK_SIZE = 100;
const PILOT_IDS = [16905, 16908, 16912] as const;

export class InventoryIntegrityError extends Error {
  readonly code:
    | "INVALID_PAGINATION"
    | "PAGE_CAP"
    | "RECORD_CAP"
    | "SOURCE_CHANGED"
    | "FETCHED_TOTAL_MISMATCH"
    | "SOURCE_SHAPE";

  constructor(
    code:
      | "INVALID_PAGINATION"
      | "PAGE_CAP"
      | "RECORD_CAP"
      | "SOURCE_CHANGED"
      | "FETCHED_TOTAL_MISMATCH"
      | "SOURCE_SHAPE",
    message: string,
  ) {
    super(message);
    this.name = "InventoryIntegrityError";
    this.code = code;
  }
}

function requiredPagination(response: InventoryResponse): { total: number; pages: number } {
  if (
    response.total === null ||
    response.totalPages === null ||
    !Number.isSafeInteger(response.total) ||
    !Number.isSafeInteger(response.totalPages) ||
    response.total < 0 ||
    response.totalPages < 0 ||
    (response.total === 0) !== (response.totalPages === 0)
  )
    throw new InventoryIntegrityError(
      "INVALID_PAGINATION",
      "Posts response must include coherent X-WP-Total and X-WP-TotalPages headers",
    );
  if (response.total > INVENTORY_MAX_POSTS)
    throw new InventoryIntegrityError(
      "RECORD_CAP",
      `Reported post total ${response.total} exceeds hard cap ${INVENTORY_MAX_POSTS}`,
    );
  if (response.totalPages > INVENTORY_MAX_POST_PAGES)
    throw new InventoryIntegrityError(
      "PAGE_CAP",
      `Reported post pages ${response.totalPages} exceeds hard cap ${INVENTORY_MAX_POST_PAGES}`,
    );
  return { total: response.total, pages: response.totalPages };
}

function parseCollection<T>(
  response: InventoryResponse,
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
  name: string,
): T[] {
  if (!Array.isArray(response.data))
    throw new InventoryIntegrityError("SOURCE_SHAPE", `${name} response is not an array`);
  const rows: T[] = [];
  for (const value of response.data) {
    const parsed = schema.safeParse(value);
    if (!parsed.success)
      throw new InventoryIntegrityError("SOURCE_SHAPE", `${name} response contains invalid data`);
    rows.push(parsed.data);
  }
  return rows;
}

async function fetchPosts(client: InventoryClient) {
  const first = await client.postsPage(1, POST_PAGE_SIZE);
  const pagination = requiredPagination(first);
  if (pagination.total === 0) return { posts: [], reportedTotal: 0, pages: 0 };
  const pages = [first];
  for (let page = 2; page <= pagination.pages; page++) {
    const response = await client.postsPage(page, POST_PAGE_SIZE);
    if (response.total !== pagination.total || response.totalPages !== pagination.pages)
      throw new InventoryIntegrityError(
        "SOURCE_CHANGED",
        `WordPress totals changed during pagination at page ${page}`,
      );
    pages.push(response);
  }
  const posts = pages.flatMap((response) =>
    parseCollection(response, inventoryPostSchema, "posts"),
  );
  if (posts.length !== pagination.total)
    throw new InventoryIntegrityError(
      "FETCHED_TOTAL_MISMATCH",
      `Fetched ${posts.length} posts but WordPress reported ${pagination.total}`,
    );
  if (new Set(posts.map((post) => post.id)).size !== posts.length)
    throw new InventoryIntegrityError(
      "FETCHED_TOTAL_MISMATCH",
      "Post pagination returned duplicate IDs",
    );
  return { posts, reportedTotal: pagination.total, pages: pagination.pages };
}

function chunks(ids: readonly number[]): number[][] {
  const sorted = [...new Set(ids)].sort((a, b) => a - b);
  return Array.from({ length: Math.ceil(sorted.length / METADATA_CHUNK_SIZE) }, (_, index) =>
    sorted.slice(index * METADATA_CHUNK_SIZE, (index + 1) * METADATA_CHUNK_SIZE),
  );
}

async function fetchTerms(
  client: InventoryClient,
  kind: "categories" | "tags",
  ids: readonly number[],
): Promise<InventoryTermSource[]> {
  const rows: InventoryTermSource[] = [];
  for (const chunk of chunks(ids)) {
    if (!chunk.length) continue;
    const response = await client.terms(kind, chunk);
    rows.push(...parseCollection(response, inventoryTermSchema, kind));
  }
  return rows.sort((a, b) => a.id - b.id);
}

async function fetchMedia(
  client: InventoryClient,
  ids: readonly number[],
): Promise<InventoryMediaSource[]> {
  const pending = chunks(ids).filter((chunk) => chunk.length > 0);
  const rows: InventoryMediaSource[] = [];
  // Two sequential workers are the only concurrency in the inventory. This keeps
  // legacy-server load small while avoiding a long chain of high-latency metadata reads.
  const workers = Array.from({ length: Math.min(2, pending.length) }, async () => {
    while (pending.length) {
      const chunk = pending.shift();
      if (!chunk) break;
      const response = await client.media(chunk);
      rows.push(...parseCollection(response, inventoryMediaSchema, "media"));
    }
  });
  await Promise.all(workers);
  return rows.sort((a, b) => a.id - b.id);
}

function countAssociations(items: readonly number[][]): Map<number, number> {
  const result = new Map<number, number>();
  for (const ids of items) for (const id of new Set(ids)) result.set(id, (result.get(id) ?? 0) + 1);
  return result;
}

function publishedAt(post: { date: string; date_gmt?: string | null | undefined }): string {
  return post.date_gmt ? `${post.date_gmt}Z` : post.date;
}

function modifiedAt(post: { modified: string; modified_gmt?: string | null | undefined }): string {
  return post.modified_gmt ? `${post.modified_gmt}Z` : post.modified;
}

function legacyUrl(value: string): Pick<PostInventoryRow, "pathname" | "urlStatus"> {
  try {
    const url = new URL(value);
    if (url.origin !== new URL(INVENTORY_SOURCE_SITE).origin)
      return { pathname: url.pathname, urlStatus: "foreign-origin" };
    if (url.username || url.password || url.search || url.hash || !url.pathname.startsWith("/"))
      return { pathname: null, urlStatus: "invalid" };
    return { pathname: url.pathname, urlStatus: "valid" };
  } catch {
    return { pathname: null, urlStatus: "invalid" };
  }
}

function mediaSourceIsHttps(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function monthCutoff(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.valueOf()))
    throw new Error("Inventory completion timestamp must be ISO-8601");
  date.setUTCMonth(date.getUTCMonth() - 24);
  return date.toISOString();
}

function stableFingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

type SummaryInput = Omit<InventorySnapshot, "summary"> & {
  startedAt: string;
  completedAt: string;
  reportedPostTotal: number;
  postPages: number;
  mediaLibraryTotal: number | null;
  summaryIssues: InventoryIssue[];
};

function topLevelSummary(input: SummaryInput): InventorySummary {
  const postsByYear = [...new Set(input.posts.map((post) => post.year))]
    .sort((a, b) => a - b)
    .map((year) => ({ year, posts: input.posts.filter((post) => post.year === year).length }));
  const cutoff = monthCutoff(input.completedAt);
  const postsByLatestMonth = [...new Set(input.posts.map((post) => post.publishedAt.slice(0, 7)))]
    .filter((month) => `${month}-01T00:00:00Z` >= cutoff)
    .sort((a, b) => a.localeCompare(b, "en"))
    .map((month) => ({
      month,
      posts: input.posts.filter((post) => post.publishedAt.startsWith(month)).length,
    }));
  const authorCounts = [
    ...countAssociations(input.posts.map((post) => [post.authorId])).values(),
  ].sort((a, b) => b - a);
  const duplicateValues = (values: string[]) => {
    const counts = new Map<string, number>();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    return [...counts.values()].filter((count) => count > 1).length;
  };
  const resolvedMedia = input.featuredMedia.filter((row) => row.resolved);
  const thresholdMs = 30 * 24 * 60 * 60 * 1000;
  const substantiallyModifiedPosts = input.posts.filter((post) => {
    const published = Date.parse(post.publishedAt);
    const modified = Date.parse(post.modifiedAt);
    return (
      Number.isFinite(published) && Number.isFinite(modified) && modified - published > thresholdMs
    );
  }).length;
  const bodyCohorts: Record<string, number> = {
    simpleStructure: input.bodyFeatures.filter((row) => row.simpleStructure).length,
    withInlineImages: input.bodyFeatures.filter((row) => row.images > 0).length,
    withHeadings: input.bodyFeatures.filter((row) => row.headings > 0).length,
    withLists: input.bodyFeatures.filter((row) => row.lists > 0).length,
    withBlockquotes: input.bodyFeatures.filter((row) => row.blockquotes > 0).length,
    withTables: input.bodyFeatures.filter((row) => row.tables > 0).length,
    withEmbeds: input.bodyFeatures.filter((row) => row.embeds > 0).length,
    withYouTubeEmbeds: input.bodyFeatures.filter((row) => row.youtubeEmbeds > 0).length,
    withVimeoEmbeds: input.bodyFeatures.filter((row) => row.vimeoEmbeds > 0).length,
    withRecognizedShortcodes: input.bodyFeatures.filter((row) => row.recognizedShortcodes > 0)
      .length,
    withBracketConstructs: input.bodyFeatures.filter((row) => row.bracketConstructs > 0).length,
    withInlineStyles: input.bodyFeatures.filter((row) => row.inlineStyles > 0).length,
    withActiveMarkup: input.bodyFeatures.filter((row) => row.activeMarkup > 0).length,
    withPageMarkers: input.bodyFeatures.filter((row) => row.pageMarkers > 0).length,
    withGutenbergComments: input.bodyFeatures.filter((row) => row.gutenbergComments > 0).length,
    withUnusualTags: input.bodyFeatures.filter((row) => row.unusualTags.length > 0).length,
    missingFeaturedMedia: input.posts.filter((post) => post.featuredMediaId === null).length,
  };
  const byDate = [...input.posts].sort(
    (a, b) => a.publishedAt.localeCompare(b.publishedAt, "en") || a.id - b.id,
  );
  const issues = [...input.summaryIssues].sort(
    (a, b) =>
      a.code.localeCompare(b.code, "en") ||
      (a.subjectId ?? -1) - (b.subjectId ?? -1) ||
      a.field.localeCompare(b.field, "en"),
  );
  const fingerprintInput = {
    reportedPostTotal: input.reportedPostTotal,
    posts: input.posts,
    taxonomy: input.taxonomy,
    featuredMedia: input.featuredMedia,
    bodyFeatures: input.bodyFeatures,
    mediaLibraryTotal: input.mediaLibraryTotal,
  };
  return {
    schemaVersion: INVENTORY_SCHEMA_VERSION,
    sourceSite: INVENTORY_SOURCE_SITE,
    startedAt: input.startedAt,
    completedAt: input.completedAt,
    snapshotId: stableFingerprint(fingerprintInput),
    reportedPostTotal: input.reportedPostTotal,
    fetchedPostTotal: input.posts.length,
    postPages: input.postPages,
    requestCount: input.requests.length,
    retryCount: input.requests.filter((request) => request.attempt > 1).length,
    earliestPost: byDate[0] ? { id: byDate[0].id, publishedAt: byDate[0].publishedAt } : null,
    latestPost: byDate.at(-1)
      ? { id: byDate.at(-1)!.id, publishedAt: byDate.at(-1)!.publishedAt }
      : null,
    postsByYear,
    postsByLatestMonth,
    substantiallyModifiedPosts,
    scopeCohorts: {
      entireArchive: input.posts.length,
      from2020: input.posts.filter((post) => post.year >= 2020).length,
      from2022: input.posts.filter((post) => post.year >= 2022).length,
      from2024: input.posts.filter((post) => post.year >= 2024).length,
      from2025: input.posts.filter((post) => post.year >= 2025).length,
      latest24Months: input.posts.filter((post) => post.publishedAt >= cutoff).length,
      latest24MonthsCutoff: cutoff,
    },
    uniqueCategories: input.taxonomy.filter((row) => row.kind === "category").length,
    uniqueTags: input.taxonomy.filter((row) => row.kind === "tag").length,
    distinctAuthorIds: authorCounts.length,
    authorPostCountDistribution: authorCounts,
    postsWithFeaturedMedia: input.posts.filter((post) => post.featuredMediaId !== null).length,
    postsWithoutFeaturedMedia: input.posts.filter((post) => post.featuredMediaId === null).length,
    uniqueFeaturedMedia: input.featuredMedia.length,
    resolvedFeaturedMedia: resolvedMedia.length,
    unresolvedFeaturedMedia: input.featuredMedia.filter((row) => !row.resolved).length,
    featuredMediaWithAlt: resolvedMedia.filter((row) => row.altPresent).length,
    featuredMediaWithoutAlt: resolvedMedia.filter((row) => !row.altPresent).length,
    featuredMediaWithCaption: resolvedMedia.filter((row) => row.captionPresent).length,
    mediaLibraryTotal: input.mediaLibraryTotal,
    bodyCohorts,
    uniqueLegacyPaths: new Set(
      input.posts.flatMap((post) =>
        post.urlStatus === "valid" && post.pathname ? [post.pathname] : [],
      ),
    ).size,
    invalidLegacyUrls: input.posts.filter((post) => post.urlStatus === "invalid").length,
    foreignLegacyUrls: input.posts.filter((post) => post.urlStatus === "foreign-origin").length,
    duplicateLegacyPaths: duplicateValues(
      input.posts.flatMap((post) =>
        post.urlStatus === "valid" && post.pathname ? [post.pathname] : [],
      ),
    ),
    duplicateSlugs: duplicateValues(input.posts.map((post) => post.slug)),
    knownPilotIdsFound: PILOT_IDS.filter((id) => input.posts.some((post) => post.id === id)),
    issues,
  };
}

/** Complete, bounded inventory. Fetches metadata only; article bodies are analyzed then discarded. */
export async function runArchiveInventory(
  client: InventoryClient,
  options: { now?: () => string } = {},
): Promise<InventorySnapshot> {
  const now = options.now ?? (() => new Date().toISOString());
  const startedAt = now();
  const source = await fetchPosts(client);
  const categoryCounts = countAssociations(source.posts.map((post) => post.categories));
  const tagCounts = countAssociations(source.posts.map((post) => post.tags));
  const mediaCounts = countAssociations(
    source.posts.flatMap((post) => (post.featured_media > 0 ? [[post.featured_media]] : [])),
  );
  // Sequential metadata reads avoid unnecessary load on the legacy server.
  const categories = await fetchTerms(client, "categories", [...categoryCounts.keys()]);
  const tags = await fetchTerms(client, "tags", [...tagCounts.keys()]);
  const media = await fetchMedia(client, [...mediaCounts.keys()]);
  const mediaTotalResponse = await client.mediaLibraryTotal();
  const mediaLibraryTotal = mediaTotalResponse.total;
  if (mediaLibraryTotal === null)
    throw new InventoryIntegrityError(
      "INVALID_PAGINATION",
      "Media-library total response omitted X-WP-Total",
    );

  const issues: InventoryIssue[] = [];
  const posts: PostInventoryRow[] = source.posts
    .map((post) => {
      const url = legacyUrl(post.link);
      if (url.urlStatus !== "valid")
        issues.push({
          code: url.urlStatus === "invalid" ? "INVALID_LEGACY_URL" : "FOREIGN_LEGACY_URL",
          subjectId: post.id,
          field: "link",
          message: `WordPress post link is ${url.urlStatus}`,
        });
      return {
        id: post.id,
        publishedAt: publishedAt(post),
        modifiedAt: modifiedAt(post),
        year: Number(post.date.slice(0, 4)),
        slug: post.slug,
        title: normalizeText(post.title.rendered),
        sourceUrl: post.link,
        ...url,
        authorId: post.author,
        categoryIds: [...new Set(post.categories)].sort((a, b) => a - b),
        tagIds: [...new Set(post.tags)].sort((a, b) => a - b),
        featuredMediaId: post.featured_media > 0 ? post.featured_media : null,
      };
    })
    .sort((a, b) => a.id - b.id);

  const taxonomy: TaxonomyInventoryRow[] = [
    ...[...categoryCounts].map(([id, associations]) => {
      const value = categories.find((term) => term.id === id && term.taxonomy === "category");
      if (!value)
        issues.push({
          code: "TAXONOMY_UNRESOLVED",
          subjectId: id,
          field: "categories",
          message: "Referenced category did not resolve through the public REST collection",
        });
      return {
        kind: "category" as const,
        id,
        name: value ? normalizeText(value.name) : null,
        slug: value?.slug ?? null,
        associations,
        resolved: Boolean(value),
      };
    }),
    ...[...tagCounts].map(([id, associations]) => {
      const value = tags.find((term) => term.id === id && term.taxonomy === "post_tag");
      if (!value)
        issues.push({
          code: "TAXONOMY_UNRESOLVED",
          subjectId: id,
          field: "tags",
          message: "Referenced tag did not resolve through the public REST collection",
        });
      return {
        kind: "tag" as const,
        id,
        name: value ? normalizeText(value.name) : null,
        slug: value?.slug ?? null,
        associations,
        resolved: Boolean(value),
      };
    }),
  ].sort((a, b) => a.kind.localeCompare(b.kind, "en") || a.id - b.id);

  const featuredMedia: FeaturedMediaInventoryRow[] = [...mediaCounts]
    .map(([id, postAssociations]) => {
      const value = media.find((item) => item.id === id);
      if (!value)
        issues.push({
          code: "FEATURED_MEDIA_UNRESOLVED",
          subjectId: id,
          field: "featured_media",
          message:
            "Referenced featured-media record did not resolve through the public REST collection",
        });
      return {
        id,
        postAssociations,
        resolved: Boolean(value),
        mimeType: value?.mime_type ?? null,
        width: value?.media_details.width ?? null,
        height: value?.media_details.height ?? null,
        altPresent: value ? value.alt_text.trim().length > 0 : null,
        captionPresent: value ? normalizeText(value.caption.rendered).length > 0 : null,
        sourceUrl: value?.source_url ?? null,
        sourceHttps: value ? mediaSourceIsHttps(value.source_url) : null,
      };
    })
    .sort((a, b) => a.id - b.id);

  const pathGroups = new Map<string, PostInventoryRow[]>();
  const slugGroups = new Map<string, PostInventoryRow[]>();
  for (const post of posts) {
    if (post.urlStatus === "valid" && post.pathname)
      pathGroups.set(post.pathname, [...(pathGroups.get(post.pathname) ?? []), post]);
    slugGroups.set(post.slug, [...(slugGroups.get(post.slug) ?? []), post]);
  }
  for (const [path, grouped] of pathGroups)
    if (grouped.length > 1)
      for (const post of grouped)
        issues.push({
          code: "DUPLICATE_LEGACY_PATH",
          subjectId: post.id,
          field: "link",
          message: `Legacy path ${path} is shared by ${grouped.length} posts`,
        });
  for (const [slug, grouped] of slugGroups)
    if (grouped.length > 1)
      for (const post of grouped)
        issues.push({
          code: "DUPLICATE_SLUG",
          subjectId: post.id,
          field: "slug",
          message: `Slug ${slug} is shared by ${grouped.length} posts`,
        });

  const bodyFeatures = source.posts
    .map((post) => analyzeInventoryBody(post.id, post.content.rendered))
    .sort((a, b) => a.postId - b.postId);
  const completedAt = now();
  const requests = [...client.requests].sort(
    (a, b) =>
      a.url.localeCompare(b.url, "en") ||
      a.attempt - b.attempt ||
      a.endpoint.localeCompare(b.endpoint, "en"),
  );
  const summaryInput: SummaryInput = {
    posts,
    taxonomy,
    featuredMedia,
    bodyFeatures,
    requests,
    startedAt,
    completedAt,
    reportedPostTotal: source.reportedTotal,
    postPages: source.pages,
    mediaLibraryTotal,
    summaryIssues: issues,
  };
  return {
    summary: topLevelSummary(summaryInput),
    posts,
    taxonomy,
    featuredMedia,
    bodyFeatures,
    requests,
  };
}
