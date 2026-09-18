import type { Provenance, RevisionCandidate } from "./publication.ts";

/** Routing is deferred; existing root-level WordPress paths remain representable. */
export type PublicUrl = {
  canonicalPath: string;
  slug?: string | undefined;
  legacyPaths?: string[] | undefined;
};

/** Optional precision: YYYY, YYYY-MM or YYYY-MM-DD; never invent a day. */
export type RelationshipPeriod = { start?: string | undefined; end?: string | undefined };
export type MMRelationshipProfile =
  | { status: "unclassified" }
  | {
      status: "current" | "historical";
      source: Provenance;
      period?: RelationshipPeriod | undefined;
    };

/** Operation-specific client does NOT mean current MM client. One role per organization. */
export type OrganizationReference = {
  organizationId: string;
  role: "operation-client" | "mentioned" | "partner";
};
export type TaxonomyKind = "sector" | "topic" | "tag";
export type TaxonomyTerm = { id: string; kind: TaxonomyKind; label: string };
export type TaxonomyReference = { termId: string; kind: TaxonomyKind };
export type Byline = { kind: "person" | "institution"; name: string } | { kind: "none" };
export type ArticleCoverImage = {
  mediaId: string;
  alt: string;
  sourceDimensions: { width: number; height: number };
};
export type CaseCoverImage = {
  mediaId: string;
  alt: string;
  sourceDimensions: { width: number; height: number };
};
export type OrganizationLogoImage = {
  mediaId: string;
  alt: string;
  sourceDimensions: { width: number; height: number };
};
export type EventCoverImage = {
  mediaId: string;
  alt: string;
  sourceDimensions: { width: number; height: number };
};
/** A single "Destaque do trabalho" — title + author-managed thumbnail +
 * external destination. Never embedded rich media: the destination always
 * renders as a clickable card linking out, never a player/iframe/embed. */
export type OrganizationHighlight = {
  title: string;
  thumbnail: {
    mediaId: string;
    alt: string;
    sourceDimensions: { width: number; height: number };
  };
  url: string;
};

type ArchiveRecord = {
  revision: RevisionCandidate;
  summary?: string | undefined;
  publicUrl?: PublicUrl | undefined;
  /** Opaque references only. Asset existence/rights are checked by a later media boundary. */
  mediaIds?: string[] | undefined;
};
export type Organization = ArchiveRecord & {
  type: "organization";
  name: string;
  sector?: string | undefined;
  logo?: OrganizationLogoImage | undefined;
  mmRelationship?: MMRelationshipProfile | undefined;
  /** Optional, ordered. Public order matches this array order exactly. */
  highlights?: OrganizationHighlight[] | undefined;
};
export type Article = ArchiveRecord & {
  type: "article";
  kind: "release" | "editorial";
  title: string;
  organizationRefs: OrganizationReference[];
  caseIds: string[];
  eventIds: string[];
  taxonomyRefs: TaxonomyReference[];
  byline?: Byline | undefined;
  cover?: ArticleCoverImage | undefined;
  /** Canonical editorial date: when this content was originally issued/published
   * editorially, as distinct from provenance.originalPublishedAt (source-system
   * evidence) and authorization.publishAt (this CMS's own publish-click time).
   * YYYY-MM-DD only — never a finer precision than what is actually known. */
  editorialDate?: string | undefined;
  // Body deliberately deferred. Original dates live in provenance; publishAt in authorization.
};
export type Case = ArchiveRecord & {
  type: "case";
  title: string;
  year?: string | undefined;
  cover?: CaseCoverImage | undefined;
  organizationRefs: OrganizationReference[];
  eventIds: string[];
  evidenceIds?: string[] | undefined;
};
/** Never a finer precision than what is actually known — see
 * content/validation/archive.ts's eventOccurrenceSchema for the matching
 * validation (same partial-date discipline already used by
 * RelationshipPeriod, deterministic/timezone-safe, never Date.parse).
 * Exact time-of-day is deliberately unsupported (v1 scope guard). */
export type EventOccurrence =
  | { precision: "year"; start: string; end?: string | undefined }
  | { precision: "month"; start: string; end?: string | undefined }
  | { precision: "day"; start: string; end?: string | undefined };
export type Event = ArchiveRecord & {
  type: "event";
  title: string;
  occurrence: EventOccurrence;
  location?: string | undefined;
  cover?: EventCoverImage | undefined;
  organizationRefs: OrganizationReference[];
};
export type ArchiveEntity = Organization | Article | Case | Event;
/** One selected revision per contentId, NOT persistent revision history. */
export type ContentSnapshot = {
  organizations: Organization[];
  articles: Article[];
  cases: Case[];
  events: Event[];
  terms: TaxonomyTerm[];
};
