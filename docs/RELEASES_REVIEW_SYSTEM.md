# Three-story releases review — Slice 08

## Scope and ownership

The review registry in `src/presentation/article-review/registry.ts` explicitly
selects **16912 → 16908 → 16905**. It is transitional curation, not persistence,
a CMS, automatic taxonomy mapping or production publication. Each entry pairs a
review slug with an Article's stable content identity, retained normalized body,
trace, fixed binding and review evidence. Reads return detached data; they never
recalculate bindings. The two ZF fixtures are added; the approved Foton fixture
is unchanged. All three documents/bindings match the same eight-post live probe.

`loadArticleReview()` and `loadReleasesReview()` both call the existing
`composeArticleReview()` → `evaluateArticleDelivery()` pipeline. Index view models
contain display fields only, not bodies or whole Articles. No active CMS consumer,
Home presentation fixture, domain publication rule or renderer contract changes.

## Routing and delivery

| Context                                 | `/releases`                            | `/releases/$slug`                            |
| --------------------------------------- | -------------------------------------- | -------------------------------------------- |
| DEV                                     | Three-story editorial review index     | Known slug → assembled detail; unknown → 404 |
| Production, including presentation mode | Existing ChapterInProgress placeholder | 404                                          |

`releases_.$slug.tsx` is a root child (TanStack trailing-underscore convention).
The former single Foton route is removed, without changing its visible URL.
`/releases` remains standalone, not a layout. Root Header/Footer are reused unchanged.

The DEV guard precedes each dynamic registry import. Detail also guards
`beforeLoad`; registry helpers require explicit development context. Neither
query strings nor `VITE_PRESENTATION_MODE` enable access. No WordPress network
call occurs during page requests. Production removes fixture/body imports.

Review surfaces use `noindex, nofollow, noarchive`; no final canonical is emitted.
Legacy root-level paths and provenance remain intact. Home links are unchanged.

## Presentation and media

The index is a publication front: large Releases heading, dominant 16912 lead
with offset image, then two ruled secondary rows. Mobile gives the lead full
width and secondary images narrower/right-aligned positions. Only existing
presentation excerpts are used. No fake archive counts, controls or promises.

All three details use the same `ArticleReviewPage` and unchanged detail CSS.
Foton static markup is regression-tested against the approved Slice 07 hash.
Headlines wrap naturally without story-specific CSS or inserted breaks.

Local covers and their existing presentation alt metadata are reused. Cover
metadata is not applied to inline images. All three ZF inline references carry
empty source alt; this does not establish decorative intent. The existing null
media resolver withholds these images, and the renderer retains its restrained
review note and semantic captions. No alt is generated; no variants become srcset.

| Source | Body blocks | Withheld inline images |  Readiness findings | Public authorization |
| ------ | ----------: | ---------------------: | ------------------: | -------------------- |
| 16912  |          19 |                      2 | 13; review-required | Absent               |
| 16908  |          11 |                      1 |  8; review-required | Absent               |
| 16905  |          12 |                      0 |  2; review-required | Absent               |

Review delivery allows `review-required`, not `blocked`. Assembly validity never
grants publication permission. Normalization, accessibility, media and mapping
findings are preserved rather than waived to improve the preview.

## Reproduce and limitations

Run `npm run dev`, then visit `/releases` and follow the three headline links.
Run `npm test`, `npm run typecheck`, lint the changed files, `npm run build`, and
`npm run content:probe`. The probe still requests only its original eight posts;
the five unresolved classifications do not enter the visible registry.

Cloud Browser refused the local address (`ERR_BLOCKED_BY_CLIENT`). Desktop
1440×900 and mobile 390×844 visual QA/screenshots remain pending for the index and
ZF details. SSR/static checks are not visual approval. Foton's user-approved
Slice 07 visual direction is preserved, not reopened.

Final validation: 315 tests pass; typecheck, affected-file lint and production
build pass. The live probe fetched 8/8 records without HTTP failures; all three
retained documents and bindings match its output. Production SSR keeps Home and
the `/releases` placeholder equivalent to Slice 07 and returns 404 for review
details. Direct composition/static tests cover the DEV selection, detail output
and unknown slugs. The final local DEV HTTP rerun was interrupted by environment
permission cancellation; it is not recorded as a completed runtime/visual check.

Before public delivery: explicit revision authorization, final media/accessibility
review, approved organization/taxonomy mapping, canonical/redirect decision and a
production content adapter. No storage registry, CMS, importer expansion or media
migration is implemented here.
