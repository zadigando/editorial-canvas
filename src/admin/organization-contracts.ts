import type {
  MMRelationshipProfile,
  OrganizationHighlight,
  OrganizationLogoImage,
} from "../content/domain/archive.ts";
import type { EditorialDocument } from "../content/domain/document.ts";
import type { AdminResult, EditorialSituation, MediaReviewView } from "./contracts.ts";

export type OrganizationListItem = {
  id: string;
  name: string;
  summary: string;
  situation: EditorialSituation;
  lastActivity: string;
};

export type OrganizationHistoryItem = {
  action: "published" | "updated" | "withdrawn" | "republished";
  at: string;
  version: number | null;
  current: boolean;
};

export type OrganizationDraftView = OrganizationListItem & {
  version: number;
  savedAt: string;
  sector: string;
  slug: string;
  slugLocked: boolean;
  mmRelationship: MMRelationshipProfile;
  /** Canonical long-form EditorialDocument body — the current SAVED DRAFT,
   * never the published revision. See content/validation/organization-body.ts. */
  body: EditorialDocument;
  /** Review state for the body's native images, one per current
   * `body.blocks.<index>.media` usage — same shape/convention as Case's
   * `mediaReview` (see admin/case-contracts.ts), fed straight into
   * BodyEditor's `review` prop. */
  bodyReview: MediaReviewView[];
  logo: OrganizationLogoImage | null;
  logoReview: { mediaId: string; rightsConfirmed: boolean; accessibilityConfirmed: boolean } | null;
  highlights: OrganizationHighlight[];
  /** Parallel to `highlights` (same order/length) — each entry is that
   * highlight's current media-review state, or an unconfirmed default when
   * it has never been reviewed. See organizationHighlightsReviewWrites. */
  highlightsReview: {
    mediaId: string;
    rightsConfirmed: boolean;
    accessibilityConfirmed: boolean;
  }[];
  publicPath: string;
  servingOrigin: string | null;
  history: OrganizationHistoryItem[];
};

export type OrganizationListPage = {
  items: OrganizationListItem[];
  total: number;
  limit: number;
};

export type OrganizationSaveOutcome =
  { saved: true; draft: OrganizationDraftView } | { saved: false; conflict: true };

export type OrganizationAdminResult<T> = AdminResult<T>;
