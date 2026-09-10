import { createFileRoute, Link } from "@tanstack/react-router";
import { previewAdminCase } from "../admin/case-functions";
import { PublicCasePage } from "../public-cases/CasePage";
import { AdminFailure, AdminLoading } from "../components/admin/common";
import { defaultFilters } from "../admin/contracts";
import "../rendering/editorial-document/editorial-document.css";

export const Route = createFileRoute("/admin/previa-case/$contentId")({
  validateSearch: (search: Record<string, unknown>) => ({
    version:
      Number.isSafeInteger(Number(search["version"])) && Number(search["version"]) > 0
        ? Number(search["version"])
        : 0,
  }),
  loaderDeps: ({ search }) => ({ version: search.version }),
  loader: ({ params, deps }) =>
    previewAdminCase({ data: { id: params.contentId, version: deps.version } }),
  staleTime: Infinity,
  gcTime: 0,
  shouldReload: false,
  head: () => ({
    meta: [
      { title: "Prévia privada — Case | MM Editorial" },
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
        <strong>Prévia privada — este case ainda pode não estar publicado.</strong>
        <p className="mt-2 text-muted-foreground">
          Esta aba mostra exatamente a versão salva ao abrir a prévia.
        </p>
        <Link
          to="/admin/cases/$contentId"
          params={params}
          search={defaultFilters}
          className="mt-3 inline-block underline"
        >
          Abrir editor nesta aba
        </Link>
      </aside>
      <PublicCasePage
        item={{
          path: result.data.publicPath,
          title: result.data.title,
          summary: result.data.summary || null,
          year: result.data.year || null,
          cover: result.data.cover,
          organizations: result.data.organizationRefs.map((reference) => ({
            ...reference,
            displayName:
              result.data.organizationOptions.find((item) => item.id === reference.organizationId)
                ?.name ?? "Organização",
            publicPath: null,
          })),
          document: result.data.document,
          publishedAt: result.data.savedAt,
          updatedAt: result.data.savedAt,
          ...(result.data.servingOrigin ? { servingOrigin: result.data.servingOrigin } : {}),
        }}
      />
    </>
  );
}
