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
  publishedAt: string;
  updatedAt: string;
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
