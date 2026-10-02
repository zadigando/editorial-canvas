import { createFileRoute, redirect, stripSearchParams } from "@tanstack/react-router";

import { loadPublicArticles, loadPublicArticlesSearchPage } from "../public-editorial/load";
import { PublicArticleList } from "../public-editorial/ArticlePage";
import { publicArchiveHead } from "../public-editorial/seo";

function normalizePage(raw: unknown): number {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 1 ? n : 1;
}
function normalizeQueryParam(raw: unknown): string {
  return typeof raw === "string" ? raw.slice(0, 200) : "";
}

export const Route = createFileRoute("/blog")({
  validateSearch: (search: Record<string, unknown>) => ({
    page: normalizePage(search["page"]),
    q: normalizeQueryParam(search["q"]),
  }),
  search: { middlewares: [stripSearchParams({ page: 1, q: "" })] },
  loaderDeps: ({ search }) => ({ page: search.page, q: search.q }),
  loader: async ({ deps }) => {
    const query = deps.q.trim();
    // Blog's normal (unsearched) archive has no page-by-page pagination at
    // all — unchanged from before this feature, a single bounded list.
    // `page` only ever applies to the search-results path below.
    if (!query) {
      const items = await loadPublicArticles("editorial");
      return { items, query, total: items.length, searchPage: null };
    }
    const searchPage = await loadPublicArticlesSearchPage("editorial", query, deps.page);
    if (searchPage.totalPages > 0 && searchPage.page > searchPage.totalPages) {
      throw redirect({ to: "/blog", search: { page: searchPage.totalPages, q: deps.q } });
    }
    return { items: searchPage.items, query, total: searchPage.total, searchPage };
  },
  staleTime: 0,
  gcTime: 0,
  head: ({ loaderData }) =>
    publicArchiveHead(
      "editorial",
      {
        staging: import.meta.env.VITE_STAGING_MODE === "true",
        presentation: import.meta.env.VITE_PRESENTATION_MODE === "true",
        development: import.meta.env.DEV,
      },
      Boolean(loaderData?.items.length),
      loaderData?.searchPage?.page ?? 1,
      Boolean(loaderData?.query),
    ),
  component: BlogPage,
});

function BlogPage() {
  const { items, query, total, searchPage } = Route.useLoaderData();
  return (
    <PublicArticleList
      items={items}
      kind="editorial"
      query={query}
      total={total}
      pagination={
        searchPage
          ? {
              page: searchPage.page,
              totalPages: searchPage.totalPages,
              startIndex: (searchPage.page - 1) * searchPage.pageSize,
            }
          : undefined
      }
    />
  );
}
