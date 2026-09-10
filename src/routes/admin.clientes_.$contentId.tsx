import { createFileRoute } from "@tanstack/react-router";
import { openAdminOrganization } from "../admin/organization-functions";
import { OrganizationEditor } from "../components/admin/OrganizationEditor";
import { AdminFailure, AdminLoading } from "../components/admin/common";

export const Route = createFileRoute("/admin/clientes_/$contentId")({
  loader: ({ params }) => openAdminOrganization({ data: { id: params.contentId } }),
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: "Editar cliente — MM Editorial" }] }),
  component: Page,
  pendingComponent: AdminLoading,
  errorComponent: () => <AdminFailure />,
});

function Page() {
  const result = Route.useLoaderData();
  return result.ok ? (
    <OrganizationEditor key={result.data.id} initial={result.data} />
  ) : (
    <AdminFailure message={result.error.message} />
  );
}
