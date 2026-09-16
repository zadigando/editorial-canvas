import type { EventCoverImage, EventOccurrence } from "../content/domain/archive.ts";
import type { EventOrganizationSnapshot } from "../content/domain/event-revision.ts";
import type { EditorialDocument } from "../content/domain/document.ts";

export type PublicEventItem = {
  path: string;
  title: string;
  summary: string | null;
  occurrence: EventOccurrence;
  location: string | null;
  cover: EventCoverImage | null;
  organizations: EventOrganizationSnapshot[];
  publishedAt: string;
  updatedAt: string;
  servingOrigin?: string;
};

export type PublicEvent = PublicEventItem & { document: EditorialDocument };
