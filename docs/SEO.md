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
  sitemap.ts          SITE_ROUTES + buildSitemapXml(urls?) — shared stable-route list + XML builder
src/server/editorial/sitemap.ts   GET /sitemap.xml — combines SITE_ROUTES with every currently
                      public CMS-backed detail URL (Organizations/Cases/Releases/Blog), built at
                      request time. Dispatched raw from src/server.ts ahead of the SSR handler.
src/vite-env.d.ts     ImportMetaEnv augmentation — see "Resolved: DEV/presentation fixtures..." below
tests/helpers/production-artifacts.ts   walks a real .output/public build for bundle-leak regression tests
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

### URL-builder hardening

`absoluteUrl()` (`src/seo/site.ts`) only accepts **application paths** — `"/"`, `"/clientes"`,
`"clientes"`, `"/releases/example"` — and **throws** on anything that already looks like an
absolute or protocol-relative URL (`"https://example.com/x"`, `"http://mmeditorial.com.br/x"` —
wrong protocol even for the right host, `"https://foo.workers.dev/x"`,
`"http://localhost:8080/x"`, `"//foo.com/x"`). It previously passed an already-absolute URL through
unchanged; every current caller only ever passed a path, so nothing relied on that passthrough, but
the API itself permitted an unsafe future caller to accidentally publish a preview/foreign origin as
the site's own canonical URL. Fail-fast replaces silent passthrough: canonical/OG/structured-data
identity can now only ever come from `SITE_ORIGIN`. Covered by
`tests/seo-site.test.ts` (root/nested/leading-slash/no-leading-slash acceptance, plus explicit
rejection cases) and cross-checked in `tests/seo-structured-data.test.ts` /
`tests/seo-article-contract.test.ts` (every URL these builders emit resolves to
`https://mmeditorial.com.br/*`, `https://schema.org` excepted as the expected JSON-LD `@context`
value).

## Open Graph / Twitter

Global fallback, declared once in `src/routes/__root.tsx` so every page — including noindex
placeholders — gets a correct, non-broken social preview if shared directly:

