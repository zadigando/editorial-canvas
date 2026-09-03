import { createFileRoute } from "@tanstack/react-router";
import { ChapterInProgress } from "@/components/editorial/ChapterInProgress";

export const Route = createFileRoute("/releases")({
  head: () => ({
    meta: [
      { title: "Releases — MM Editorial" },
      {
        name: "description",
        content:
          "Newsroom da MM Editorial: releases e notícias produzidas para clientes e para a agência.",
      },
      { property: "og:title", content: "Releases — MM Editorial" },
      {
        property: "og:description",
        content: "Releases e notícias publicadas pela MM Editorial.",
      },
    ],
  }),
  component: ReleasesPage,
});

function ReleasesPage() {
  return <ChapterInProgress index="03" label="Newsroom" title="Releases" />;
}
