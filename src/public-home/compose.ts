import type { StreamItem } from "../cms/types.ts";
import type { PublicArticleItem } from "../public-editorial/contracts.ts";
import { publicArticleDate } from "../lib/format.ts";
import { createNativeMediaResolver } from "../rendering/editorial-document/resolve-native-media.ts";
import {
  EMPTY_PUBLIC_HOME_PROJECTION,
  HOME_ARTICLES_LIMIT,
  HOME_CASES_LIMIT,
  HOME_CURRENT_ORGANIZATIONS_LIMIT,
  type PublicHomeProjection,
} from "./contracts.ts";
import type { PublicCaseItem } from "../public-cases/contracts.ts";
import type { PublicOrganizationItem } from "../public-organizations/contracts.ts";

type HomeSources = {
  organizations: PublicOrganizationItem[];
  cases: PublicCaseItem[];
  articles: PublicArticleItem[];
};

function articleCover(item: PublicArticleItem): StreamItem["cover"] {
  if (!item.cover || !item.servingOrigin) return undefined;
  const resolved = createNativeMediaResolver(item.servingOrigin)({
    role: "body",
    source: "native",
    mediaId: item.cover.mediaId,
    alt: item.cover.alt,
    caption: [],
    sourceDimensions: item.cover.sourceDimensions,
  });
  if (!resolved) return undefined;
  return {
    src: resolved.src,
    alt: item.cover.alt,
    width: item.cover.sourceDimensions.width,
    height: item.cover.sourceDimensions.height,
  };
}

function articleStreamItem(item: PublicArticleItem): StreamItem {
  return {
    id: `persistent:${item.kind}:${item.path}`,
    kind: item.kind === "release" ? "release" : "post",
    title: item.title,
    href: item.path,
    summary: item.summary || undefined,
    cover: articleCover(item),
    // editorialDate when set, otherwise publishedAt (first CMS publish) —
    // never updatedAt/latest republish time, which would make a republished
    // Article falsely look editorially new on Home.
    date: publicArticleDate(item),
    category: item.kind === "release" ? "Release" : "Artigo",
    variant: "standard",
    order: 0,
    linkable: true,
  };
}

/**
 * Home-only composition over already validated public projections. Input lists
 * remain bounded by their public persistence operations; these smaller limits
 * keep the commercial page intentionally concise.
 *
 * `sources.cases` is expected to already be the explicitly curated,
 * server-resolved "Cases selecionados" set (services.cases.public.
 * homeCurated() — see server/editorial/public-home.ts), never the broader
 * public Case collection: this function does not decide which Cases
 * appear, only re-asserts the shared HOME_CASES_LIMIT bound as a defensive
 * belt-and-suspenders (the curation table itself already enforces it at
 * save time). There is no slice-of-all-public-Cases fallback here —
 * "published" and "selected for Home" stay separate concepts throughout.
 */
export function composePublicHome(sources: HomeSources): PublicHomeProjection {
  const currentOrganizations = sources.organizations
    .filter((item) => item.mmRelationship.status === "current")
    .slice(0, HOME_CURRENT_ORGANIZATIONS_LIMIT);
  const cases = sources.cases.slice(0, HOME_CASES_LIMIT);
  const articles = sources.articles.slice(0, HOME_ARTICLES_LIMIT).map(articleStreamItem);
  return { currentOrganizations, cases, articles };
}

// mergeHomeEditorialStream/FixtureMode (dev/presentation fixture fill for
// "Em circulação") were removed here: the Home route now renders
// composePublicHome's articles directly, with no fixture supplementation
// of any kind (see src/routes/index.tsx's loader). This keeps "Em
// circulação" an honest reflection of persisted, published Articles only —
// a known presentation fixture (e.g. the ZF/Foton entries in
// src/cms/mock/presentation-posts.ts) is never itself treated as public
// authorization to render on Home. buildHomeStream/sortStream in
// src/cms/home-stream.ts are untouched and still back other call sites
// (related-content previews, dev-only fixture tests) — only Home's own
// merge layer was removed.

export async function recoverPublicHome(
  load: () => Promise<PublicHomeProjection>,
): Promise<{ available: boolean; projection: PublicHomeProjection }> {
  try {
    return { available: true, projection: await load() };
  } catch {
    return { available: false, projection: EMPTY_PUBLIC_HOME_PROJECTION };
  }
}
