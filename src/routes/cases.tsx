import { createFileRoute } from "@tanstack/react-router";
import { loadPublicCases } from "../public-cases/load";
import { PublicCaseList } from "../public-cases/CasePage";
import { caseArchiveHead } from "../public-cases/seo";

export const Route = createFileRoute("/cases")({
  loader: () => loadPublicCases(),
  staleTime: 0,
  gcTime: 0,
  head: ({ loaderData }) =>
    caseArchiveHead(
      {
        staging: import.meta.env.VITE_STAGING_MODE === "true",
        presentation: import.meta.env.VITE_PRESENTATION_MODE === "true",
        development: import.meta.env.DEV,
      },
      Boolean(loaderData?.length),
    ),
  component: CasesPage,
});

function CasesPage() {
  return <PublicCaseList items={Route.useLoaderData()} />;
}
