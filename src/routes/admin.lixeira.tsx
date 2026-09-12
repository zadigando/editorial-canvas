import { createFileRoute } from "@tanstack/react-router";
import { listAdminTrash } from "../admin/trash-functions";
import { TrashPage } from "../components/admin/TrashPage";
import { AdminFailure, AdminLoading } from "../components/admin/common";

export const Route = createFileRoute("/admin/lixeira")({
  loader: () => listAdminTrash(),
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: "Lixeira — MM Editorial" }] }),
  component: Page,
  pendingComponent: AdminLoading,
  errorComponent: () => <AdminFailure />,
});

function Page() {
  const result = Route.useLoaderData();
  return result.ok ? (
    <TrashPage data={result.data} />
  ) : (
    <AdminFailure message={result.error.message} />
  );
}
