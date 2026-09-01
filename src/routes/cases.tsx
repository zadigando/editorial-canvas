import { createFileRoute } from "@tanstack/react-router";
import { getCases } from "@/cms";
import { CaseResultsDisclosure } from "@/components/editorial/CaseResultsDisclosure";
import { ThreadRule } from "@/components/editorial/EditorialThread";
import { NarrativeSection } from "@/components/editorial/NarrativeSection";
import { SampleTag } from "@/components/editorial/SampleNotice";
import { formatDate } from "@/lib/format";

export const Route = createFileRoute("/cases")({
  loader: () => getCases(),
  head: () => ({
    meta: [
      { title: "Cases — MM Editorial" },
      {
        name: "description",
        content:
          "Repertório da MM Editorial: cases de comunicação corporativa e assessoria de imprensa.",
      },
      { property: "og:title", content: "Cases — MM Editorial" },
      {
        property: "og:description",
        content: "Repertório e histórias construídas pela MM Editorial.",
      },
    ],
  }),
  component: CasesPage,
});

function CasesPage() {
  const cases = Route.useLoaderData();
  const [featured, ...rest] = cases;

  return (
    <main className="shell py-20 md:py-28">
      <ThreadRule index="02" label="Repertório" />
      <h1 className="display-xl mt-8">Cases</h1>

      {featured ? (
        <NarrativeSection
          index="02"
          label="Em destaque"
          width="split"
          aside={
            <div className="space-y-4">
              {featured.summary ? (
                <p className="body-text text-muted-foreground">{featured.summary}</p>
              ) : null}
              <div className="flex flex-wrap items-center gap-4 border-t border-rule pt-4">
                <SampleTag show={featured.isSampleContent} />
                {featured.publishedAt ? (
                  <span className="meta">{formatDate(featured.publishedAt)}</span>
                ) : null}
              </div>
            </div>
          }
        >
          <p className="meta">CASE{featured.year ? ` — ${featured.year}` : ""}</p>
          <h2 className="display-lg mt-4">{featured.title}</h2>
        </NarrativeSection>
      ) : null}

      {rest.length > 0 ? (
        <>
          <ThreadRule index="02" label="Arquivo" className="mt-4" />
          <div className="editorial-grid mt-12">
            {rest.map((item, index) => (
              <article
                key={item.id}
                className={
                  index % 3 === 0
                    ? "col-span-4 md:col-span-6 lg:col-span-7"
                    : "col-span-4 md:col-span-3 lg:col-span-5"
                }
              >
                <div className="thread-hover border-t border-rule pt-4">
                  <p className="meta">CASE{item.year ? ` — ${item.year}` : ""}</p>
                  <h2 className="display-md mt-4">{item.title}</h2>
                  {item.summary ? (
                    <p className="body-text mt-4 max-w-xl text-muted-foreground">{item.summary}</p>
                  ) : null}
                  <div className="mt-6 flex items-center gap-4">
                    <SampleTag show={item.isSampleContent} />
                    {item.publishedAt ? (
                      <span className="meta">{formatDate(item.publishedAt)}</span>
                    ) : null}
                  </div>
                </div>
                <CaseResultsDisclosure metrics={item.metrics} results={item.results} />
              </article>
            ))}
          </div>
        </>
      ) : null}
    </main>
  );
}
