import { createFileRoute } from "@tanstack/react-router";
import { ChapterInProgress } from "@/components/editorial/ChapterInProgress";
import { ReleasesReviewPage } from "../presentation/article-review/ReleasesReviewPage";
import reviewCss from "../presentation/article-review/releases-review.css?url";

export const Route = createFileRoute("/releases")({
  loader: async () => {
    if (!import.meta.env.DEV) return null;
    const { loadReleasesReview } = await import("../presentation/article-review/registry");
    const result = await loadReleasesReview({
      development: import.meta.env.DEV,
      now: new Date().toISOString(),
    });
    if (!result.ok) throw new Error(`Releases review withheld: ${result.reason}`);
    return result.value;
  },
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
      ...(import.meta.env.DEV ? [{ name: "robots", content: "noindex, nofollow, noarchive" }] : []),
    ],
    links: import.meta.env.DEV ? [{ rel: "stylesheet", href: reviewCss }] : [],
  }),
  component: ReleasesPage,
});

function ReleasesPage() {
  const releases = Route.useLoaderData();
  if (import.meta.env.DEV && releases) return <ReleasesReviewPage releases={releases} />;
  return <ChapterInProgress index="03" label="Newsroom" title="Releases" />;
}
