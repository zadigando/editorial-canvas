import type {
  MMRelationshipProfile,
  OrganizationHighlight,
  OrganizationLogoImage,
} from "../content/domain/archive.ts";
import type { EditorialDocument } from "../content/domain/document.ts";

/** Lightweight LIST shape — never the long-form body. This is what the
 * /clientes archive and the sitemap consume. */
export type PublicOrganizationItem = {
  path: string;
  name: string;
  summary: string | null;
  sector: string | null;
  mmRelationship: MMRelationshipProfile;
  logo: OrganizationLogoImage | null;
  highlights: OrganizationHighlight[] | null;
  publishedAt: string;
  updatedAt: string;
  servingOrigin?: string;
};

/** Single-Organization DETAIL shape — everything the archive item has, plus
 * the currently selected PUBLISHED IMMUTABLE REVISION's own body snapshot
 * (see server/editorial/persistence/organizations.ts's readPublicOrganization).
 * Never the mutable draft body. */
export type PublicOrganization = PublicOrganizationItem & { body: EditorialDocument };
