import { createFileRoute } from "@tanstack/react-router";
import { ChapterInProgress } from "@/components/editorial/ChapterInProgress";
import { buildPageMeta } from "@/seo/meta";

export const Route = createFileRoute("/clientes")({
  head: () => ({
    // Chapter placeholder, no substantive content yet — noindex, follow
    // (see src/seo/indexability.ts) until the route carries real clients.
    ...buildPageMeta({
      title: "Clientes — MM Editorial",
      description:
        "Arquivo de clientes da MM Editorial: histórico, setores e as histórias construídas ao longo de mais de uma década.",
      indexability: "PUBLIC_NOINDEX",
      staging: import.meta.env.VITE_STAGING_MODE === "true",
    }),
  }),
  component: ClientesPage,
});

function ClientesPage() {
  return <ChapterInProgress index="01" label="Arquivo" title="Clientes" />;
}
