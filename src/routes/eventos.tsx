import { createFileRoute } from "@tanstack/react-router";
import { getEvents } from "@/cms";
import { ThreadRule } from "@/components/editorial/EditorialThread";
import { NarrativeSection } from "@/components/editorial/NarrativeSection";
import { SampleTag } from "@/components/editorial/SampleNotice";
import { formatDateRange, isUpcoming } from "@/lib/format";

export const Route = createFileRoute("/eventos")({
  loader: () => getEvents(),
  head: () => ({
    meta: [
      { title: "Eventos — MM Editorial" },
      {
        name: "description",
        content: "Eventos acompanhados e produzidos pela MM Editorial ao lado de seus clientes.",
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
  const featured = upcoming[0] ?? past[0];

  const groups = [
    { label: "Próximos", items: upcoming.filter((e) => e.id !== featured?.id) },
    { label: "Passados", items: past.filter((e) => e.id !== featured?.id) },
  ].filter((group) => group.items.length > 0);

  return (
    <main className="shell py-20 md:py-28">
      <ThreadRule index="04" label="Agenda" />
      <h1 className="display-xl mt-8">Eventos</h1>

      {featured ? (
        <NarrativeSection
          index="04"
          label={upcoming[0]?.id === featured.id ? "Próximo" : "Em destaque"}
          width="split"
          aside={
            <div className="flex flex-wrap items-center gap-4 border-t border-rule pt-4">
              <SampleTag show={featured.isSampleContent} />
            </div>
          }
        >
          <p className="meta">
            {formatDateRange(featured.startDate, featured.endDate) ?? "Data a confirmar"}
          </p>
          <h2 className="display-lg mt-4">{featured.title}</h2>
          {featured.location ? <p className="meta mt-3">{featured.location}</p> : null}
        </NarrativeSection>
      ) : null}

      {groups.map((group) => (
        <section key={group.label} className="mt-20">
          <ThreadRule index="04" label={group.label} />
          <ul className="mt-8 border-t border-rule">
            {group.items.map((item) => (
              <li
                key={item.id}
                className="thread-hover-row editorial-grid border-b border-rule py-10"
              >
                <p className="meta col-span-4 lg:col-span-3">
                  {formatDateRange(item.startDate, item.endDate) ?? "Data a confirmar"}
                </p>
                <div className="col-span-4 md:col-span-6 lg:col-span-7">
                  <h2 className="display-md">{item.title}</h2>
                  {item.location ? <p className="meta mt-3">{item.location}</p> : null}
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
