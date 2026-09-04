# Foton review vertical — Slice 07

Historical Slice 07 record. Slice 08 preserves the Foton composition and fixture
but replaces the single route with a generic review detail and DEV releases index.
Current routing/registry behavior: [RELEASES_REVIEW_SYSTEM.md](RELEASES_REVIEW_SYSTEM.md).

This is one **development-only review bridge**, not a CMS, archive migration or
publication approval. It does not replace any active CMS consumer.

## Route and isolation

Run `npm run dev`, then open:
`/releases/foton-amplia-rede-em-quase-130-e-chega-a-77-concessionarias-no-brasil`.
The `releases_` file prefix makes this a root child, not a child of the existing
temporary `/releases` component. The root supplies the unchanged Header/Footer.
No Homepage, navigation, sitemap or archive link points to the review page.

Both `beforeLoad` and `loader` reject non-DEV requests with `notFound()`.
The fixture/assembly imports occur only after that gate; production eliminates
the unreachable imports. `VITE_PRESENTATION_MODE` does not enable this route.
The composition adapter independently requires explicit development context.
The route emits `noindex, nofollow, noarchive` and **no canonical tag**.
The historical root-level path remains in Article metadata for later SEO review.
This is not a remotely enabled Cloudflare preview route.

## Source and binding

`src/presentation/article-review/foton-fixture.ts` freezes only WP post 16905's
Article candidate, normalized document, trace and binding from the Slice 06
bounded probe. Original publication: `2026-09-01T19:04:00Z`; extraction timestamp
is retained in provenance. Raw HTML, attachments and taxonomy dumps are not included.
The exact body has 12 blocks (one unordered list and eleven paragraphs), with no
inline media. The body remains byte-equivalent in canonical JSON to the staged
normalization; no source wording, line breaks or semantic nodes were rewritten.

The existing presentation cover, its alt and neutral Foton label are reused as
an explicit review mapping. This does not approve final media rights or infer a
current-client relationship. No summary is displayed: the source's opening list
already provides the lead, avoiding repetition of the truncated REST excerpt.
No author, reading time, metrics or related stories are invented.

## Dependency flow

Review fixture → `evaluateArticleDelivery()` → validated `ArticleRevisionContent`
→ `ArticleDetailViewModel` → route/page → `EditorialDocumentRenderer`.

The fixed binding is not recalculated during composition. A changed body or
mismatched revision fails assembly before any view model is returned. Review
uses the existing development channel / presentation exposure and explicit
`allow-review-required` readiness policy. Blocked assemblies/reviews still fail.
The two existing review warnings (legacy mappings and featured media) remain.
There is no revision authorization; standard public delivery remains denied.

Domain code imports no presentation code. The renderer imports no migration
tooling. Page requests make no WordPress requests. The page receives only display
metadata and the validated document, not the full Article or staging record.

## Rendering and accessibility

The page owns one H1; the approved document renderer owns body semantics.
Native list, emphasis, paragraph, time, link and figure markup is retained.
The local 800×600 cover has intrinsic dimensions, proportional sizing and the
existing presentation alt. It is neither inserted into the body nor hotlinked.
Document CSS is opt-in through route head stylesheets; page layout is separately
scoped to `.mm-article-review`. No animation, raw HTML or new shared styles.

Tests use direct Node imports and React static rendering. They cover assembly
failure, unauthorized publication, DEV gating, real metadata, source preservation,
semantics, SSR determinism, local cover and frozen-consumer independence.

## Intentionally deferred

Public publication approval, final cover rights/accessibility review, organization
mapping, legacy canonical/redirect decision, production content adapter and route
delivery. No persistence registry, CMS, media migration or `/releases` redesign.

## Validation record / review limitations

Slice 07 verified 296 tests (273 existing + 23 new), typecheck, affected-file lint,
production build and the live eight-post probe. The live Foton document and binding
match this fixture exactly. Production SSR returns 404 for the review URL; DEV
SSR returns 200 with one H1, normalized body, local cover and noindex. Production
Home and `/releases` visible SSR markup match Slice 06; the new route legitimately
changes build artifacts, but neither review stylesheet loads on Home.

The requested broader lint command exposes four pre-existing Prettier errors in
the frozen `src/routes/index.tsx`; these were reproduced on Slice 06 and left alone.
Cloud Browser blocked access to the local server (`ERR_BLOCKED_BY_CLIENT`). Thus
1440×900 / 390×844 visual QA, browser console/overflow checks and screenshots remain
pending; SSR tests are not represented as visual approval.
