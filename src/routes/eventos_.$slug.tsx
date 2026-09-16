import { createFileRoute, notFound } from "@tanstack/react-router";
import { loadPublicEvent } from "../public-events/load";
import { PublicEventPage } from "../public-events/EventPage";
import { eventHead } from "../public-events/seo";
import documentCss from "../rendering/editorial-document/editorial-document.css?url";

export const Route = createFileRoute("/eventos_/$slug")({
  loader: async ({ params }) => {
    const item = await loadPublicEvent(`/eventos/${params.slug}`);
    if (!item) throw notFound();
    return item;
  },
  staleTime: 0,
  gcTime: 0,
  head: ({ loaderData }) =>
    loaderData
      ? {
          ...eventHead(loaderData, {
            staging: import.meta.env.VITE_STAGING_MODE === "true",
            presentation: import.meta.env.VITE_PRESENTATION_MODE === "true",
          }),
          links: [{ rel: "stylesheet", href: documentCss }],
        }
      : { meta: [{ name: "robots", content: "noindex, nofollow" }] },
  component: EventDetail,
});

function EventDetail() {
  return <PublicEventPage item={Route.useLoaderData()} />;
}
