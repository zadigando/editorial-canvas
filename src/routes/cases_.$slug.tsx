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
  head: ({ loaderData }) => {
    if (!loaderData) return { meta: [{ name: "robots", content: "noindex, nofollow" }] };
    const head = caseHead(loaderData, {
      staging: import.meta.env.VITE_STAGING_MODE === "true",
      presentation: import.meta.env.VITE_PRESENTATION_MODE === "true",
    });
    // Preserve every link caseHead() already produced (canonical when
    // applicable) and only ADD the route's own stylesheet — same merge
    // pattern already used correctly by blog_.$slug.tsx/releases_.$slug.tsx.
    // A prior version of this route replaced `links` outright here,
    // silently dropping the canonical <link> the SEO builder computed.
    return {
      ...head,
      links: [...head.links, { rel: "stylesheet", href: documentCss }],
    };
  },
  component: CaseDetail,
});

function CaseDetail() {
  return <PublicCasePage item={Route.useLoaderData()} />;
}
