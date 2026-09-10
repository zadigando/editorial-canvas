import type { MMRelationshipProfile, OrganizationLogoImage } from "../content/domain/archive.ts";

export type PublicOrganization = {
  path: string;
  name: string;
  summary: string | null;
  sector: string | null;
  mmRelationship: MMRelationshipProfile;
  logo: OrganizationLogoImage | null;
  publishedAt: string;
  updatedAt: string;
  servingOrigin?: string;
};
