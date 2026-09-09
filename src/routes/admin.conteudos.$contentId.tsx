import { createFileRoute } from "@tanstack/react-router";
import { openAdminDraft } from "../admin/functions";
import { DraftEditor } from "../components/admin/DraftEditor";
import { AdminFailure, AdminLoading } from "../components/admin/common";

export const Route = createFileRoute("/admin/conteudos/$contentId")({
  loader: ({ params }) => openAdminDraft({ data: { id: params.contentId } }),
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: "Editar conteúdo — MM Editorial" }] }),
  component: Page,
  pendingComponent: AdminLoading,
  errorComponent: () => <AdminFailure />,
});
function Page() {
  const result = Route.useLoaderData();
  const search = Route.useSearch();
  // Only a deliberate reload inside the editor replaces its local form state.
  return result.ok ? (
    <DraftEditor key={result.data.id} initial={result.data} filters={search} />
  ) : (
    <AdminFailure message={result.error.message} />
  );
}
