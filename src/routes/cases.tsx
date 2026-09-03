import { createFileRoute } from "@tanstack/react-router";
import { ChapterInProgress } from "@/components/editorial/ChapterInProgress";

export const Route = createFileRoute("/cases")({
  head: () => ({
    meta: [
      { title: "Cases — MM Editorial" },
      {
        name: "description",
        content:
          "Repertório da MM Editorial: cases de comunicação corporativa e assessoria de imprensa.",
      },
      { property: "og:title", content: "Cases — MM Editorial" },
      {
        property: "og:description",
        content: "Repertório e histórias construídas pela MM Editorial.",
      },
    ],
  }),
  component: CasesPage,
});

function CasesPage() {
  return <ChapterInProgress index="02" label="Repertório" title="Cases" />;
}
