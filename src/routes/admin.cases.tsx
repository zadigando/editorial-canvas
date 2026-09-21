import { createFileRoute } from "@tanstack/react-router";
import { getAdminHomeCaseCuration, listAdminCases } from "../admin/case-functions";
import { CaseList } from "../components/admin/CaseList";
import { HomeCaseCurationPanel } from "../components/admin/HomeCaseCurationPanel";
import { AdminFailure, AdminLoading } from "../components/admin/common";

/**
 * The public Home currently renders no Cases section at all (see
 * routes/index.tsx's own "saíram da composição" note), so "Cases
 * selecionados na Home" is not actionable today — changing it produces no
 * visible effect. Hidden here at the route level rather than removed: the
 * component, its persistence, the admin/server operations, contracts and
 * any already-saved curation are all untouched. Flip this back to true to
 * restore the panel (and its loader request below) if Home ever gains a
 * Cases section again.
 */
const SHOW_HOME_CASE_CURATION = false;

export const Route = createFileRoute("/admin/cases")({
  loader: async () => {
    const [cases, curation] = await Promise.all([
      listAdminCases(),
      SHOW_HOME_CASE_CURATION ? getAdminHomeCaseCuration() : Promise.resolve(null),
    ]);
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
      {curation ? (
        curation.ok ? (
          <HomeCaseCurationPanel initial={curation.data} />
        ) : (
          <AdminFailure message={curation.error.message} />
        )
      ) : null}
    </>
  );
}
