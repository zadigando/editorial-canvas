import type { CaseCoverImage } from "../content/domain/archive.ts";
import type { CaseOrganizationSnapshot } from "../content/domain/case-revision.ts";
import type { EditorialDocument } from "../content/domain/document.ts";

export type PublicCaseItem = {
  path: string;
  title: string;
  summary: string | null;
  year: string | null;
  cover: CaseCoverImage | null;
  organizations: CaseOrganizationSnapshot[];
  publishedAt: string;
  updatedAt: string;
  servingOrigin?: string;
};

export type PublicCase = PublicCaseItem & { document: EditorialDocument };
