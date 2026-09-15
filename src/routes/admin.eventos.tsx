import { createFileRoute } from "@tanstack/react-router";
import { listAdminEvents } from "../admin/event-functions";
import { EventList } from "../components/admin/EventList";
import { AdminFailure, AdminLoading } from "../components/admin/common";

export const Route = createFileRoute("/admin/eventos")({
  loader: () => listAdminEvents(),
  staleTime: 0,
  gcTime: 0,
  head: () => ({ meta: [{ title: "Eventos — MM Editorial" }] }),
  component: Page,
  pendingComponent: AdminLoading,
  errorComponent: () => <AdminFailure />,
});
function Page() {
  const result = Route.useLoaderData();
  return result.ok ? (
    <EventList data={result.data} />
  ) : (
    <AdminFailure message={result.error.message} />
  );
}
