import type { EditorialDocument } from "../content/domain/document.ts";
import type { Article } from "../content/domain/archive.ts";
import type { ArticleCoverImage } from "../content/domain/archive.ts";
import type { CaseCoverImage } from "../content/domain/archive.ts";
import type { EventOccurrence } from "../content/domain/archive.ts";
import type { CaseOrganizationSnapshot } from "../content/domain/case-revision.ts";
// Browser-safe presentation contracts. Persistence and trusted identity stay server-only.
export const situationLabels = {
  draft: "Rascunho",
  published: "Publicado",
  changes: "Publicado · alterações não publicadas",
  withdrawn: "Retirado do ar",
} as const;
export type EditorialSituation = keyof typeof situationLabels;
export type ContentKind = "release" | "editorial";
export const kindLabels: Record<ContentKind, string> = { release: "Release", editorial: "Blog" };
export type ContentFilters = {
  q: string;
  kind: "all" | ContentKind;
  situation: "all" | EditorialSituation;
  sort: "activity" | "title";
};
export const defaultFilters: ContentFilters = {
  q: "",
  kind: "all",
  situation: "all",
  sort: "activity",
};
export function parseContentFilters(search: Record<string, unknown>): ContentFilters {
  return {
    q: typeof search["q"] === "string" ? search["q"].slice(0, 200) : "",
    kind: search["kind"] === "release" || search["kind"] === "editorial" ? search["kind"] : "all",
    situation: ["draft", "published", "changes", "withdrawn"].includes(String(search["situation"]))
      ? (search["situation"] as EditorialSituation)
      : "all",
    sort: search["sort"] === "title" ? "title" : "activity",
  };
}
export type ContentItem = {
  id: string;
  kind: ContentKind;
  title: string;
  summary: string;
  situation: EditorialSituation;
  lastActivity: string;
};
export type DraftView = ContentItem & {
  version: number;
  savedAt: string;
  document: EditorialDocument;
  byline: NonNullable<Article["byline"]> | null;
  cover: ArticleCoverImage | null;
  /** Canonical Article.editorialDate (YYYY-MM-DD), from the saved draft
   * metadata — never derived, never defaulted to today. See
   * content/domain/archive.ts for the field's meaning. */
  editorialDate: string | null;
  caseIds: string[];
  caseOptions: ArticleCaseOption[];
  eventIds: string[];
  eventOptions: EventOption[];
  mediaReview: MediaReviewView[];
  servingOrigin: string | null;
  publicPath?: string | null;
  history?: {
    action: "published" | "updated" | "withdrawn" | "republished";
    at: string;
    version: number | null;
    current: boolean;
  }[];
};
export type ArticleCaseOption = {
  id: string;
  title: string;
  summary: string | null;
  year: string | null;
  path: string | null;
  cover: CaseCoverImage | null;
  organizations: CaseOrganizationSnapshot[];
  available: boolean;
};
/** Shared Article↔Event and Case↔Event relationship-picker option — see
 * events.ts's listEventOptions/getEventOptions doc comment for why this is
 * the lighter "active draft, no public route required" eligibility model,
 * distinct from ArticleCaseOption's published-revision requirement. */
export type EventOption = {
  id: string;
  title: string;
  occurrence: EventOccurrence;
  location: string | null;
  available: boolean;
};
export type MediaReviewView = {
  target: string;
  mediaId: string;
  alt: string | null;
  rightsConfirmed: boolean;
  accessibilityConfirmed: boolean;
};
export type AdminErrorCode =
  "authentication" | "authorization" | "unavailable" | "invalid" | "not-found" | "preview-expired";
export type AdminResult<T> =
  { ok: true; data: T } | { ok: false; error: { code: AdminErrorCode; message: string } };
export type SaveOutcome = { saved: true; draft: DraftView } | { saved: false; conflict: true };
