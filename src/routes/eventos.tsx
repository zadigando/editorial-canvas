import { createFileRoute } from "@tanstack/react-router";
import { ChapterInProgress } from "@/components/editorial/ChapterInProgress";
import { buildPageMeta } from "@/seo/meta";

export const Route = createFileRoute("/eventos")({
  head: () => ({
    // Chapter placeholder, no substantive content yet — noindex, follow
    // (see src/seo/indexability.ts) until the route carries real events.
    ...buildPageMeta({
      title: "Eventos — MM Editorial",
      description: "Eventos acompanhados e produzidos pela MM Editorial ao lado de seus clientes.",
      indexability: "PUBLIC_NOINDEX",
      staging: import.meta.env.VITE_STAGING_MODE === "true",
    }),
  }),
  component: EventosPage,
});

function EventosPage() {
  return <ChapterInProgress index="04" label="Agenda" title="Eventos" />;
}
