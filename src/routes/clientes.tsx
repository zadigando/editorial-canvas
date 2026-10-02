import { createFileRoute, redirect, stripSearchParams } from "@tanstack/react-router";
import {
  loadPublicOrganizations,
  loadPublicOrganizationsSearchPage,
} from "../public-organizations/load";
import { PublicOrganizationList } from "../public-organizations/OrganizationPage";
import { organizationArchiveHead } from "../public-organizations/seo";

function normalizePage(raw: unknown): number {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 1 ? n : 1;
}
function normalizeQueryParam(raw: unknown): string {
  return typeof raw === "string" ? raw.slice(0, 200) : "";
}

export const Route = createFileRoute("/clientes")({
  validateSearch: (search: Record<string, unknown>) => ({
    page: normalizePage(search["page"]),
    q: normalizeQueryParam(search["q"]),
  }),
  search: { middlewares: [stripSearchParams({ page: 1, q: "" })] },
  loaderDeps: ({ search }) => ({ page: search.page, q: search.q }),
  loader: async ({ deps }) => {
    const query = deps.q.trim();
    if (!query) return { items: await loadPublicOrganizations(), query, searchPage: null };
    const searchPage = await loadPublicOrganizationsSearchPage(query, deps.page);
    if (searchPage.totalPages > 0 && searchPage.page > searchPage.totalPages) {
      throw redirect({ to: "/clientes", search: { page: searchPage.totalPages, q: deps.q } });
    }
    return { items: searchPage.items, query, searchPage };
  },
  staleTime: 0,
  gcTime: 0,
  head: ({ loaderData }) =>
    organizationArchiveHead(
      {
        staging: import.meta.env.VITE_STAGING_MODE === "true",
        presentation: import.meta.env.VITE_PRESENTATION_MODE === "true",
        development: import.meta.env.DEV,
      },
      Boolean(loaderData?.items.length),
      Boolean(loaderData?.query),
    ),
  component: ClientesPage,
});

function ClientesPage() {
  const { items, query, searchPage } = Route.useLoaderData();
  return (
    <PublicOrganizationList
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
