import { createFileRoute } from "@tanstack/react-router";
import { getPosts } from "@/cms";
import { ThreadRule } from "@/components/editorial/EditorialThread";
import { SampleTag } from "@/components/editorial/SampleNotice";
import { formatDate } from "@/lib/format";

export const Route = createFileRoute("/blog")({
  loader: () => getPosts(),
  head: () => ({
    meta: [
      { title: "Blog — MM Editorial" },
      {
        name: "description",
        content:
          "O pensamento da MM Editorial sobre comunicação, imprensa, reputação e mercado.",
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

  return (
    <main className="shell py-20 md:py-28">
      <ThreadRule index="05" label="Pensamento" />
      <h1 className="display-xl mt-8">Blog</h1>

      <div className="editorial-grid mt-20">
        {posts.map((post) => (
          <article key={post.id} className="col-span-4 md:col-span-3 lg:col-span-6">
            <div className="border-t border-rule pt-4">
              <p className="meta">
                ARTIGO{post.category ? ` — ${post.category}` : ""}
              </p>
              <h2 className="display-md mt-4">{post.title}</h2>
              {post.summary ? (
                <p className="body-text mt-4 max-w-xl text-muted-foreground">
                  {post.summary}
                </p>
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
    </main>
  );
}
