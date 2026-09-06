# Editorial document renderer — Slice 05

> **Current location:** the generic renderer described here graduated out of
> `src/presentation/editorial-document` into `src/rendering/editorial-document`
> (see docs/CANONICAL_CONTENT_BODY.md). Review-only behavior — the unresolved-
> media fallback copy and `originalSourceReviewResolver` — moved to
> `src/presentation/article-review/**`; the renderer now takes an explicit
> `renderUnavailableMedia` prop instead of hardcoding review copy. Everything
> else on this page (semantic mapping, media/accessibility contract, safety
> properties) is unchanged.

An isolated React rendering package for the approved `EditorialDocument`.
It lives outside `src/content`: the existing architecture test keeps the
content domain framework-independent.
No Slice 04 contract/normalizer changes, active imports, routes or CMS integration.

## Input boundary and API

```tsx
const input = validateEditorialRenderInput(untrustedDocument);
if (!input.valid) {
  // Surface input.issues; do not render or stream a partial document.
} else {
  const diagnostics = inspectEditorialRendering(input.document, mediaResolver);
  // Review diagnostics upstream. They are not publication decisions.
  const body = <EditorialDocumentRenderer
    document={input.document}
    mediaResolver={mediaResolver}
    renderUnavailableMedia={renderUnavailableMedia}
  />;
}
```

`validateEditorialRenderInput(unknown)` uses the existing strict document schema
once, returning `{ valid: true, document }` or `{ valid: false, issues }` without
a half-valid document. The renderer expects trusted validated input. It does not
parse every node with Zod, normalize/repair bodies, authorize publication, resolve
Article identity, fetch content or read environment/global browser state.
Unsupported nodes throw if callers bypass the boundary. Known DOM properties are
constructed explicitly, never spread from source objects. Text is escaped by React.

React `createElement` in ordinary `.ts` modules keeps the adapter directly testable
with the existing Node strip-types harness; no JSX loader or new dependency.

## Semantic mapping

| Document | HTML |
| --- | --- |
| paragraph | p |
| heading level 2–6 | h2–h6, never h1 |
| unordered-list | ul with li |
| ordered-list | ol with original start and li |
| blockquote | blockquote with actual p children |
| image | figure; optional linked img; separate figcaption |
| embed | dedicated YouTube component |
| horizontal-rule | hr |
| text / strong / emphasis / link / line-break | Escaped text / strong / em / a / br |

The neutral root div only scopes document typography. No article landmark, page
H1, title/date/byline/client metadata, quotation author or page grid is invented.
Static traversal indices are React reconciliation keys only, never DOM/source IDs
or persistent content identity. There is no stateful block editing in this slice.

## Media resolution and accessibility

```ts
type EditorialMediaResolver = (
  reference: Readonly<EditorialMediaReference>
) => { src: string; intrinsicDimensions: { width: number; height: number } | null } | null;
```

The resolver is **required**, synchronous and deterministic, backed by supplied
data. It must not fetch or mutate the reference. Inspection and rendering may both
invoke it. `originalSourceReviewResolver` is an explicit opt-in review passthrough
using `originalUrl` and `sourceDimensions`, not a production migration strategy.

Resolver output gets URL/dimension checks and only selected properties reach DOM.
Alt/caption are not resolver-controlled. Null results, exceptions and invalid
descriptors withhold the image, retain caption/surrounding prose and generate
diagnostics. No asset download, identity registry, CDN, srcset or responsive-size
strategy is introduced. `legacy.htmlDimensions` and `legacy.variants` are not read
by rendering. Source dimensions may reserve intrinsic space; CSS constrains images
to available width while preserving aspect ratio.

| Source alt | Behavior |
| --- | --- |
| Meaningful string | Used exactly, not trimmed/rewritten; React handles escaping |
| null or whitespace-only | No img or image link; explicit review note and IMAGE_ALT_MISSING |
| Empty string, no image link | Exact alt="" plus IMAGE_ALT_EMPTY review warning |
| Empty string with image link | No unnamed focusable link/image; LINKED_IMAGE_ALT_EMPTY |

Empty alt from legacy source does not establish approved decorative intent. Its
warning is an editorial-review responsibility, not a publication override. Missing
alt is never synthesized from caption, URL, filename, title or organization. Review
notes explain withheld media without pretending to describe the unseen image.
Caption inlines use the same safe renderer and remain outside the image anchor.

`inspectEditorialRendering()` returns code, severity, block/media path and message.
Codes: IMAGE_ALT_MISSING, IMAGE_ALT_EMPTY, LINKED_IMAGE_ALT_EMPTY,
MEDIA_UNAVAILABLE, MEDIA_DESCRIPTOR_INVALID. No callback/side effect occurs during
render; no diagnostic status confers permission to publish.

## Links, embeds and keyboard behavior

All anchors remain native same-context navigation, including external links and
mailto. No forced new tabs, router coupling, interception, analytics or extra
external-link announcements. Consequently no new-context opener protection is
needed; any future new-tab option must add appropriate rel and UX treatment.
URL guards retain the approved HTTP(S)/plain-mailto allowlist.

YouTube delivery is constructed only from the validated provider/11-character ID:
`https://www.youtube-nocookie.com/embed/{resourceId}`. Original URL and its query
parameters are never replayed or mutated. The iframe has a stable accessible title
identifying YouTube and the resource ID (no invented video title), lazy loading,
fullscreen permission only, no autoplay permission/parameter, and
`strict-origin-when-cross-origin` referrer policy. CSS supplies a responsive 16:9
frame, not source inline styles. No arbitrary iframe/object/embed/srcdoc surface.

Privacy-enhanced host is not a claim of zero tracking or consent compliance. A
future product-level consent decision may require activation before third-party
delivery. Lazy loading alone is not consent. SSR emits markup but fetches/executes
neither the iframe nor images. Browser playback/third-party keyboard behavior is
not certified by these Node tests.

Native headings/lists/paragraphs/links/figures supply semantics without redundant
roles/ARIA. No autofocus, focus interception, tabindex overrides or custom keyboard
handlers. Links are underlined; opt-in CSS retains visible focus for anchors/iframes.
No decorative motion is added.

## Typography and review surface

`editorial-document.css` is **opt-in and not imported by any active page**. A future
composition may import it explicitly. Body/ink/accent/border use existing brand
tokens with standalone fallbacks. Body size is 1.125rem; captions stay 1rem. Rules
cover document rhythm, native list markers, media sizing and focus only: no page
container width, viewport margins, hero, article grid or homepage composition.

The single review mechanism is test-only static React SSR with small synthetic
shapes in `tests/fixtures/editorial-renderer.ts`. Every block/inline type is rendered
and inspected with the existing parse5 dependency. There is no public/dev route,
Storybook, browser-test installation or real MM article fixture.

```sh
node --experimental-strip-types --test tests/editorial-renderer.test.ts
npm test
npm run typecheck
npx eslint src/content src/rendering/editorial-document tests tools/wordpress-probe
npm run build
```

Tests cover markup semantics, missing/empty alt, captions, resolver failures,
intrinsic vs legacy sizing, controlled embed URL, escaping, invalid-input rejection,
no HTML escape hatch, architecture independence, deterministic SSR and no network.
This is not a complete browser/screen-reader accessibility audit or the site's
entire security boundary. Content approval, CSP/consent, final media rights,
Article-page composition, routes, live CMS integration and visual browser review
remain deferred.
