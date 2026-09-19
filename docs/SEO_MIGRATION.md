# SEO_MIGRATION.md — WordPress → new-site URL migration plan

This document is a **procedure**, not a mapping. It does not contain the ~1,292-entry legacy URL
inventory or any redirect rules — those require the actual legacy URL export, which this pass did
not perform (see `<wordpress_migration_context>` in the brief: no bulk archive crawl, no redirect
activation now). What follows is what must happen, in what order, before cutover — so a future
migration pass doesn't have to re-derive the plan from scratch.

## Current state

- **Legacy WordPress URLs** are generally root-level (e.g.
  `/foton-amplia-rede-em-quase-130-e-chega-a-77-concessionarias-no-brasil/` — this exact shape is
  already modeled and verified in the codebase: `article.publicUrl.canonicalPath` in
  `src/content/domain/archive.ts`, confirmed live via
  `tests/article-review.test.ts`: `"legacy source path remains independent of the review route"`).
- **New-site article territory** is `/releases/<slug>` (`src/routes/releases_.$slug.tsx`). A real
  published Release now serves its public detail page there in production; the DEV-only review
  scaffolding for the three unpublished fixture articles (see `docs/ARTICLE_REVIEW_VERTICAL.md` /
  `docs/RELEASES_REVIEW_SYSTEM.md`) only applies to slugs with no matching published article, and
  only outside production.
- **The canonical relationship between the two is intentionally unresolved.** The three review
  articles have no canonical `<link>` today (verified: `tests/seo-routes.test.ts`,
  `"review article route is unchanged"`), and this pass did not establish either the legacy path or
  the new `/releases/<slug>` path as canonical for them.
- `PublicUrl` (`src/content/domain/archive.ts`) already models `legacyPaths?: string[]` alongside
  `canonicalPath`; that specific field remains unpopulated and unread. The actual redirect
  mechanism (below) uses a separate, already-working path instead.

## Current status: legacy-alias redirect mechanism (SEO Slice 4)

**The redirect mechanism itself now exists in application code and is production-ready — the
mapping data does not.** Every content domain's canonical-URL table already had an `is_primary`
column (`1` = current primary path, `0` = a legacy alias); no schema migration was required to add
this. All four current CMS domains are supported: Article, Organization, Case, Event.

- A legacy path is stored as a non-primary alias row (`is_primary = 0`) alongside its content's
  real primary canonical path — the primary row is never mutated or replaced.
- An alias resolves in exactly **one hop** to whatever is currently the primary path (never
  alias-to-alias), and only when the resolved content is genuinely public right now — a draft,
  withdrawn, or orphaned alias never redirects.
- A request for a registered alias returns HTTP `301` (GET and HEAD both), with the original query
  string preserved. Real application routes and special endpoints (`/robots.txt`, `/sitemap.xml`,
  media delivery, `/api/*`) always win before the alias fallback is even attempted.
