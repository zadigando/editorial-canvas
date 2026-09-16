import { createFileRoute } from "@tanstack/react-router";
import { loadPublicOrganizations } from "../public-organizations/load";
import { PublicOrganizationList } from "../public-organizations/OrganizationPage";
import { organizationArchiveHead } from "../public-organizations/seo";

export const Route = createFileRoute("/clientes")({
  loader: () => loadPublicOrganizations(),
  staleTime: 0,
  gcTime: 0,
  head: ({ loaderData }) =>
    organizationArchiveHead(
      {
        staging: import.meta.env.VITE_STAGING_MODE === "true",
        presentation: import.meta.env.VITE_PRESENTATION_MODE === "true",
        development: import.meta.env.DEV,
      },
      Boolean(loaderData?.length),
    ),
  component: ClientesPage,
});

function ClientesPage() {
  return <PublicOrganizationList items={Route.useLoaderData()} />;
}
