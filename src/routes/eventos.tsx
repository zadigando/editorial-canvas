import { createFileRoute } from "@tanstack/react-router";
import { getEvents } from "@/cms";
import { ThreadRule } from "@/components/editorial/EditorialThread";
import { SampleTag } from "@/components/editorial/SampleNotice";
import { formatDateRange, isUpcoming } from "@/lib/format";

export const Route = createFileRoute("/eventos")({
  loader: () => getEvents(),
  head: () => ({
    meta: [
      { title: "Eventos — MM Editorial" },
      {
        name: "description",
        content:
          "Eventos acompanhados e produzidos pela MM Editorial ao lado de seus clientes.",
      },
      { property: "og:title", content: "Eventos — MM Editorial" },
      {
        property: "og:description",
        content: "Agenda e memória de eventos da MM Editorial.",
      },
    ],
  }),
  component: EventosPage,
});

function EventosPage() {
  const events = Route.useLoaderData();
  const upcoming = events.filter((e) => isUpcoming(e.startDate));
  const past = events.filter((e) => !isUpcoming(e.startDate));

  return (
    <main className="shell py-20 md:py-28">
      <ThreadRule index="04" label="Agenda" />
      <h1 className="display-xl mt-8">Eventos</h1>

      {[
        { label: "Próximos", items: upcoming },
        { label: "Passados", items: past },
      ]
        .filter((group) => group.items.length > 0)
        .map((group) => (
          <section key={group.label} className="mt-20">
            <ThreadRule label={group.label} />
            <ul className="mt-8 border-t border-rule">
              {group.items.map((item) => (
                <li key={item.id} className="editorial-grid border-b border-rule py-10">
                  <p className="meta col-span-4 lg:col-span-3">
                    {formatDateRange(item.startDate, item.endDate) ?? "Data a confirmar"}
                  </p>
                  <div className="col-span-4 md:col-span-6 lg:col-span-7">
                    <h2 className="display-md">{item.title}</h2>
                    {item.location ? (
                      <p className="meta mt-3">{item.location}</p>
                    ) : null}
                  </div>
                  <div className="col-span-4 lg:col-span-2 lg:justify-self-end">
                    <SampleTag show={item.isSampleContent} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
    </main>
  );
}
