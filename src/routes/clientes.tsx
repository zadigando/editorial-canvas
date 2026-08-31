import { createFileRoute } from "@tanstack/react-router";
import { getClients } from "@/cms";
import { ThreadRule } from "@/components/editorial/EditorialThread";
import { SampleTag } from "@/components/editorial/SampleNotice";

export const Route = createFileRoute("/clientes")({
  loader: () => getClients(),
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
  const clients = Route.useLoaderData();

  return (
    <main className="shell py-20 md:py-28">
      <ThreadRule index="01" label="Arquivo" />
      <h1 className="display-xl mt-8">Clientes</h1>
      <p className="lede mt-8 max-w-2xl text-muted-foreground">
        Estrutura próxima de grandes histórias. Relação, setor e contexto — não
        uma parede de logos.
      </p>

      <ul className="mt-20 border-t border-rule">
        {clients.map((client) => (
          <li
            key={client.id}
            className="editorial-grid items-baseline border-b border-rule py-10"
          >
            <h2 className="display-lg col-span-4 md:col-span-4 lg:col-span-6">
              {client.name}
            </h2>
            {client.sector ? (
              <p className="meta col-span-4 md:col-span-2 lg:col-span-4">
                {client.sector}
              </p>
            ) : null}
            <div className="col-span-4 md:col-span-6 lg:col-span-2 lg:justify-self-end">
              <SampleTag show={client.isSampleContent} />
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