- `og:site_name`, `og:type: website`, `og:locale: pt_BR`
- `og:image` = `public/og-image.png`, with **real, verified** `og:image:width`/`height` (1731×909 —
  checked by inspecting the actual PNG, not assumed; it is *not* literally 1200×630, though it
  shares the same ~1.91:1 aspect ratio) and a factual `og:image:alt` describing only what's visible
  on the card ("MM Editorial — Redação antes de agência.", matching the card's own text exactly).
- `twitter:card: summary_large_image`, plus explicit `twitter:image`/`twitter:image:alt` (same
  asset/alt as `og:image`). No `twitter:site`/`twitter:creator` — no verified social handle exists
  (`siteConfig.socials = []`); an empty/absent handle is correct, not a gap to fill.

**Why explicit `twitter:image` instead of relying on the `og:image` fallback:** Twitter/X's card
resolver does fall back to `og:image` when `twitter:image` is absent, so the implicit version was
already correct — but declaring it explicitly (a distinct meta key, `name="twitter:image"` vs.
`property="og:image"`) costs nothing under TanStack's head-merge (verified via `vite dev`: exactly
one `twitter:image` tag, no duplicate, on both `/` and a placeholder route), removes a dependency on
a specific platform's fallback behavior, and — most importantly — gives a future public Article page
a clean, single key to override: `src/seo/article-seo.ts`'s `buildArticleMeta()` already emits its
own page-specific `twitter:image` for an approved article cover, and that overrides this exact root
default the same proven way a child route's `og:title` already overrides root's (see "Head merge
behavior" above).

The Homepage additionally declares page-specific `twitter:title`/`twitter:description` and its own
`og:url` (via the canonical). Omitting per-page `twitter:title`/`description` on noindex placeholders
remains intentional — they still inherit the root `og:title`/`og:description` fallback via Twitter's
own resolver, same as before.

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

- `public/favicon.ico` — multi-resolution ICO with 7 embedded PNG-in-ICO sizes: 16×16, 24×24,
  32×32, 48×48, 64×64, 128×128, 256×256 (verified by parsing the actual ICO directory entries, not
  the one-line summary `file` prints — that command only lists the first two resources it finds and
  under-reported this in an earlier pass of this doc). Linked via
  `<link rel="icon" href="/favicon.ico">` in root. No apple-touch-icon exists; not invented —
  documented here as optional future polish, per the brief.
- `public/og-image.png` — 1731×909 PNG, verified by inspecting the file (visually and via pixel
  dimensions), matching the site's actual copy exactly.

## Sitemap

`GET /sitemap.xml` is a **dynamic runtime route**, dispatched raw from `src/server.ts` ahead of the
SSR handler — the same precedent as `/api/public-articles`, `/api/public-organizations`, etc.
There is deliberately no checked-in `public/sitemap.xml`: under this build's generated
`wrangler.json` (`assets: {binding: "ASSETS", directory: "../public"}`, no `run_worker_first`),
Cloudflare's Assets binding serves a matching static file directly and would never let a request
reach the Worker at all — so a static file at this exact path would silently shadow the dynamic
route forever. (Verified against a real build's generated config, not assumed.)

`src/server/editorial/sitemap.ts`'s `sitemapResponse()` combines:
- the stable routes (`sitemapUrls()` from `src/seo/sitemap.ts`'s `SITE_ROUTES` — unchanged), and
- every currently publicly-deliverable CMS-backed detail URL: Organizations (`/clientes/:slug`),
  Cases (`/cases/:slug`), release Articles (`/releases/:slug`), editorial Articles (`/blog/:slug`),
  via dedicated, unbounded `listAllPublicXPaths()` persistence projections (never the capped
  `PUBLIC_LIST_LIMIT`/`PUBLIC_CASE_LIST_LIMIT`/`PUBLIC_ORGANIZATION_LIST_LIMIT` archive queries) —
  each reusing the exact same relational-integrity-guarded SQL every other public read already
  uses, so eligibility here can never drift from the real public site's.

`buildSitemapXml()` still takes an optional `urls` array (default: `sitemapUrls()` alone), so the
pure XML-building logic stays unit-testable without a database. No `lastmod`/`changefreq`/
`priority` anywhere — no verified freshness data exists for any entry, and a fabricated one would
be worse than none. `Cache-Control: no-store` on the response, matching this codebase's existing
policy for anything reflecting live publication state. On a real database/runtime failure, the
route returns `503` rather than a misleadingly "successful" partial sitemap (see the function's own
doc comment). An absent `EDITORIAL_DB` binding (e.g. local dev with no D1 configured) is not an
error — the route still serves a valid sitemap containing just the stable routes.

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

## Resolved: DEV/presentation fixtures no longer ship in the production JS bundle

An earlier pass found the three ZF/Foton article headlines/excerpts present as plain text inside
`.output/public/assets/index-*.js` — the main client bundle, downloaded on every production page —
and recorded it as a known limitation, attributed to the DEV-only `article-review` fixture registry
(`src/presentation/article-review/registry.ts`) not being tree-shaken.

**That attribution was wrong**, found while re-investigating for this follow-up: the full
`article-review` fixtures (`zf-fixtures.ts`, `foton-fixture.ts`, including their WordPress
provenance IDs 16912/16908/16905) were **never** in the client bundle — their DEV-gated dynamic
`import()` in `registry.ts` was already correctly dead-code-eliminated (confirmed: those exact
numeric IDs occur zero times anywhere under `.output/public`, both before and after this fix).

**The actual source** was a different, adjacent module: `src/cms/mock/presentation-posts.ts` — the
same three real articles' title/summary text, used as Home-stream teaser data via
`localProvider.getPosts()` (`src/cms/providers/local.ts`). Unlike the article-review registry, this
was a **plain static import**, always evaluated regardless of environment — the runtime visibility
filter (`isVisible()`/`SHOW_PRESENTATION_CONTENT`) only decided whether to *render* it, not whether
the raw array shipped to the browser.

**Root cause of why it wasn't already dead-code-eliminated once made dynamic**, and **the fix**:

1. `getPosts()` in `local.ts` now does `await import("../mock/presentation-posts")`, gated by
   `SHOW_PRESENTATION_CONTENT` — the same DCE-friendly shape already proven to work for the
   article-review registry.
2. That gate is `import.meta.env.DEV || PRESENTATION_MODE`, where
   `PRESENTATION_MODE = import.meta.env.VITE_PRESENTATION_MODE === "true"`. `import.meta.env.DEV`
   is always statically folded by Vite; `VITE_PRESENTATION_MODE` previously wasn't, because
   `noPropertyAccessFromIndexSignature` (tsconfig.json) forced **bracket notation**
   (`import.meta.env["VITE_PRESENTATION_MODE"]`) for this un-typed custom env var — and Vite's
   `import.meta.env.*` constant-folding only recognizes **dot-notation** member expressions.
   Bracket notation silently stayed a real runtime property lookup, so `SHOW_PRESENTATION_CONTENT`
   could never be proven statically `false`, so the dynamic import could never be eliminated even
   though it was already gated.
3. Fixed by adding `src/vite-env.d.ts`, which opts into Vite's own documented
   `ViteTypeOptions.strictImportMetaEnv` escape hatch and names `VITE_PRESENTATION_MODE` as a real
   `ImportMetaEnv` property. That makes dot notation both type-legal and Vite-foldable, so the
   `getPosts()` gate is a real build-time constant in a normal production build (no
   `VITE_PRESENTATION_MODE` set), and Rollup drops `presentation-posts.ts` from the client graph
   entirely — no separate lazy chunk is even emitted for it (confirmed empirically: it was, for one
   fix-iteration, and the fully-corrected build emits none).

**Verified after the fix** (clean `.output` rebuild, `wrangler dev` against the real Worker build):
zero occurrences of any of the three headlines/excerpts anywhere under `.output/public` (client-
served) in any file type (`.js`/`.mjs`/`.css`/`.html`). They remain present in `.output/server`
(SSR chunks), which is correct and expected — that code runs on the Cloudflare Worker and is never
itself served as a downloadable file to a browser, unlike `.output/public`, which Cloudflare serves
byte-for-byte to anyone who requests a file's URL. A durable regression test
(`tests/seo-bundle-isolation.test.ts`, via `tests/helpers/production-artifacts.ts`) walks the real
`.output/public` tree after a build and fails if any of the three strings reappear in a
client-served file; it skips (not fails) when no `.output` build exists, so `npm test` alone stays
fast and doesn't require a build first.

DEV and presentation-mode behavior are unchanged and re-verified: `/releases`, `/releases/$slug`,
and the Home stream all still show the three articles under `vite dev` (`import.meta.env.DEV`) and
under `tests/current-visibility.test.ts`'s `"presentation"` channel — only what ships to production
visitors changed. Other mock-data arrays (`mockCases`, `mockReleases`, `mockEvents`, `mockPosts`,
`mockHomeProofModules`) likely have the same latent characteristic (eager import, runtime-only
visibility filter) for their own placeholder/sample text — out of scope here since the task's
concern was specifically the three named review articles, and that content is inert dev-sample
copy, not real content about a real client. Worth the same treatment in a future pass if judged
worthwhile.

## Validation commands

```bash
npm test                 # 384 tests, includes ~70 SEO-specific tests (tests/seo-*.test.ts)
npm run typecheck        # tsc --noEmit + tsconfig.tests.json
npm run lint              # eslint . (only files this pass touched were linted/fixed; see below)
npm run build             # vite build — includes the Cloudflare Worker (Nitro) build
npm run content:probe     # bounded 8-post WordPress read probe — scope unchanged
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