- Aliases are never sitemap URLs — only `is_primary = 1` rows are (see `docs/SEO.md`'s "Legacy URL
  aliases" section for the full mechanism).
- **What this does NOT do yet:** import any real WordPress content, or populate a single real
  legacy pathname. The ~1,292-entry inventory and the old→new mapping below are still entirely
  future work — the mechanism is simply ready to receive that mapping once it exists, one
  `reserveXLegacyAlias()` call per imported item, with no per-URL redirect rule ever hand-coded in
  source. Content/URL migration (this document), DNS preparation, and public-mode deployment
  (`docs/SEO.md`) remain three separate, independent concerns — none of this implies DNS or
  Cloudflare cutover work has happened.

## Why the canonical decision is deliberately deferred

Establishing `/releases/<slug>` as canonical now would silently commit the business to abandoning
~1,292 historical root-level URLs' search equity before anyone has verified:

1. which of those URLs are worth preserving at all (some may be genuinely obsolete/duplicate/thin),
2. whether the new URL scheme (`/releases/<slug>`) is even the final one for all content types
   (cases, events, and blog posts don't have a detail-route URL scheme decided yet either — see
   `PENDING_CONTENT.md` §5, "Case detail pages: Unknown / not built"),
3. whether some legacy URLs should keep their exact root-level path instead of moving under
   `/releases/`.

Committing early would also mean re-litigating a "final" canonical later, which is worse for search
equity than staying unresolved a bit longer.

## Pre-cutover requirements (in order)

1. **Complete old URL inventory.** Export every live WordPress URL (all ~1,292 posts/releases,
   not just the 3 already verified) with at minimum: URL, post ID, publish date, current HTTP
   status, and whether it currently has any inbound external links/rank (Search Console data, if
   available, is the best source for "worth preserving").
2. **Exact old → new mapping**, one row per legacy URL, one of:
   - `redirect: <new-path>` — content is migrating, new URL is `<new-path>`;
   - `redirect: <same-path>` — content keeps its exact legacy path (no `/releases/` prefix);
   - `consolidate: <new-path>` — several legacy URLs merge into one new page (state which one is
     canonical and which are its redirect sources);
   - `delete: true` — genuinely obsolete/duplicate/no-value content; **do not** redirect this to the
     Homepage or a category page (that reads as a soft-404 to both users and Google) — let it 404.
3. **Identify true deletions** explicitly, separate from the redirect map — don't let "no clear new
   home" silently default to "redirect to `/releases`" or "redirect to `/`."
4. **Identify URLs whose path should remain unchanged** — not everything necessarily needs to move
   under `/releases/`; a root-level path can stay root-level if that's the better long-term URL.
5. Only after 1–4 are settled: assign the real canonical `<link>` on each new page and remove the
   `REVIEW_NOINDEX` policy from what becomes production content (via `src/seo/indexability.ts` /
   `src/seo/meta.ts` — the architecture in `docs/SEO.md` already supports this without new code, just
   flipping a route's declared `indexability`).

## Redirect rules (for the future cutover implementation)

- One-to-one **permanent** redirects (301/308) where a URL's path genuinely changes — never a
  blanket redirect of unrelated legacy pages to the Homepage.
- No redirect chains: if `A → B → C`, fix the source to `A → C` directly.
- Preserve query parameters only when they carry real meaning for the destination (e.g. pagination
  state that still applies) — drop tracking-only params rather than propagate them forever.
- Update **internal** links to point at final destinations directly, not through a redirect — an
  internal link through a redirect is pure waste.
- Redirect implementation is now application code (`src/server.ts` + the legacy-alias mechanism
  described above), not a hosting/edge (Cloudflare) concern — no Cloudflare redirect-rule
  configuration is needed or used for this. Preserve the exact legacy pathname as the alias
  whenever possible (`redirect: <same-path>`); otherwise the imported item gets a new primary path
  and the old pathname becomes its alias — either way, a deterministic one-hop `301`, never a
  blanket redirect to the Homepage, and never hundreds of individually hand-coded redirect rules in
  source.

## Canonical rules (post-cutover)

- The final canonical for each migrated page must match its assigned destination URL from the
  mapping in step 2 above — no ambiguity between "the redirect target" and "the canonical."
- `/sitemap.xml` and internal links must agree with the final canonical set. Stable routes come
  from `SITE_ROUTES` (`src/seo/sitemap.ts`); CMS-backed detail URLs (Organizations/Cases/Releases/
  Blog/Events) are already derived live, at request time, from the same publication-head state the
  public site itself reads (`src/server/editorial/sitemap.ts`) — never hand-maintained. Only
  `is_primary = 1` (current canonical) paths are ever included — a legacy alias is never a sitemap
  URL.
- Legacy and new URLs must not both remain live/indexable after cutover — the legacy URL redirects,
  it does not coexist as a second copy of the content.

## Sitemap cutover

- The post-cutover sitemap should contain only final, canonical, `publicationApproved` URLs — no
  review/unapproved content, matching the existing indexability policy (`docs/SEO.md`).
- CMS-backed detail URLs are already generated dynamically at request time from live publication
  state — nothing to regenerate by hand. Only stable-route additions/removals need a `SITE_ROUTES`
  edit in `src/seo/sitemap.ts`.

## Validation checklist (for whoever executes the cutover)

- [ ] Status-code checks: every mapped legacy URL returns the expected redirect status (301/308),
      not 200/404/302.
- [ ] No redirect chains (each legacy URL resolves in exactly one hop).
- [ ] Canonical checks: every migrated page's `<link rel="canonical">` matches its own URL (self-
      referencing) and matches the sitemap entry for that content.
- [ ] Sitemap validation: valid XML, absolute URLs, no duplicates, no noindex/review URLs present
      (the existing `tests/seo-sitemap.test.ts` pattern extends directly to this).
- [ ] Search Console steps — see below.

## Search Console readiness (cannot be performed locally — not claimed as done)

- [ ] Verify the `mmeditorial.com.br` domain property in Google Search Console (only meaningful
      once DNS cutover has actually happened — see `src/config/site.ts`'s DNS_CUTOVER note).
- [ ] Submit `https://mmeditorial.com.br/sitemap.xml` after cutover.
- [ ] Inspect the Homepage URL in URL Inspection.
- [ ] Inspect a representative sample of migrated Release URLs.
- [ ] Monitor the Page Indexing report for unexpected exclusions.
- [ ] Monitor the Sitemaps report for processing errors.
- [ ] Monitor the Structured Data report (WebSite, Organization, Article/NewsArticle,
      BreadcrumbList) for warnings.
- [ ] Inspect Google's *selected* canonical vs. the *declared* canonical on a sample of pages —
      they should match; if Google is selecting a different canonical, that's a signal something in
      the mapping is wrong.
- [ ] Monitor Crawl Stats / 404 and redirect-error reports in the weeks after cutover.
- [ ] Request re-indexing only for priority URLs (the Homepage, and a handful of the
      highest-value migrated pages) — not a bulk re-index request for all ~1,292 URLs.
- [ ] Monitor traffic/ranking trends for 4–8 weeks post-migration; a temporary dip is normal, a
      sustained drop on specific high-value pages is a signal to re-check that page's redirect/
      canonical.

None of the above has been performed as part of this pass — this is the checklist for the actual
cutover, executed by whoever has Search Console access at that time.
