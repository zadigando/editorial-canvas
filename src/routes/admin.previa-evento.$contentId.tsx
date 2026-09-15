import { createFileRoute, Link } from "@tanstack/react-router";
import { previewAdminEvent } from "../admin/event-functions";
import { AdminFailure, AdminLoading } from "../components/admin/common";
import { nativeMediaUrl } from "../admin/media";
import { occurrenceLabel } from "../admin/event-format";
import { EditorialDocumentRenderer } from "../rendering/editorial-document/EditorialDocumentRenderer";
import { createNativeMediaResolver } from "../rendering/editorial-document/resolve-native-media";
import { defaultFilters } from "../admin/contracts";
import "../rendering/editorial-document/editorial-document.css";

export const Route = createFileRoute("/admin/previa-evento/$contentId")({
  validateSearch: (search: Record<string, unknown>) => ({
    version:
      Number.isSafeInteger(Number(search["version"])) && Number(search["version"]) > 0
        ? Number(search["version"])
        : 0,
  }),
  loaderDeps: ({ search }) => ({ version: search.version }),
  loader: ({ params, deps }) =>
    previewAdminEvent({ data: { id: params.contentId, version: deps.version } }),
  staleTime: Infinity,
  gcTime: 0,
  shouldReload: false,
  head: () => ({
    meta: [
      { title: "Prévia privada — Evento | MM Editorial" },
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
  const item = result.data;
  const resolver = item.servingOrigin ? createNativeMediaResolver(item.servingOrigin) : () => null;
  return (
    <div className="mx-auto max-w-[720px] py-10">
      <aside className="border-y border-rule py-4 text-sm">
        <strong>Prévia privada — este evento não tem página pública ainda (ver Slice D).</strong>
        <p className="mt-2 text-muted-foreground">
          Esta tela mostra exatamente o conteúdo salvo ao abrir a prévia, em formato de revisão
          interna. Ela não representa o desenho final da futura página pública de eventos.
        </p>
        <Link
          to="/admin/eventos/$contentId"
          params={params}
          search={defaultFilters}
          className="mt-3 inline-block underline"
        >
          Abrir editor nesta aba
        </Link>
      </aside>
      <article className="mt-8">
        <p className="meta text-brand-accent">
          {occurrenceLabel(item.occurrence)}
          {item.location ? ` · ${item.location}` : ""}
        </p>
        <h1 className="mt-3 font-display text-4xl">{item.title}</h1>
        {item.summary ? <p className="mt-4 text-lg text-muted-foreground">{item.summary}</p> : null}
        {item.organizationRefs.length ? (
          <ul className="mt-4 flex flex-wrap gap-2 text-sm text-muted-foreground">
            {item.organizationRefs.map((reference) => {
              const option = item.organizationOptions.find(
                (candidate) => candidate.id === reference.organizationId,
              );
              return (
                <li key={`${reference.organizationId}:${reference.role}`}>
                  {option?.name ?? "Organização indisponível"}
                </li>
              );
            })}
          </ul>
        ) : null}
        {item.cover ? (
          <img
            src={nativeMediaUrl(item.servingOrigin ?? "", item.cover.mediaId)}
            alt={item.cover.alt}
            className="mt-6 w-full"
          />
        ) : null}
        <div className="mt-8">
          {item.document.blocks.length ? (
            <EditorialDocumentRenderer
              document={item.document}
              mediaResolver={resolver}
              renderUnavailableMedia={() => (
                <p className="border border-rule p-4 text-sm leading-relaxed text-muted-foreground">
                  Imagem ainda indisponível nesta revisão.
                </p>
              )}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              O corpo deste rascunho ainda está vazio.
            </p>
          )}
        </div>
      </article>
    </div>
  );
}
