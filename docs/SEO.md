# SEO.md — Technical SEO architecture

Project-level reference for how MM Editorial's technical SEO is implemented today. Read this
alongside `CLAUDE.md` (source-of-truth hierarchy) and `docs/SEO_MIGRATION.md` (WordPress
cutover plan — a separate, deliberately unresolved topic).

## Architecture

```
src/seo/
  site.ts            SITE_ORIGIN, absoluteUrl(), GLOBAL_OG_IMAGE, FAVICON_PATH
  indexability.ts     the one indexing policy (Indexability, robotsContent, isSitemapEligible)
  meta.ts             buildPageMeta() — title/description/robots/OG/canonical for a route
  structured-data.ts  websiteJsonLd(), organizationJsonLd() (Homepage-only)
  article-seo.ts      FUTURE contract for a real public article page — not wired to any route yet
  sitemap.ts          SITE_ROUTES + buildSitemapXml() — single source of truth for public/sitemap.xml
tools/seo/generate-sitemap.ts   writes public/sitemap.xml from src/seo/sitemap.ts (npm run seo:sitemap)
```

Small and proportional to the site on purpose: one indexability policy, one metadata builder, one
sitemap projection. No new runtime dependency was added.

## Indexability policy

Defined once in `src/seo/indexability.ts`, consumed by every route's `head()`. Nothing decides
robots content ad hoc in a component.

| Class | robots meta | Sitemap? | Used by |
|---|---|---|---|
| `PUBLIC_INDEXABLE` | `index, follow, max-image-preview:large` | Yes | `/` |
| `PUBLIC_NOINDEX` | `noindex, follow` | No | `/clientes`, `/cases`, `/eventos`, `/blog`, `/releases` (production) |
| `REVIEW_NOINDEX` | `noindex, nofollow, noarchive` | No | DEV-only `/releases` review index, DEV-only `/releases/$slug` |
| *(not a policy — a status)* | n/a (real 404) | No | unknown routes, `/releases/$slug` in production, unknown review slugs |

`PUBLIC_NOINDEX` intentionally still says `follow`: the page is real and reachable (a thin/
transitional chapter, not a decoy), so link equity should still flow through it even though it's
excluded from the index. `REVIEW_NOINDEX` additionally blocks following and archiving because
review pages must never be discovered, crawled onward from, or cached — they're not just "not
ready," they're not meant to exist publicly at all yet.

robots.txt is **not** used to hide `REVIEW_NOINDEX`/not-available content. A `Disallow` would stop
crawlers from ever reading the page-level `noindex` tag (Google can't act on a noindex it's
forbidden to fetch), and review routes are already environment-gated (`import.meta.env.DEV`,
verified — see "Verified route matrix" below) or resolve to a real 404 in production. There is
nothing public left for robots.txt to additionally hide.

### Verified route matrix

Produced by running the actual app (`vite dev` for behavioral checks, and the real Cloudflare
Worker build via `wrangler dev` against `.output/server` for a production-mode check) and
inspecting real HTTP status + rendered `<head>` — not by reading the route source and assuming.

| Route | Env | HTTP | robots | Canonical | Sitemap |
|---|---|---|---|---|---|
| `/` | any | 200 | `index, follow, max-image-preview:large` | `https://mmeditorial.com.br/` | ✅ |
| `/clientes`, `/cases`, `/eventos`, `/blog` | any | 200 | `noindex, follow` | none | ❌ |
| `/releases` | production | 200 | `noindex, follow` | none | ❌ |
| `/releases` | DEV | 200 | `noindex, nofollow, noarchive` | none | ❌ |
| `/releases/$slug` (3 verified review fixtures) | DEV | 200 | `noindex, nofollow, noarchive` | none (deliberately unresolved) | ❌ |
| `/releases/$slug` (any slug) | production | **404** | n/a | n/a | ❌ |
| unknown path | any | **404** | `noindex, follow` (defense-in-depth) | n/a | ❌ |

