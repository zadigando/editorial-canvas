import { createFileRoute } from "@tanstack/react-router";
import { openAdminEvent } from "../admin/event-functions";
import { EventEditor } from "../components/admin/EventEditor";
import { AdminFailure, AdminLoading } from "../components/admin/common";

export const Route = createFileRoute("/admin/eventos_/$contentId")({
  loader: ({ params }) => openAdminEvent({ data: { id: params.contentId } }),
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: "Editar evento — MM Editorial" }] }),
  component: Page,
  pendingComponent: AdminLoading,
  errorComponent: () => <AdminFailure />,
});
function Page() {
  const result = Route.useLoaderData();
  return result.ok ? (
    <EventEditor key={result.data.id} initial={result.data} />
  ) : (
    <AdminFailure message={result.error.message} />
  );
}
