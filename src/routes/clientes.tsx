import { createFileRoute } from "@tanstack/react-router";
import { ChapterInProgress } from "@/components/editorial/ChapterInProgress";

export const Route = createFileRoute("/clientes")({
  head: () => ({
    meta: [
      { title: "Clientes — MM Editorial" },
      {
        name: "description",
        content:
          "Arquivo de clientes da MM Editorial: histórico, setores e as histórias construídas ao longo de mais de uma década.",
      },
      { property: "og:title", content: "Clientes — MM Editorial" },
      {
        property: "og:description",
        content: "Histórico e repertório de clientes da MM Editorial.",
      },
    ],
  }),
  component: ClientesPage,
});

function ClientesPage() {
  return <ChapterInProgress index="01" label="Arquivo" title="Clientes" />;
}
