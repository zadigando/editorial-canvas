# Canonical content body

`EditorialDocument` (`src/content/domain/document.ts`) is the canonical semantic
body contract for editorial content. `Release.body`, `Post.body` and
`EventEntry.body` use it starting in this slice.

`RichContent`/`RichBlock` (`src/cms/types.ts`) is **transitional**: it remains
only because `CaseStudy.body/challenge/approach/results` (and
`CaseResultsDisclosure`, which reads `results` directly) have not migrated yet.
Case body architecture is deliberately deferred to its own slice — it is not
assumed to collapse into one document, since Case does not require a
challenge/approach/results formula.

Page/entity-level structure — `metrics`, `gallery`, `credits`, hero/cover
media — stays separate from the body grammar; it is not body content.

`pullquote`, standalone link/card, native/ambient/narrative video and Vimeo
remain unsupported by `EditorialDocument` v1. They are demand-driven future
extension candidates, not decided one way or the other, and are not added now.

Every adapter (legacy WordPress normalization, a future CMS provider, or local
fixtures) must represent, diagnose-as-withheld, or diagnose-as-review-required
anything it cannot losslessly translate — never silently drop it.

There is one canonical schema, `editorialDocumentSchema`
(`src/content/validation/document.ts`), applied at every untrusted trust
boundary where validation is required — not necessarily one invocation site.
This slice's local provider fixtures are trusted, TypeScript-authored data, so
no new CMS-specific validation adapter is introduced yet; tests instead prove
the active dataset already conforms to that same schema, ahead of any future
external CMS integration.

`EditorialDocumentRenderer`'s existing block-rendering semantics are the
intended basis for the future production renderer, but it is not production-
ready as-is: its trusted-input/validation boundary and presentation-only
framing still need to be explicitly graduated before it serves live routes.
Its grammar is not expanded in this slice.

Publication authorization and media-rights/alt approval remain separate
concerns from body validity — a structurally valid document does not imply
either.
