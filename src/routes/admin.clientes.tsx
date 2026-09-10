import { createFileRoute } from "@tanstack/react-router";
import { listAdminOrganizations } from "../admin/organization-functions";
import { OrganizationList } from "../components/admin/OrganizationList";
import { AdminFailure, AdminLoading } from "../components/admin/common";

export const Route = createFileRoute("/admin/clientes")({
  loader: () => listAdminOrganizations(),
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: "Clientes — MM Editorial" }] }),
  component: Page,
  pendingComponent: AdminLoading,
  errorComponent: () => <AdminFailure />,
});

function Page() {
  const result = Route.useLoaderData();
  return result.ok ? (
    <OrganizationList data={result.data} />
  ) : (
    <AdminFailure message={result.error.message} />
  );
}
