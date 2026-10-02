import { createFileRoute, redirect, stripSearchParams } from "@tanstack/react-router";
import { loadPublicCases, loadPublicCasesSearchPage } from "../public-cases/load";
import { PublicCaseList } from "../public-cases/CasePage";
import { caseArchiveHead } from "../public-cases/seo";

function normalizePage(raw: unknown): number {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 1 ? n : 1;
}
function normalizeQueryParam(raw: unknown): string {
  return typeof raw === "string" ? raw.slice(0, 200) : "";
}

export const Route = createFileRoute("/cases")({
  validateSearch: (search: Record<string, unknown>) => ({
    page: normalizePage(search["page"]),
    q: normalizeQueryParam(search["q"]),
  }),
  search: { middlewares: [stripSearchParams({ page: 1, q: "" })] },
  loaderDeps: ({ search }) => ({ page: search.page, q: search.q }),
  loader: async ({ deps }) => {
    const query = deps.q.trim();
    if (!query) return { items: await loadPublicCases(), query, searchPage: null };
    const searchPage = await loadPublicCasesSearchPage(query, deps.page);
    if (searchPage.totalPages > 0 && searchPage.page > searchPage.totalPages) {
      throw redirect({ to: "/cases", search: { page: searchPage.totalPages, q: deps.q } });
    }
    return { items: searchPage.items, query, searchPage };
  },
  staleTime: 0,
  gcTime: 0,
  head: ({ loaderData }) =>
    caseArchiveHead(
      {
        staging: import.meta.env.VITE_STAGING_MODE === "true",
        presentation: import.meta.env.VITE_PRESENTATION_MODE === "true",
        development: import.meta.env.DEV,
      },
      Boolean(loaderData?.items.length),
      Boolean(loaderData?.query),
    ),
  component: CasesPage,
});

function CasesPage() {
  const { items, query, searchPage } = Route.useLoaderData();
  return (
    <PublicCaseList
      items={items}
      query={query}
      total={searchPage?.total}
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
