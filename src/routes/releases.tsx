import { createFileRoute, redirect, stripSearchParams } from "@tanstack/react-router";
import { ReleasesReviewPage } from "../presentation/article-review/ReleasesReviewPage";
import reviewCss from "../presentation/article-review/releases-review.css?url";

import {
  loadPublicArticles,
  loadPublicArticlesPage,
  loadPublicArticlesSearchPage,
} from "../public-editorial/load";
import { PublicArticleList } from "../public-editorial/ArticlePage";
import { publicArchiveHead } from "../public-editorial/seo";

/** Malformed, zero, negative or fractional page search input is normalized
 * to 1 — the archive page is route/search state (never React useState), and
 * this is the one place that ever interprets raw, untrusted search input. */
function normalizePage(raw: unknown): number {
  const n = Number(raw);
  return Number.isSafeInteger(n) && n >= 1 ? n : 1;
}

/** Hard-capped, trimmed-for-blankness-check (but not trimmed in the URL
 * itself — a user's exact typed text is preserved verbatim for re-display
 * in the search input) raw query string. A non-string/absent `q` is simply
 * "no search", same as an empty string. */
function normalizeQueryParam(raw: unknown): string {
  return typeof raw === "string" ? raw.slice(0, 200) : "";
}

export const Route = createFileRoute("/releases")({
  validateSearch: (search: Record<string, unknown>) => ({
    page: normalizePage(search["page"]),
    q: normalizeQueryParam(search["q"]),
  }),
  // Page 1 is the clean canonical /releases URL — this strips `?page=1` from
  // every generated navigation (our own pagination links and the
  // out-of-range redirect below alike), never just the ones that remember to
  // omit it by hand. An empty `q` is stripped the same way, so a cleared
  // search returns to the exact same clean URLs as before this feature.
  search: { middlewares: [stripSearchParams({ page: 1, q: "" })] },
  loaderDeps: ({ search }) => ({ page: search.page, q: search.q }),
  loader: async ({ deps }) => {
    const query = deps.q.trim();
    const page = query
      ? await loadPublicArticlesSearchPage("release", query, deps.page)
      : await loadPublicArticlesPage("release", deps.page);
    // Out-of-range normalization (shared by both the normal archive and
    // search results): a real archive with real pages never shows a
    // misleadingly empty page merely because a visitor requested one past
    // the end — redirect to the last valid page instead. This is also what
    // satisfies "reset to page 1 when q changes" for the one case that
    // actually needs active correction (a stale `page` value combined with
    // a brand-new, shorter `q`) — a fresh search never includes `page` in
    // the first place, so it already lands on page 1 without this. Zero
    // results (totalPages === 0) is a different case entirely — see the
    // empty-state doc comment on PublicArticleList — and is deliberately
    // left alone here: there is no "last valid page" to redirect to.
    if (page.totalPages > 0 && page.page > page.totalPages) {
      throw redirect({ to: "/releases", search: { page: page.totalPages, q: deps.q } });
    }
    // DEV-only WordPress-review fixtures are a separate, internal tool
    // entirely unrelated to this client-facing search feature — left
    // completely untouched by `q` (still every published Release,
    // regardless of any active search).
    if (!import.meta.env.DEV) return { page, review: null, query };
    // DEV-only review fixtures must be deduplicated against every currently
    // published Release, not just the ones on this one archive page — a
    // fixture colliding with a Release sitting on a different page would
    // otherwise incorrectly still appear here. This full (bounded, capped)
    // read is exactly the pre-existing loadPublicArticles call, kept
    // side-by-side purely for this DEV-only purpose; it never influences the
    // real page's items/total/totalPages above.
    const allPublished = await loadPublicArticles("release");
    const { loadReleasesReview } = await import("../presentation/article-review/registry");
    const result = await loadReleasesReview({
      development: import.meta.env.DEV,
      now: new Date().toISOString(),
    });
    if (!result.ok) throw new Error(`Releases review withheld: ${result.reason}`);
    const { deduplicateReview } = await import("../presentation/article-review/deduplicate");
    return { page, review: deduplicateReview(result.value, allPublished), query };
  },
  staleTime: 0,
  gcTime: 0,
  head: ({ loaderData }) => {
    const { meta, links } = publicArchiveHead(
      "release",
      {
        staging: import.meta.env.VITE_STAGING_MODE === "true",
        presentation: import.meta.env.VITE_PRESENTATION_MODE === "true",
        development: import.meta.env.DEV,
      },
      Boolean(loaderData?.page.total),
      loaderData?.page.page ?? 1,
      Boolean(loaderData?.query),
    );
    return {
      meta,
      links: import.meta.env.DEV ? [...links, { rel: "stylesheet", href: reviewCss }] : links,
    };
  },
  component: ReleasesPage,
});

function ReleasesPage() {
  const releases = Route.useLoaderData();
  return (
    <>
      <PublicArticleList
        items={releases.page.items}
        kind="release"
        pagination={{
          page: releases.page.page,
          totalPages: releases.page.totalPages,
          startIndex: (releases.page.page - 1) * releases.page.pageSize,
        }}
        query={releases.query}
        total={releases.page.total}
      />
      {import.meta.env.DEV && releases.review && !releases.query && (
        <ReleasesReviewPage releases={releases.review} />
      )}
    </>
  );
}
