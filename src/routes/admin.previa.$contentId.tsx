import { createFileRoute, Link } from "@tanstack/react-router";
import { loadAdminPreview } from "../admin/functions";
import { previewMessage } from "../admin/preview";
import { defaultFilters } from "../admin/contracts";
import { formatCalendarDate } from "../lib/format";
import { ArticleContent } from "../rendering/article/ArticleContent";
import { AdminLoading, AdminFailure } from "../components/admin/common";
import "../rendering/editorial-document/editorial-document.css";
import { createNativeMediaResolver } from "../rendering/editorial-document/resolve-native-media";
import { RelatedCases } from "../public-editorial/RelatedCases";

export const Route = createFileRoute("/admin/previa/$contentId")({
  validateSearch: (search: Record<string, unknown>) => ({
    version:
      Number.isSafeInteger(Number(search["version"])) && Number(search["version"]) > 0
        ? Number(search["version"])
        : 0,
  }),
  loaderDeps: ({ search }) => ({ version: search.version }),
  loader: ({ params, deps }) =>
    loadAdminPreview({ data: { id: params.contentId, version: deps.version } }),
  staleTime: Infinity,
  gcTime: 0,
  shouldReload: false,
  head: () => ({
    meta: [
      { title: "Prévia privada — MM Editorial" },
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
  return (
    <>
      <aside className="mb-5 border-y border-rule py-4 text-sm" aria-label="Prévia privada">
        <p className="font-semibold">
          {result.ok ? previewMessage(result.data.situation) : "Prévia privada indisponível"}
        </p>
        {result.ok && (
          <p className="mt-2 leading-relaxed text-muted-foreground">
            Esta aba mostra o conteúdo salvo ao abrir a prévia. Para continuar escrevendo, volte à
            aba do editor.
          </p>
        )}
        <Link
          to="/admin/conteudos/$contentId"
          params={params}
          search={defaultFilters}
          className="mt-3 inline-block underline underline-offset-4"
        >
          Abrir editor nesta aba
        </Link>
      </aside>
      {result.ok ? (
        <>
          {result.data.editorialDate && (
            <p className="mb-5 text-sm text-muted-foreground">
              Data editorial: {formatCalendarDate(result.data.editorialDate)}
            </p>
          )}
          {!result.data.document.blocks.length && (
            <p className="text-sm text-muted-foreground">
              O corpo deste rascunho ainda está vazio.
            </p>
          )}
          <ArticleContent
            title={result.data.title}
            summary={result.data.summary}
            byline={result.data.byline}
            cover={result.data.cover}
            document={result.data.document}
            mediaResolver={
              result.data.servingOrigin
                ? createNativeMediaResolver(result.data.servingOrigin)
                : () => null
            }
            renderUnavailableMedia={({ diagnostics }) => (
              <p className="border border-rule p-4 text-sm leading-relaxed text-muted-foreground">
                {diagnostics.some((item) =>
                  ["IMAGE_ALT_MISSING", "LINKED_IMAGE_ALT_EMPTY"].includes(item.code),
                )
                  ? "Imagem não exibida: informe uma descrição acessível no editor. O arquivo também precisa estar disponível para exibição."
                  : "Imagem ainda indisponível. A referência e a legenda estão preservadas; a integração dos arquivos de mídia será feita em outra etapa."}
              </p>
            )}
          />
          <RelatedCases
            showUnavailable
            items={result.data.caseIds.map((id) => {
              const item = result.data.caseOptions.find((option) => option.id === id);
              return item
                ? {
                    ...item,
                    ...(result.data.servingOrigin
                      ? { servingOrigin: result.data.servingOrigin }
                      : {}),
                  }
                : {
                    id,
                    title: "Case indisponível",
                    summary: null,
                    year: null,
                    path: null,
                    cover: null,
                    organizations: [],
                    available: false,
                  };
            })}
          />
        </>
      ) : (
        <p role="alert" className="py-8 leading-relaxed">
          {result.error.message}
        </p>
      )}
    </>
  );
}
