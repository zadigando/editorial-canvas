import { createFileRoute } from "@tanstack/react-router";
import { getCases } from "@/cms";
import { ThreadRule } from "@/components/editorial/EditorialThread";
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

  return (
    <main className="shell py-20 md:py-28">
      <ThreadRule index="02" label="Repertório" />
      <h1 className="display-xl mt-8">Cases</h1>

      <div className="editorial-grid mt-20">
        {cases.map((item, index) => (
          <article
            key={item.id}
            className={
              index % 3 === 0
                ? "col-span-4 md:col-span-6 lg:col-span-7"
                : "col-span-4 md:col-span-3 lg:col-span-5"
            }
          >
            <div className="border-t border-rule pt-4">
              <p className="meta">
                CASE{item.year ? ` — ${item.year}` : ""}
              </p>
              <h2 className="display-md mt-4">{item.title}</h2>
              {item.summary ? (
                <p className="body-text mt-4 max-w-xl text-muted-foreground">
                  {item.summary}
                </p>
              ) : null}
              <div className="mt-6 flex items-center gap-4">
                <SampleTag show={item.isSampleContent} />
                {item.publishedAt ? (
                  <span className="meta">{formatDate(item.publishedAt)}</span>
                ) : null}
              </div>
            </div>
          </article>
        ))}
      </div>
    </main>
  );
}
