import { createFileRoute } from "@tanstack/react-router";
import { listAdminContent } from "../admin/functions";
import { ContentList } from "../components/admin/ContentList";
import { AdminFailure, AdminLoading } from "../components/admin/common";

export const Route = createFileRoute("/admin/")({
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => listAdminContent({ data: deps }),
  staleTime: 0,
  gcTime: 0,
  component: Page,
  pendingComponent: AdminLoading,
  errorComponent: () => <AdminFailure />,
});
function Page() {
  const result = Route.useLoaderData();
  const filters = Route.useSearch();
  return result.ok ? (
    <ContentList data={result.data} filters={filters} />
  ) : (
    <AdminFailure message={result.error.message} />
  );
}
