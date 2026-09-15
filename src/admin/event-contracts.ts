import type {
  EventCoverImage,
  EventOccurrence,
  OrganizationReference,
} from "../content/domain/archive.ts";
import type { EditorialDocument } from "../content/domain/document.ts";
import type { AdminResult, EditorialSituation, MediaReviewView } from "./contracts.ts";

export type EventOrganizationOption = {
  id: string;
  name: string;
  relationshipStatus: "unclassified" | "current" | "historical";
};

export type EventListItem = {
  id: string;
  title: string;
  summary: string;
  situation: EditorialSituation;
  lastActivity: string;
};

export type EventHistoryItem = {
  action: "published" | "updated" | "withdrawn" | "republished";
  at: string;
  version: number | null;
  current: boolean;
};

export type EventDraftView = EventListItem & {
  version: number;
  savedAt: string;
  slug: string;
  slugLocked: boolean;
  occurrence: EventOccurrence;
  location: string | null;
  organizationRefs: OrganizationReference[];
  organizationOptions: EventOrganizationOption[];
  cover: EventCoverImage | null;
  document: EditorialDocument;
  mediaReview: MediaReviewView[];
  publicPath: string;
  servingOrigin: string | null;
  history: EventHistoryItem[];
};

export type EventListPage = { items: EventListItem[]; total: number; limit: number };
export type EventSaveOutcome =
  { saved: true; draft: EventDraftView } | { saved: false; conflict: true };
export type EventAdminResult<T> = AdminResult<T>;