**Fixed during this pass:** production `/releases` previously emitted **no** `robots` meta at all
(the old code only added it `...(import.meta.env.DEV ? [...] : [])`), so the production
placeholder was silently indexable. It is now `PUBLIC_NOINDEX` unconditionally, with DEV
escalating to the stronger review directive (see `src/routes/releases.tsx`).

## Head merge behavior (verified empirically)

TanStack Router (`@tanstack/react-router` 1.170.18, pinned) merges `head()` output from root down
to the matched leaf route. For same-key `meta` entries (same `name`/`property`, or the `title` tag),
**the deepest child route wins** — confirmed by curling `/clientes` in `vite dev` and seeing exactly
one `<title>` (the child's, not root's `MM Editorial`) and no duplicate `og:title`. This is also
true *within* a single route's own `meta` array: a later entry with the same key overrides an
earlier one (verified via `/releases` in DEV, where the route's own array declares a baseline
`PUBLIC_NOINDEX` robots entry via `buildPageMeta`, then conditionally appends a stronger DEV-only
`noindex, nofollow, noarchive` entry — the later one wins).

`title`/`meta`/`link` do **not** dedupe across two independent rendering paths — e.g. a `<meta>`
tag rendered inside a component's JSX body is a different mechanism from a route's declared
`head()` array, and the two are not merged/deduped against each other. This was discovered while
building the 404 `noindex`: an initial attempt rendered `<meta name="robots" content="noindex,
follow" />` inside `NotFoundComponent`'s JSX (relying on React 19's head-tag hoisting) and produced
**two** conflicting `<meta name="robots">` tags on the 404 page (root's permissive default plus the
hoisted one). The fix moved the check into root's own `head(ctx)`, using
`ctx.matches.some((m) => m.status === "notFound" || "globalNotFound" in m)` to compute a single
correct robots value for the 404 case. Verified via `curl`: exactly one `robots` meta tag on every
route, DEV and production.

## Title / description strategy

- Every route has a unique, descriptive `<title>` — no generic "Home", no empty title, no shared
  boilerplate.
- Homepage title/description were left exactly as already written
  (`src/routes/index.tsx`) — the actual MM positioning copy, not rewritten for this pass.
- Placeholder routes (Clientes/Cases/Eventos/Blog) keep their existing accurate, conservative
  descriptions — they describe the *section*, not content that doesn't exist yet.
- Review article titles are the exact source headline (`${headline} — Revisão | MM Editorial`),
  never rewritten — protected by `tests/article-review.test.ts` (pre-existing, unmodified here).

## Canonical strategy

`buildPageMeta`'s `PageSeoInput` type makes an invalid combination a compile error: a
`canonicalPath` can only be supplied together with `indexability: "PUBLIC_INDEXABLE"`. Every other
route gets **no** canonical link and **no** `og:url` — not a self-canonical, not a canonical
pointing at the Homepage. Today only `/` is `PUBLIC_INDEXABLE`, so `/` is the only route with a
canonical.

The three DEV review article routes deliberately still have **no** canonical (`releases_.$slug.tsx`
was not touched by this pass — verified via `tests/seo-routes.test.ts`, which asserts the file is
byte-identical in its noindex/canonical behavior to before). Their eventual canonical — the new
`/releases/<slug>` URL, or a preserved legacy path — is a WordPress-migration decision, not a
technical-SEO one. See `docs/SEO_MIGRATION.md`.

`siteConfig.url` (`https://mmeditorial.com.br`) is used as the canonical origin because the
application already treats it as the target origin (`src/config/site.ts`), **not** because DNS
cutover has happened — it explicitly has not (see "Environment & domain caveat" below).

## Open Graph / Twitter

Global fallback, declared once in `src/routes/__root.tsx` so every page — including noindex
placeholders — gets a correct, non-broken social preview if shared directly:

