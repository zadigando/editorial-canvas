import { createFileRoute } from "@tanstack/react-router";
import { listAdminCases } from "../admin/case-functions";
import { CaseList } from "../components/admin/CaseList";
import { AdminFailure, AdminLoading } from "../components/admin/common";

export const Route = createFileRoute("/admin/cases")({
  loader: () => listAdminCases(),
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: "Cases — MM Editorial" }] }),
  component: Page,
  pendingComponent: AdminLoading,
  errorComponent: () => <AdminFailure />,
});
function Page() {
  const result = Route.useLoaderData();
  return result.ok ? (
    <CaseList data={result.data} />
  ) : (
    <AdminFailure message={result.error.message} />
  );
}
