import { createFileRoute } from "@tanstack/react-router";
import { ChapterInProgress } from "@/components/editorial/ChapterInProgress";
import { buildPageMeta } from "@/seo/meta";

export const Route = createFileRoute("/cases")({
  head: () => ({
    // Chapter placeholder, no substantive content yet — noindex, follow
    // (see src/seo/indexability.ts) until the route carries real cases.
    ...buildPageMeta({
      title: "Cases — MM Editorial",
      description:
        "Repertório da MM Editorial: cases de comunicação corporativa e assessoria de imprensa.",
      indexability: "PUBLIC_NOINDEX",
      staging: import.meta.env.VITE_STAGING_MODE === "true",
    }),
  }),
  component: CasesPage,
});

function CasesPage() {
  return <ChapterInProgress index="02" label="Repertório" title="Cases" />;
}
