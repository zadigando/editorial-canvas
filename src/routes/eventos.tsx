import { createFileRoute } from "@tanstack/react-router";
import { loadPublicEvents } from "../public-events/load";
import { PublicEventList } from "../public-events/EventPage";
import { eventArchiveHead } from "../public-events/seo";

export const Route = createFileRoute("/eventos")({
  loader: () => loadPublicEvents(),
  staleTime: 0,
  gcTime: 0,
  head: ({ loaderData }) =>
    eventArchiveHead(
      {
        staging: import.meta.env.VITE_STAGING_MODE === "true",
        presentation: import.meta.env.VITE_PRESENTATION_MODE === "true",
        development: import.meta.env.DEV,
      },
      Boolean(loaderData?.length),
    ),
  component: EventosPage,
});

function EventosPage() {
  return <PublicEventList items={Route.useLoaderData()} />;
}
