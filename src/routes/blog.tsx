import { createFileRoute } from "@tanstack/react-router";
import { ChapterInProgress } from "@/components/editorial/ChapterInProgress";
import { buildPageMeta } from "@/seo/meta";

export const Route = createFileRoute("/blog")({
  head: () => ({
    // Chapter placeholder, no substantive content yet — noindex, follow
    // (see src/seo/indexability.ts) until the route carries real posts.
    ...buildPageMeta({
      title: "Blog — MM Editorial",
      description: "O pensamento da MM Editorial sobre comunicação, imprensa, reputação e mercado.",
      indexability: "PUBLIC_NOINDEX",
    }),
  }),
  component: BlogPage,
});

function BlogPage() {
  return <ChapterInProgress index="05" label="Pensamento" title="Blog" />;
}
