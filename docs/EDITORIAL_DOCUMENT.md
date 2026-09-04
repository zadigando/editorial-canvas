# Editorial document — Slice 04

Isolated data contract and inert legacy-body normalization. No renderer, Article
schema migration, active consumer, environment/configuration or publication change.
The Slice 03 GET-only probe still requests exactly the same eight reviewed posts.

## API and trace

`tools/wordpress-probe/normalize-body.ts` exports
`normalizeLegacyBody(input: unknown): BodyNormalizationResult`.

Input: source `{ key, postId, url, revision }`, raw `html`, supplied staged `media`
metadata, optional `featuredMediaId`. No network, system clock, Article kind or
application state is consulted. The source revision is the Slice 03 response hash.

Output: optional `document`, `status`, `diagnostics`, and `trace` containing source
identity/revision, normalization version (`mm-body-v1`), hash of HTML + supplied
media + version, and source DOM paths corresponding to emitted blocks. Same input
produces byte-equivalent output. No random or array-position entity IDs are minted.
Block paths are audit locations, not permanent semantic identities. Raw staging
is never mutated or embedded in a document node.

`src/content/domain/document.ts` owns the portable contract;
`src/content/validation/document.ts` validates the untrusted derived artifact.
Article remains metadata-only until a reviewed adapter decides how body revisions
attach. Existing Slice 01 provenance/publication and Slice 02 identity stay intact.

## Closed document grammar

`EditorialDocument = { version: 1, blocks: EditorialBlock[] }`.

| Block | Content |
| --- | --- |
| paragraph | Inline nodes |
| heading | Level 2–6 and inline nodes; source H1 becomes H2 with diagnostic |
| unordered-list | Flat items containing inline nodes |
| ordered-list | Integer start and flat inline items |
| blockquote | Prose paragraphs with inline nodes |
| image | EditorialMediaReference |
| embed | Allowlisted provider/resource reference |
| horizontal-rule | Semantic separator |

Inline nodes are text, strong, emphasis, link and line-break. Strong/emphasis/link
contain inline children; nested links are invalid. No arbitrary components, HTML,
attributes, CSS, classes, scripts or iframe payloads exist in this grammar. Strict
Zod schemas reject unknown fields/types, invalid headings/lists/URLs/media/embed
shapes. Structural budgets precede recursive validation (including cyclic input).

Entities are decoded by the existing parse5 parser. Text uses NFC and conservative
whitespace normalization, preserving spaces across inline formatting boundaries.
No wording, capitalization, punctuation, repeated text or bracketed phrases such
as `[pro]` are edited. No generic shortcode deletion. Recognized shortcode-like
syntax remains text with a review diagnostic. Possible `Page 1/2` text is retained
because its editorial/layout meaning is ambiguous, with an explicit warning.

## Media references, not assets

`EditorialMediaReference` records body role, nullable logical ID, original URL,
optional safe image link, source alt, inline-semantic caption, intrinsic staged
dimensions and legacy evidence (attachment ID/key, HTML dimensions, variants).

- Featured media is never injected into the body. Inline media is never promoted
  to featured. The optional input ID establishes this separation, not selection.
- An attachment match requires supplied metadata and matching original/size URL;
  a `wp-image-ID` hint must agree. HTTP/HTTPS versions may match the same known
  attachment without rewriting the preserved URL. No filename-stem guessing.
- A uniquely matched source-site + attachment ID establishes one logical source
  identity. Generated sizes/srcset are references under that identity, not new
  assets. Repeated occurrences remain repeated blocks. Ambiguous/unmatched sources
  retain a URL with `logicalId: null` and a diagnostic, not an invented asset.
- Attachment source URLs and all raw metadata remain in staging. The attachment
  key supports later rights/credits work. No storage, upload or CDN fields exist.
- HTML width/height are audit evidence only; suspicious 1×1, noninteger or styled
  sizing is diagnosed. Intrinsic supplied dimensions are separate. Neither is an
  automatic future layout instruction. HTTP media is retained and flagged.
