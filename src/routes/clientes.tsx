import { createFileRoute } from "@tanstack/react-router";
import { getClients } from "@/cms";
import { ThreadRule } from "@/components/editorial/EditorialThread";
import { NarrativeSection } from "@/components/editorial/NarrativeSection";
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
  const [featured, ...rest] = clients;

  return (
    <main className="shell py-20 md:py-28">
      <ThreadRule index="01" label="Arquivo" />
      <h1 className="display-xl mt-8">Clientes</h1>
      <p className="lede mt-8 max-w-2xl text-muted-foreground">
        Estrutura próxima de grandes histórias. Relação, setor e contexto — não uma parede de logos.
      </p>

      {featured ? (
        <NarrativeSection
          index="01"
          label="Relação em destaque"
          width="split"
          aside={
            <div className="space-y-4">
              {featured.summary ? (
                <p className="body-text text-muted-foreground">{featured.summary}</p>
              ) : null}
              <div className="flex flex-wrap items-center gap-4 border-t border-rule pt-4">
                <SampleTag show={featured.isSampleContent} />
                {featured.relationshipLabel ? (
                  <span className="meta">{featured.relationshipLabel}</span>
                ) : null}
              </div>
            </div>
          }
        >
          <p className="meta">{featured.sector ?? "Cliente"}</p>
          <h2 className="display-lg mt-4">{featured.name}</h2>
        </NarrativeSection>
      ) : null}

      {rest.length > 0 ? (
        <ul className="mt-4 border-t border-rule">
          {rest.map((client) => (
            <li
              key={client.id}
              className="thread-hover-row editorial-grid items-baseline border-b border-rule py-10"
            >
              <h2 className="display-lg col-span-4 md:col-span-4 lg:col-span-6">{client.name}</h2>
              {client.sector ? (
                <p className="meta col-span-4 md:col-span-2 lg:col-span-4">{client.sector}</p>
              ) : null}
              <div className="col-span-4 md:col-span-6 lg:col-span-2 lg:justify-self-end">
                <SampleTag show={client.isSampleContent} />
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </main>
  );
}
