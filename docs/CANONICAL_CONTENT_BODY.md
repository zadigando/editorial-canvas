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

`EditorialDocumentRenderer` has graduated: it now lives at
`src/rendering/editorial-document/` (not `src/presentation/`), review-agnostic
and eligible for production use. Its trust boundary is unchanged —
`validateEditorialRenderInput` for untrusted input, the renderer itself for
already-trusted `EditorialDocument` values, no revalidation on every render.
Its one API change: `renderUnavailableMedia` is now an explicit, required,
caller-supplied prop — the generic renderer carries no hardcoded fallback
copy. Review's own fallback text/styling and its `originalSourceReviewResolver`
media resolver moved to `src/presentation/article-review/**`, which depends on
the generic rendering package, never the reverse. No public route exists yet;
Case still has no canonical body (deferred, see above), so nothing consumes
this renderer outside DEV review today. Its grammar is not expanded in this
slice.

Publication authorization and media-rights/alt approval remain separate
concerns from body validity — a structurally valid document does not imply
either.
