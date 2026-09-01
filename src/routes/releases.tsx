import { createFileRoute } from "@tanstack/react-router";
import { getReleases } from "@/cms";
import { ThreadRule } from "@/components/editorial/EditorialThread";
import { NarrativeSection } from "@/components/editorial/NarrativeSection";
import { SampleTag } from "@/components/editorial/SampleNotice";
import { formatDate } from "@/lib/format";

export const Route = createFileRoute("/releases")({
  loader: () => getReleases(),
  head: () => ({
    meta: [
      { title: "Releases — MM Editorial" },
      {
        name: "description",
        content:
          "Newsroom da MM Editorial: releases e notícias produzidas para clientes e para a agência.",
      },
      { property: "og:title", content: "Releases — MM Editorial" },
      {
        property: "og:description",
        content: "Releases e notícias publicadas pela MM Editorial.",
      },
    ],
  }),
  component: ReleasesPage,
});

function ReleasesPage() {
  const releases = Route.useLoaderData();
  const [featured, ...rest] = releases;

  return (
    <main className="shell py-20 md:py-28">
      <ThreadRule index="03" label="Newsroom" />
      <h1 className="display-xl mt-8">Releases</h1>

      {featured ? (
        <NarrativeSection
          index="03"
          label="Em destaque"
          width="split"
          aside={
            <div className="space-y-4">
              {featured.summary ? (
                <p className="body-text text-muted-foreground">{featured.summary}</p>
              ) : null}
              <div className="flex flex-wrap items-center gap-4 border-t border-rule pt-4">
                <SampleTag show={featured.isSampleContent} />
              </div>
            </div>
          }
        >
          <p className="meta">
            {formatDate(featured.publishedAt) ?? "RELEASE"}
            {featured.category ? ` — ${featured.category}` : ""}
          </p>
          <h2 className="display-lg mt-4">{featured.title}</h2>
        </NarrativeSection>
      ) : null}

      {rest.length > 0 ? (
        <>
          <ThreadRule index="03" label="Arquivo" className="mt-4" />
          <ul className="mt-8 border-t border-rule">
            {rest.map((item) => (
              <li
                key={item.id}
                className="thread-hover-row editorial-grid border-b border-rule py-10"
              >
                <p className="meta col-span-4 lg:col-span-2">
                  {formatDate(item.publishedAt) ?? "RELEASE"}
                </p>
                <div className="col-span-4 md:col-span-6 lg:col-span-8">
                  <h2 className="display-md">{item.title}</h2>
                  {item.summary ? (
                    <p className="body-text mt-3 max-w-2xl text-muted-foreground">{item.summary}</p>
                  ) : null}
                </div>
                <div className="col-span-4 lg:col-span-2 lg:justify-self-end">
                  <SampleTag show={item.isSampleContent} />
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </main>
  );
}
