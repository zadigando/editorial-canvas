import type { EditorialDocument } from "../content/domain/document.ts";
import type { Article } from "../content/domain/archive.ts";
import type { ArticleCoverImage } from "../content/domain/archive.ts";

export type PublicArticle = {
  path: string;
  kind: "release" | "editorial";
  title: string;
  summary: string;
  document: EditorialDocument;
  byline: NonNullable<Article["byline"]> | null;
  cover?: ArticleCoverImage | null;
  /** Current application origin, supplied only by the request boundary. */
  servingOrigin?: string;
  publishedAt: string;
  updatedAt: string;
};
export type PublicArticleItem = Omit<PublicArticle, "document" | "byline">;
