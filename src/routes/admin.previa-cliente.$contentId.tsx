import { createFileRoute, Link } from "@tanstack/react-router";
import { previewAdminOrganization } from "../admin/organization-functions";
import { PublicOrganizationPage } from "../public-organizations/OrganizationPage";
import { AdminFailure, AdminLoading } from "../components/admin/common";
import { defaultFilters } from "../admin/contracts";

export const Route = createFileRoute("/admin/previa-cliente/$contentId")({
  validateSearch: (search: Record<string, unknown>) => ({
    version:
      Number.isSafeInteger(Number(search["version"])) && Number(search["version"]) > 0
        ? Number(search["version"])
        : 0,
  }),
  loaderDeps: ({ search }) => ({ version: search.version }),
  loader: ({ params, deps }) =>
    previewAdminOrganization({ data: { id: params.contentId, expectedVersion: deps.version } }),
  staleTime: Infinity,
  gcTime: 0,
  shouldReload: false,
  head: () => ({
    meta: [
      { title: "Prévia privada — Cliente | MM Editorial" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Preview,
  pendingComponent: AdminLoading,
  errorComponent: () => <AdminFailure />,
});

function Preview() {
  const result = Route.useLoaderData();
  const params = Route.useParams();
  if (!result.ok) return <AdminFailure message={result.error.message} />;
  return (
    <>
      <aside className="border-y border-rule py-4 text-sm">
        <strong>Prévia privada — esta organização ainda pode não estar publicada.</strong>
        <p className="mt-2 text-muted-foreground">
          Esta aba mostra a versão salva ao abrir a prévia.
        </p>
        <Link
          to="/admin/clientes/$contentId"
          params={params}
          search={defaultFilters}
          className="mt-3 inline-block underline"
        >
          Abrir editor nesta aba
        </Link>
      </aside>
      <PublicOrganizationPage
        organization={{
          path: result.data.publicPath,
          name: result.data.name,
          summary: result.data.summary || null,
          sector: result.data.sector || null,
          mmRelationship: result.data.mmRelationship,
          logo: result.data.logo,
          highlights: result.data.highlights,
          // Preview already saves before opening — this is the current
          // SAVED DRAFT body, never the previously published revision, so
          // an unpublished body change is visible here before publication.
          body: result.data.body,
          publishedAt: result.data.savedAt,
          updatedAt: result.data.savedAt,
          ...(result.data.servingOrigin ? { servingOrigin: result.data.servingOrigin } : {}),
        }}
      />
    </>
  );
}
