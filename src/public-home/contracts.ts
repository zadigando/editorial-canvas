import type { StreamItem } from "../cms/types.ts";
import type { PublicCaseItem } from "../public-cases/contracts.ts";
import type { PublicOrganization } from "../public-organizations/contracts.ts";

export const HOME_CURRENT_ORGANIZATIONS_LIMIT = 12;
export const HOME_CASES_LIMIT = 3;
export const HOME_ARTICLES_LIMIT = 4;

export type PublicHomeProjection = {
  currentOrganizations: PublicOrganization[];
  cases: PublicCaseItem[];
  articles: StreamItem[];
};

export const EMPTY_PUBLIC_HOME_PROJECTION: PublicHomeProjection = {
  currentOrganizations: [],
  cases: [],
  articles: [],
};
