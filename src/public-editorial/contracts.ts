import type { EditorialDocument } from "../content/domain/document.ts";
import type { Article } from "../content/domain/archive.ts";
import type { ArticleCoverImage } from "../content/domain/archive.ts";
import type { CaseCoverImage } from "../content/domain/archive.ts";
import type { CaseOrganizationSnapshot } from "../content/domain/case-revision.ts";

export type ArticleRelatedCase = {
  id: string;
  title: string;
  summary: string | null;
  year: string | null;
  path: string | null;
  cover: CaseCoverImage | null;
  organizations: CaseOrganizationSnapshot[];
  available: boolean;
  servingOrigin?: string;
};

export type PublicArticle = {
  path: string;
  kind: "release" | "editorial";
  title: string;
  summary: string;
  document: EditorialDocument;
  byline: NonNullable<Article["byline"]> | null;
  cover?: ArticleCoverImage | null;
  relatedCases: ArticleRelatedCase[];
  /** Current application origin, supplied only by the request boundary. */
  servingOrigin?: string;
  /** First CMS publication timestamp — a technical/audit fact, not editorial
   * metadata. Kept for backward compatibility and as the fallback public
   * display/chronology date when editorialDate is absent. */
  publishedAt: string;
  /** Latest CMS publish action — technical/audit only. Never used to drive
   * public chronology or the displayed date: a republish must not make an
   * Article look editorially new. */
  updatedAt: string;
  /** Canonical editorial date (YYYY-MM-DD) from the selected published
   * revision's Article.editorialDate, or null when unset. Distinct from
   * publishedAt/updatedAt above — see content/domain/archive.ts. Drives
   * public chronology/display/SEO when present; publishedAt remains the
   * truthful fallback otherwise. */
  editorialDate: string | null;
};
export type PublicArticleItem = Omit<PublicArticle, "document" | "byline" | "relatedCases">;

/** A bounded archive page — real server-side pagination, never a full list
 * sliced client-side. `page`/`total`/`totalPages` describe the archive as a
 * whole; `items` is only the requested page's rows. `pageSize` is always
 * server/route-owned (see server/editorial/public.ts) — never accepted as
 * browser input. */
export type PublicArticlesPage = {
  items: PublicArticleItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};
