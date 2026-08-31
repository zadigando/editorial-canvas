import { createFileRoute } from "@tanstack/react-router";
import { getReleases } from "@/cms";
import { ThreadRule } from "@/components/editorial/EditorialThread";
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

  return (
    <main className="shell py-20 md:py-28">
      <ThreadRule index="03" label="Newsroom" />
      <h1 className="display-xl mt-8">Releases</h1>

      <ul className="mt-20 border-t border-rule">
        {releases.map((item) => (
          <li key={item.id} className="editorial-grid border-b border-rule py-10">
            <p className="meta col-span-4 lg:col-span-2">
              {formatDate(item.publishedAt) ?? "RELEASE"}
            </p>
            <div className="col-span-4 md:col-span-6 lg:col-span-8">
              <h2 className="display-md">{item.title}</h2>
              {item.summary ? (
                <p className="body-text mt-3 max-w-2xl text-muted-foreground">
                  {item.summary}
                </p>
              ) : null}
            </div>
            <div className="col-span-4 lg:col-span-2 lg:justify-self-end">
              <SampleTag show={item.isSampleContent} />
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
