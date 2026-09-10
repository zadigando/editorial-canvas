import { createFileRoute } from "@tanstack/react-router";
import { openAdminCase } from "../admin/case-functions";
import { CaseEditor } from "../components/admin/CaseEditor";
import { AdminFailure, AdminLoading } from "../components/admin/common";

export const Route = createFileRoute("/admin/cases_/$contentId")({
  loader: ({ params }) => openAdminCase({ data: { id: params.contentId } }),
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: "Editar case — MM Editorial" }] }),
  component: Page,
  pendingComponent: AdminLoading,
  errorComponent: () => <AdminFailure />,
});
function Page() {
  const result = Route.useLoaderData();
  return result.ok ? (
    <CaseEditor key={result.data.id} initial={result.data} />
  ) : (
    <AdminFailure message={result.error.message} />
  );
}
