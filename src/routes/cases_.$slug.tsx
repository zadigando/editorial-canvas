import { createFileRoute, notFound } from "@tanstack/react-router";
import { loadPublicCase } from "../public-cases/load";
import { PublicCasePage } from "../public-cases/CasePage";
import { caseHead } from "../public-cases/seo";
import documentCss from "../rendering/editorial-document/editorial-document.css?url";

export const Route = createFileRoute("/cases_/$slug")({
  loader: async ({ params }) => {
    const item = await loadPublicCase(`/cases/${params.slug}`);
    if (!item) throw notFound();
    return item;
  },
  staleTime: 0,
  gcTime: 0,
  head: ({ loaderData }) =>
    loaderData
      ? {
          ...caseHead(loaderData, {
            staging: import.meta.env.VITE_STAGING_MODE === "true",
            presentation: import.meta.env.VITE_PRESENTATION_MODE === "true",
          }),
          links: [{ rel: "stylesheet", href: documentCss }],
        }
      : { meta: [{ name: "robots", content: "noindex, nofollow" }] },
  component: CaseDetail,
});

function CaseDetail() {
  return <PublicCasePage item={Route.useLoaderData()} />;
}
