import { createFileRoute } from "@tanstack/react-router";
import { ChapterInProgress } from "@/components/editorial/ChapterInProgress";

export const Route = createFileRoute("/blog")({
  head: () => ({
    meta: [
      { title: "Blog — MM Editorial" },
      {
        name: "description",
        content: "O pensamento da MM Editorial sobre comunicação, imprensa, reputação e mercado.",
      },
      { property: "og:title", content: "Blog — MM Editorial" },
      {
        property: "og:description",
        content: "Artigos e análises da MM Editorial.",
      },
    ],
  }),
  component: BlogPage,
});

function BlogPage() {
  return <ChapterInProgress index="05" label="Pensamento" title="Blog" />;
}
