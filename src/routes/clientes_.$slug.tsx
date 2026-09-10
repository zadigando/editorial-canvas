import { createFileRoute, notFound } from "@tanstack/react-router";
import { loadPublicOrganization } from "../public-organizations/load";
import { PublicOrganizationPage } from "../public-organizations/OrganizationPage";
import { organizationHead } from "../public-organizations/seo";

export const Route = createFileRoute("/clientes_/$slug")({
  loader: async ({ params }) => {
    const item = await loadPublicOrganization(`/clientes/${params.slug}`);
    if (!item) throw notFound();
    return item;
  },
  staleTime: 0,
  gcTime: 0,
  head: ({ loaderData }) =>
    loaderData
      ? organizationHead(loaderData, {
          staging: import.meta.env.VITE_STAGING_MODE === "true",
          presentation: import.meta.env.VITE_PRESENTATION_MODE === "true",
        })
      : { meta: [{ name: "robots", content: "noindex, nofollow" }] },
  component: OrganizationDetail,
});

function OrganizationDetail() {
  return <PublicOrganizationPage organization={Route.useLoaderData()} />;
}
