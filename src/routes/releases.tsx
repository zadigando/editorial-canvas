import { createFileRoute } from "@tanstack/react-router";
import { ChapterInProgress } from "@/components/editorial/ChapterInProgress";
import { ReleasesReviewPage } from "../presentation/article-review/ReleasesReviewPage";
import reviewCss from "../presentation/article-review/releases-review.css?url";
import { buildPageMeta } from "@/seo/meta";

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
  head: () => {
    // Production shows the ChapterInProgress placeholder — PUBLIC_NOINDEX
    // until real releases are authorized. DEV additionally renders the
    // review index (unpublished content), so it needs the stronger
    // REVIEW_NOINDEX directive; appended last, it wins over the base
    // "robots" entry above it (see docs/SEO.md on head-merge order).
    const { meta, links } = buildPageMeta({
      title: "Releases — MM Editorial",
      description:
        "Newsroom da MM Editorial: releases e notícias produzidas para clientes e para a agência.",
      indexability: "PUBLIC_NOINDEX",
      staging: import.meta.env.VITE_STAGING_MODE === "true",
    });
    return {
      meta: [
        ...meta,
        ...(import.meta.env.DEV
          ? [{ name: "robots", content: "noindex, nofollow, noarchive" }]
          : []),
      ],
      links: import.meta.env.DEV ? [...links, { rel: "stylesheet", href: reviewCss }] : links,
    };
  },
  component: ReleasesPage,
});

function ReleasesPage() {
  const releases = Route.useLoaderData();
  if (import.meta.env.DEV && releases) return <ReleasesReviewPage releases={releases} />;
  return <ChapterInProgress index="03" label="Newsroom" title="Releases" />;
}