- Alt and caption remain distinct. Missing/empty alt is not generated or replaced
  with filename/caption. A single image + single caption in a figure or WordPress
  caption wrapper can associate safely in either source order. Ambiguous captions
  remain separate prose with review. Metadata captions are not inserted into text.

## URL and embed policy

Links permit HTTP(S) and plain mailto addresses (no arbitrary mail headers/body).
Relative paths/fragments resolve against the original source URL; they are not
rewritten into new routes. Credentials, control characters, backslashes and unsafe
schemes are rejected. Invalid links lose navigation, not visible text. Link health
is unknown; normalization does not fetch resources. Images permit HTTP(S) only.

Only HTTPS YouTube / YouTube-nocookie `/embed/<11-character-ID>` URLs on exact
allowlisted hosts become `{ provider: "youtube", resourceId, originalUrl }`.
`srcdoc`, unknown iframe providers, object and embed are withheld with errors.
Nothing executes or fetches. A future renderer must construct its own embed URL
from the validated provider/ID, not replay original parameters or raw HTML.

## Unsupported content and completeness

| Source condition | Decision |
| --- | --- |
| Transparent wrappers / span | Preserve safe children; no styling contract |
| Unknown inline/wrapper semantics | Unwrap safe children, warn |
| Script/style/template/noscript | Withhold payload, warn; preserve surrounding text |
| Unsafe anchor | Preserve visible children, warn; omit unsafe href |
| Unsafe image / unknown active embed | Withhold block, error |
| Table, pre, SVG, math, video/audio, form, canvas | Withhold unsupported structure, error |
| Nested list or block media in flat inline context | Withhold unsupported portion, error |
| Reversed/invalid/custom ordered numbering | Withhold list rather than invent numbering, error |
| Parser-reported malformed HTML | Report repair with source location, retain safe parse result |
| Ambiguous page artifact / suspicious media | Retain evidence, warn |
| Oversized/deep input or invalid derived document | No document; explicit error |

Diagnostics contain code, source post/key, source path, tag, severity, preservation
decision and message. Errors do not erase staged records or abort other bodies.
Parser recovery follows HTML parsing rules; it is not an exhaustive lint of every
omitted closing tag. Unsupported semantics are not silently declared equivalent.

- `complete`: safely represented with no warning/error (may include informational
  H1 normalization). This is technical completeness, **not editorial approval**.
- `review-required`: safe document exists, but warnings require human decisions.
- `blocked`: meaningful unsupported/unsafe content or invalid input prevents a
  complete candidate. A schema-valid partial document may remain for diagnosis,
  never for automatic publication.

The normalizer limits input HTML to 2 MiB, supplied media to 100 records, source
tree to 12,000 nodes / depth 24. Document validation has a separate structural
budget. These bound ordinary migration input; no renderer security claim is made.

## Reproduction and sample scope

```sh
npm test
npm run typecheck
npx eslint src/content tests tools/wordpress-probe
npm run build
npm run content:probe
```

Generated `.content-probe` files remain ignored and must not be served/committed.
The report adds `bodyNormalizations` independently from metadata candidates and
the Slice 03 diagnostic counts. Five unresolved Article kinds still get bodies.
Normal unit tests are deterministic local fixtures, not live requests.

Expected sample concerns: 16912/16908 have empty image alt; 16905 title markup is
independent of body; 12365 has a recognized YouTube embed; 11323 has no featured
image but an HTTP/1×1 inline image; 11332 repeats inline images; 11319 retains the
page marker; 11340 preserves its numeric source URL independently of kind.
Duplicate-title records are not merged. This is eight-post evidence, not archive-
wide compatibility or confirmation of media rights/link health.

Deferred: renderer, body-to-Article revision persistence, approval workflow,
editor decisions about artifacts/alt, nested lists/tables when justified, final
media identity registry, rights/credits workflow, storage/optimization, redirects,
CMS and all active consumer integration.
