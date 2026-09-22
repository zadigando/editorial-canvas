import { createFileRoute } from "@tanstack/react-router";
import { getAdminHomeCaseCuration, listAdminCases } from "../admin/case-functions";
import { CaseList } from "../components/admin/CaseList";
import { HomeCaseCurationPanel } from "../components/admin/HomeCaseCurationPanel";
import { AdminFailure, AdminLoading } from "../components/admin/common";

export const Route = createFileRoute("/admin/cases")({
  loader: async () => {
    // Client decision (Marta, review round): the public Home now renders a
    // curated Cases section again (see routes/index.tsx), so "Cases
    // selecionados na Home" is actionable once more — always loaded.
    const [cases, curation] = await Promise.all([listAdminCases(), getAdminHomeCaseCuration()]);
    return { cases, curation };
  },
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: "Cases — MM Editorial" }] }),
  component: Page,
  pendingComponent: AdminLoading,
  errorComponent: () => <AdminFailure />,
});
function Page() {
  const { cases, curation } = Route.useLoaderData();
  if (!cases.ok) return <AdminFailure message={cases.error.message} />;
  return (
    <>
      <CaseList data={cases.data} />
      {curation.ok ? (
        <HomeCaseCurationPanel initial={curation.data} />
      ) : (
        <AdminFailure message={curation.error.message} />
      )}
    </>
  );
}
