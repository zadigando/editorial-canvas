import type { CaseCoverImage, OrganizationReference } from "../content/domain/archive.ts";
import type { EditorialDocument } from "../content/domain/document.ts";
import type { AdminResult, EditorialSituation, EventOption, MediaReviewView } from "./contracts.ts";

export type CaseOrganizationOption = {
  id: string;
  name: string;
  relationshipStatus: "unclassified" | "current" | "historical";
};

export type CaseListItem = {
  id: string;
  title: string;
  summary: string;
  primaryOrganizationName: string | null;
  situation: EditorialSituation;
  lastActivity: string;
};

export type CaseHistoryItem = {
  action: "published" | "updated" | "withdrawn" | "republished";
  at: string;
  version: number | null;
  current: boolean;
};

export type CaseDraftView = CaseListItem & {
  version: number;
  savedAt: string;
  slug: string;
  slugLocked: boolean;
  year: string;
  organizationRefs: OrganizationReference[];
  organizationOptions: CaseOrganizationOption[];
  eventIds: string[];
  eventOptions: EventOption[];
  cover: CaseCoverImage | null;
  document: EditorialDocument;
  mediaReview: MediaReviewView[];
  publicPath: string;
  servingOrigin: string | null;
  history: CaseHistoryItem[];
};

export type CaseListPage = { items: CaseListItem[]; total: number; limit: number };
export type CaseSaveOutcome =
  { saved: true; draft: CaseDraftView } | { saved: false; conflict: true };
export type CaseAdminResult<T> = AdminResult<T>;

/** Home "Cases selecionados" curation — separate from Case publication
 * itself (see persistence/home-case-curation.ts). `selected` mirrors the
 * saved order exactly; `available: false` marks a selection whose Case is
 * currently withdrawn (kept, not silently dropped, so the editor can
 * understand and explicitly remove it — see task's Admin UX requirement).
 * `eligible` lists published Cases the editor can add, already excluding
 * anything already selected. */
export type HomeCaseCurationOption = { id: string; title: string; year: string | null };
export type HomeCaseCurationSelection = HomeCaseCurationOption & { available: boolean };
export type HomeCaseCurationView = {
  version: number;
  max: number;
  selected: HomeCaseCurationSelection[];
  eligible: HomeCaseCurationOption[];
};
export type HomeCaseCurationSaveOutcome =
  | { saved: true; curation: HomeCaseCurationView }
  | { saved: false; reason: "conflict"; currentVersion: number }
  | { saved: false; reason: "ineligible"; invalidIds: string[] };
