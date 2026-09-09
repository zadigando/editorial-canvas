import { ArticleContent } from "../rendering/article/ArticleContent";
import type { PublicArticle, PublicArticleItem } from "./contracts";
import { ThreadRule } from "../components/editorial/EditorialThread";

export function PublicArticlePage({ article }: { article: PublicArticle }) {
  return (
    <main className="shell py-12 md:py-20">
      <div className="mx-auto max-w-[850px]">
        <a
          href={article.kind === "release" ? "/releases" : "/blog"}
          className="mb-8 inline-block text-sm underline underline-offset-4"
        >
          {article.kind === "release" ? "Releases" : "Blog"}
        </a>
        <ArticleContent
          title={article.title}
          summary={article.summary}
          byline={article.byline}
          document={article.document}
          mediaResolver={() => null}
          renderUnavailableMedia={() => (
            <p className="border border-rule p-4 text-sm">Imagem indisponível.</p>
          )}
        />
      </div>
    </main>
  );
}
export function PublicArticleList({
  items,
  kind,
}: {
  items: PublicArticleItem[];
  kind: "release" | "editorial";
}) {
  return (
    <main className="shell py-20 md:py-28">
      <ThreadRule
        index={kind === "release" ? "03" : "05"}
        label={kind === "release" ? "Newsroom" : "Pensamento"}
      />
      <h1 className="display-xl mt-8">{kind === "release" ? "Releases" : "Blog"}</h1>
      <p className="mt-4 text-sm text-muted-foreground">Até 50 publicações mais recentes.</p>
      <ul className="mt-10 max-w-4xl divide-y divide-rule border-y border-rule">
        {items.map((item) => (
          <li key={item.path} className="py-7">
            <h2 className="font-display text-2xl md:text-3xl">
              <a href={item.path} className="hover:text-brand-accent">
                {item.title}
              </a>
            </h2>
            {item.summary && (
              <p className="mt-3 max-w-3xl leading-relaxed text-muted-foreground">{item.summary}</p>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
