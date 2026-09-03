import { createFileRoute } from "@tanstack/react-router";
import { ChapterInProgress } from "@/components/editorial/ChapterInProgress";

export const Route = createFileRoute("/eventos")({
  head: () => ({
    meta: [
      { title: "Eventos — MM Editorial" },
      {
        name: "description",
        content: "Eventos acompanhados e produzidos pela MM Editorial ao lado de seus clientes.",
      },
      { property: "og:title", content: "Eventos — MM Editorial" },
      {
        property: "og:description",
        content: "Agenda e memória de eventos da MM Editorial.",
      },
    ],
  }),
  component: EventosPage,
});

function EventosPage() {
  return <ChapterInProgress index="04" label="Agenda" title="Eventos" />;
}
