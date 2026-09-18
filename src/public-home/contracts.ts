import type { StreamItem } from "../cms/types.ts";
import type { PublicCaseItem } from "../public-cases/contracts.ts";
import type { PublicOrganizationItem } from "../public-organizations/contracts.ts";

export const HOME_CURRENT_ORGANIZATIONS_LIMIT = 12;
export const HOME_CASES_LIMIT = 3;
// Home now shows the compact trio arrangement only — never the old
// four-story/two-pair layout (see EditorialStream.tsx). Lowering this one
// server-owned constant caps both the D1 query (services.publicArticles.
// listRecent(HOME_ARTICLES_LIMIT), in server/editorial/public-home.ts) and
// the projection slice below, so both layers agree by construction.
export const HOME_ARTICLES_LIMIT = 3;

export type PublicHomeProjection = {
  currentOrganizations: PublicOrganizationItem[];
  cases: PublicCaseItem[];
  articles: StreamItem[];
};

export const EMPTY_PUBLIC_HOME_PROJECTION: PublicHomeProjection = {
  currentOrganizations: [],
  cases: [],
  articles: [],
};
