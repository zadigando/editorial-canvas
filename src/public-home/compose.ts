import type { StreamItem } from "../cms/types.ts";
import type { PublicArticleItem } from "../public-editorial/contracts.ts";
import { createNativeMediaResolver } from "../rendering/editorial-document/resolve-native-media.ts";
import {
  EMPTY_PUBLIC_HOME_PROJECTION,
  HOME_ARTICLES_LIMIT,
  HOME_CASES_LIMIT,
  HOME_CURRENT_ORGANIZATIONS_LIMIT,
  type PublicHomeProjection,
} from "./contracts.ts";
import type { PublicCaseItem } from "../public-cases/contracts.ts";
import type { PublicOrganization } from "../public-organizations/contracts.ts";

type HomeSources = {
  organizations: PublicOrganization[];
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
    date: item.updatedAt,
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
 */
export function composePublicHome(sources: HomeSources): PublicHomeProjection {
  const currentOrganizations = sources.organizations
    .filter((item) => item.mmRelationship.status === "current")
    .slice(0, HOME_CURRENT_ORGANIZATIONS_LIMIT);
  const cases = sources.cases.slice(0, HOME_CASES_LIMIT);
  const articles = sources.articles.slice(0, HOME_ARTICLES_LIMIT).map(articleStreamItem);
  return { currentOrganizations, cases, articles };
}

function canonicalHref(value: string) {
  return value.replace(/\/$/, "");
}

export type FixtureMode = "none" | "presentation" | "development";

/** Persistent content always leads and owns a duplicate canonical path. */
export function mergeHomeEditorialStream(
  persistent: StreamItem[],
  fixtures: StreamItem[],
  mode: FixtureMode,
) {
  const acceptedFixtures =
    mode === "none"
      ? []
      : fixtures.filter((item) => mode === "development" || !item.isSampleContent);
  const paths = new Set(persistent.map((item) => canonicalHref(item.href)));
  return [
    ...persistent,
    ...acceptedFixtures.filter((item) => !paths.has(canonicalHref(item.href))),
  ].slice(0, HOME_ARTICLES_LIMIT);
}

export async function recoverPublicHome(
  load: () => Promise<PublicHomeProjection>,
): Promise<{ available: boolean; projection: PublicHomeProjection }> {
  try {
    return { available: true, projection: await load() };
  } catch {
    return { available: false, projection: EMPTY_PUBLIC_HOME_PROJECTION };
  }
}
