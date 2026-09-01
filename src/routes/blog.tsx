import { createFileRoute } from "@tanstack/react-router";
import { getPosts } from "@/cms";
import { ThreadRule } from "@/components/editorial/EditorialThread";
import { NarrativeSection } from "@/components/editorial/NarrativeSection";
import { SampleTag } from "@/components/editorial/SampleNotice";
import { formatDate } from "@/lib/format";

export const Route = createFileRoute("/blog")({
  loader: () => getPosts(),
  head: () => ({
    meta: [
      { title: "Blog — MM Editorial" },
      {
        name: "description",
        content: "O pensamento da MM Editorial sobre comunicação, imprensa, reputação e mercado.",
      },
      { property: "og:title", content: "Blog — MM Editorial" },
      {
        property: "og:description",
        content: "Artigos e análises da MM Editorial.",
      },
    ],
  }),
  component: BlogPage,
});

function BlogPage() {
  const posts = Route.useLoaderData();
  const [featured, ...rest] = posts;

  return (
    <main className="shell py-20 md:py-28">
      <ThreadRule index="05" label="Pensamento" />
      <h1 className="display-xl mt-8">Blog</h1>

      {featured ? (
        <NarrativeSection
          index="05"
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
          <p className="meta">ARTIGO{featured.category ? ` — ${featured.category}` : ""}</p>
          <h2 className="display-lg mt-4">{featured.title}</h2>
        </NarrativeSection>
      ) : null}

      {rest.length > 0 ? (
        <>
          <ThreadRule index="05" label="Arquivo" className="mt-4" />
          <div className="editorial-grid mt-12">
            {rest.map((post) => (
              <article key={post.id} className="col-span-4 md:col-span-3 lg:col-span-6">
                <div className="thread-hover border-t border-rule pt-4">
                  <p className="meta">ARTIGO{post.category ? ` — ${post.category}` : ""}</p>
                  <h2 className="display-md mt-4">{post.title}</h2>
                  {post.summary ? (
                    <p className="body-text mt-4 max-w-xl text-muted-foreground">{post.summary}</p>
                  ) : null}
                  <div className="mt-6 flex items-center gap-4">
                    <SampleTag show={post.isSampleContent} />
                    {post.publishedAt ? (
                      <span className="meta">{formatDate(post.publishedAt)}</span>
                    ) : null}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </>
      ) : null}
    </main>
  );
}