- `og:site_name`, `og:type: website`, `og:locale: pt_BR`
- `og:image` = `public/og-image.png`, with **real, verified** `og:image:width`/`height` (1731×909 —
  checked by inspecting the actual PNG, not assumed; it is *not* literally 1200×630, though it
  shares the same ~1.91:1 aspect ratio) and a factual `og:image:alt` describing only what's visible
  on the card ("MM Editorial — Redação antes de agência.", matching the card's own text exactly).
- `twitter:card: summary_large_image`. No `twitter:site`/`twitter:creator` — no verified social
  handle exists (`siteConfig.socials = []`); an empty/absent handle is correct, not a gap to fill.

The Homepage additionally declares page-specific `twitter:title`/`twitter:description` and its own
`og:url` (via the canonical). Twitter/Facebook's card resolvers fall back to `og:*` for anything not
explicitly set, so omitting per-page Twitter tags on noindex placeholders is intentional, not an
oversight.

## Structured data

`src/seo/structured-data.ts`, wired **only** into the Homepage (`src/routes/index.tsx`) — not the
root layout, so it can never accidentally appear twice or on an unrelated page:

- **WebSite**: `name`, `url`. No `alternateName` — no verified alternate site name exists.
- **Organization**: `name`, `legalName`, `url`, `logo` (a real `ImageObject` with logo-mm.png's
  actual pixel dimensions, 1397×226 — verified, not assumed), `description`, and `taxID` set to the
  CNPJ (`schema.org/taxID`: "The Tax / Fiscal ID of the organization" — the correct, standards-based
  property; verified against schema.org before use, not guessed). **No** `address`, `telephone`,
  `email`, `sameAs`, `founder`, `employee`, `geo`, or `openingHours` — none of that is verified yet
  (`PENDING_CONTENT.md`), and an absent field is preferred over a fabricated one.

Both are embedded via TanStack Router's native `{ "script:ld+json": <object> }` meta entry
(`@tanstack/react-router/headContentUtils.tsx`), which `JSON.stringify`s and HTML-escapes the value
into the `<script type="application/ld+json">` tag itself. No hand-built JSON strings, no
`dangerouslySetInnerHTML` — see `src/seo/structured-data.ts`'s file header for the exact mechanism.

### Article structured data — future contract, not wired in

`src/seo/article-seo.ts` defines `ArticleSeoInput`, `buildArticleMeta()`, `articleJsonLd()` and
`articleBreadcrumbJsonLd()` for a **future authorized public article page**. Nothing in the current
app imports this file — the three DEV review articles use their own, separate
`ArticleDetailViewModel`/`compose.ts` pipeline (`src/presentation/article-review/`), and continue to
render `noindex, nofollow, noarchive` with no canonical, exactly as before this pass.

Design notes, so a future implementer doesn't accidentally weaken these:

- `kind: "release"` → schema.org `NewsArticle` (real news/press-release content);
  `kind: "editorial"` → `Article`. Both are real schema.org types, not chosen for validator appeal.
- `author` is optional and only emitted when the caller supplies a verified `{kind: "person" |
  "institution", name}` — mirrors the existing `Byline` type in
  `src/content/domain/archive.ts`. No author is ever invented.
- `dateModified` is only emitted when the caller supplies one explicitly — never derived from
  `datePublished`.
- `publisher` is always MM Editorial (`organizationRef()`), never the organization the article is
  *about* (e.g. a future ZF/Foton article's publisher is still MM Editorial, not ZF/Foton).
- `articleBreadcrumbJsonLd()` encodes `MM Editorial → Releases/Blog → Article` — a real, stable
  hierarchy — for a future public article page only.

## Favicon & OG image

Both assets were verified present in `public/` and wired:

- `public/favicon.ico` — multi-resolution ICO (16×16, 24×24 PNG-in-ICO), linked via
  `<link rel="icon" href="/favicon.ico">` in root. No apple-touch-icon exists; not invented —
  documented here as optional future polish, per the brief.
- `public/og-image.png` — 1731×909 PNG, verified by inspecting the file (visually and via pixel
  dimensions), matching the site's actual copy exactly.

## Sitemap

`public/sitemap.xml` is a **static, deterministic file**, generated from `src/seo/sitemap.ts`
(`SITE_ROUTES`) by `npm run seo:sitemap` (`tools/seo/generate-sitemap.ts`). It is not built at
request time — this pinned TanStack Start/Nitro version's server-route API wasn't something this
pass wanted to gamble the build on for a sitemap this small; a static file plus a drift test
(`tests/seo-sitemap.test.ts`: "checked-in public/sitemap.xml exactly matches the module output")
is the simplest reliable option and needs no new dependency.

Current content — deliberately just one URL, because only the Homepage is `PUBLIC_INDEXABLE` today:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://mmeditorial.com.br/</loc>
  </url>
</urlset>
```

No `lastmod` — no verified freshness date exists for any entry; a fabricated one would be worse
than none. When the first real CMS-backed public content route ships (an approved release/case/
post), extend `SITE_ROUTES` from the same `publicationApproved` data the CMS gate already uses,
rather than hand-appending URLs forever.

## robots.txt

```
User-agent: *
Allow: /

Sitemap: https://mmeditorial.com.br/sitemap.xml
```

Simplified from the previous file, which had four redundant `User-agent:` groups (Googlebot,
Bingbot, Twitterbot, facebookexternalhit) each saying the same `Allow: /` as the wildcard group —
removed because they added nothing (every one of them "allows" what `*` already allows) and the
brief explicitly says not to enumerate bots without a reason. No `Disallow` anywhere — see
"robots.txt is not used to hide review content" above.

## 404 / error behavior

Verified via a real HTTP request against **the actual production Cloudflare Worker build**
(`wrangler dev` against `.output/server`, not just `vite dev`): an unknown path returns a true
`404` status, not a soft-404 (200 with "not found" copy). `noindex, follow` is additionally emitted
on the 404 page as defense-in-depth (see "Head merge behavior" above for why this had to be
computed inside root's `head()` rather than rendered as a JSX `<meta>` tag).

## Semantic HTML / images

Audited, not redesigned:

- Every route has exactly one screen-reader-visible `<h1>`. The Homepage (`HeroCover.tsx`, not
  touched by this pass) renders several `<h1>` elements in its DOM for a text-crossing entrance
  animation, but every duplicate carries `aria-hidden` (either directly or via an `aria-hidden="true"`
  ancestor) — only one is ever exposed to assistive tech or (per Google's own guidance, which treats
  multiple `<h1>`s as a non-issue and does not require exactly one) meaningfully different from the
  norm. This is a pre-existing, deliberate animation technique on the frozen Homepage, not something
  this pass introduced or altered.
- Navigation is semantic `<nav><ul><li><a href>` throughout (`Header.tsx`, `Footer.tsx`) — no
  click-only navigation.
- The DEV review article page uses `<main>/<article>/<header>/<figure>` correctly (verified by the
  pre-existing `tests/article-review.test.ts`, unmodified here).
- Inline body images on the two ZF review articles remain deliberately unresolved (no image, no
  invented alt) — an existing content-integrity decision (`src/presentation/article-review/
  ArticleReviewPage.ts`: `unresolvedBodyMedia`) this pass did not touch or weaken.

## Environment & domain caveat

`siteConfig.url` is documented in `src/config/site.ts` as "Domínio definitivo pendente — ver
DNS_CUTOVER.md" — that file does not exist yet (`PENDING_CONTENT.md` confirms this). All canonical/
OG/JSON-LD URLs in this pass are built from `siteConfig.url` because the application already treats
it as the target origin, but **this is not a claim that DNS cutover has happened**. No DNS,
Cloudflare deployment, or presentation-branch change was made or is implied by this file.

## Known limitation: DEV review fixtures in the production JS bundle

Found while validating the production build (`wrangler dev` against the real `.output/server`
Cloudflare Worker output): the three DEV-only review article headlines/excerpts
("ZF é finalista do Prêmio Automotive Business 2026", "Foton amplia rede em quase 130%...") are
present as plain text inside `.output/public/assets/index-*.js` — the main client bundle, which
**is** referenced and downloaded on every production page (Home, `/releases`, `/clientes`, ...).

This is **not** a search-indexing problem: nothing links to that bundle's content as a page, it's
not in the sitemap, and Google does not index arbitrary strings inside JS assets as pages. It also
is not a confidentiality leak — this is real content already public on MM's legacy WordPress site,
not anything fabricated or private. But it does undercut the intent of `REVIEW_NOINDEX` isolation:
anyone who opens the browser's network tab or downloads that JS file directly can read the review
headlines even though the app never renders or routes to them in production, and the route-level
guard (`if (!import.meta.env.DEV) ...`) evidently isn't enough on its own to keep the dynamically
imported fixture module out of the production chunk graph — most likely because TanStack Start's
router-plugin code-splitting generates each route's chunk (and its dynamic `import()` targets)
independent of whether the internal branch is provably dead at build time, rather than because
Rollup's own dead-code elimination failed.

**Deliberately not fixed in this commit.** The fix touches the article-review presentation layer's
import/code-splitting strategy (e.g. `codeSplitGroupings`, restructuring the dynamic import, or
moving DEV fixtures to a module path excluded from the production build), which is outside this
slice's technical-SEO-metadata scope and risks the ~40 tests protecting the review system. Recorded
here as a known limitation for a follow-up slice, not silently accepted.

## Validation commands

```bash
npm test                 # 373 tests, includes ~60 new SEO-specific tests (tests/seo-*.test.ts)
npm run typecheck        # tsc --noEmit + tsconfig.tests.json
npm run lint              # eslint . (only files this pass touched were linted/fixed; see below)
npm run build             # vite build — includes the Cloudflare Worker (Nitro) build
npm run content:probe     # bounded 8-post WordPress read probe — scope unchanged
npm run seo:sitemap       # regenerate public/sitemap.xml from src/seo/sitemap.ts
```

`npx wrangler dev --config .output/server/wrangler.json` (from the repo root, after `npm run build`)
runs the *actual* Cloudflare Worker build locally — used during this pass to verify real HTTP status
codes and production-mode `head()` output (DEV branches genuinely off), rather than trusting
`vite dev`'s always-DEV-true behavior for production claims.

## Decision log

- **Why is a placeholder `noindex, follow` and not `noindex, nofollow`?** The pages are real and
  reachable (site navigation links to them), just thin. Blocking `follow` too would sever internal
  link equity to a page that legitimately exists and is user-facing today.
- **Why isn't review content in the sitemap?** It's `REVIEW_NOINDEX`, DEV-only, and 404s in
  production — never sitemap-eligible by construction (`isSitemapEligible`), not filtered out as a
  special case.
- **Why don't the DEV review article pages have a canonical yet?** Their eventual URL identity
  (new `/releases/<slug>` vs. a preserved legacy WordPress path) is an unresolved WordPress-migration
  decision — asserting a canonical now would pre-commit that decision. See `docs/SEO_MIGRATION.md`.
- **Why is Organization schema sparse?** Only `name`, `legalName`, `url`, `logo`, `description`,
  `taxID` are verified. Every omitted field (address, phone, email, social, founder, ...) is
  genuinely unknown per `PENDING_CONTENT.md` — accurate-and-incomplete beats fabricated-and-complete.
- **Why are social handles absent from Twitter meta?** `siteConfig.socials = []` — no verified
  handle exists.
- **Why is the sitemap only one URL?** Only the Homepage is `PUBLIC_INDEXABLE` today. Inflating it
  with noindex placeholder URLs would misrepresent what's actually meant to be indexed.
- **Why static sitemap generation instead of a server route?** This pinned TanStack Start/Nitro
  version's server-route API wasn't something to gamble the build on for one URL; a drift-tested
  static file is simpler and equally correct at this content scale.
