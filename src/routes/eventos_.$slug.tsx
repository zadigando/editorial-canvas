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
  head: ({ loaderData }) => {
    if (!loaderData) return { meta: [{ name: "robots", content: "noindex, nofollow" }] };
    const head = eventHead(loaderData, {
      staging: import.meta.env.VITE_STAGING_MODE === "true",
      presentation: import.meta.env.VITE_PRESENTATION_MODE === "true",
    });
    // Preserve every link eventHead() already produced (canonical when
    // applicable) and only ADD the route's own stylesheet — same merge
    // pattern already used correctly by blog_.$slug.tsx/releases_.$slug.tsx.
    // Same bug class as cases_.$slug.tsx (SEO Slice 3): this route
    // previously replaced `links` outright, silently dropping the
    // canonical <link> the SEO builder computed.
    return {
      ...head,
      links: [...head.links, { rel: "stylesheet", href: documentCss }],
    };
  },
  component: EventDetail,
});

function EventDetail() {
  return <PublicEventPage item={Route.useLoaderData()} />;
}
