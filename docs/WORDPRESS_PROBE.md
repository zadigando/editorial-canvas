# WordPress migration probe — Slice 03

Tooling only. No active consumer, route, CMS fixture, publication policy or Home
component imports this probe. Nothing is published, uploaded or changed at WordPress.

## Reproduce

With Node 22.18+ and installed development dependencies:

```sh
npm run content:probe
```

The CLI accepts no overrides and requests exactly the eight IDs below, sequentially.
It writes `.content-probe/raw-staging.json` and `.content-probe/report.json` (ignored
by Git). Running again replaces those two generated files rather than accumulating
duplicate entries. Keep them private to migration tooling: they contain untrusted
HTML/metadata and are not an application data source. Do not serve them as HTML.

`parse5@8.0.1` is a development-only addition (one transitive dependency, `entities`).
It provides HTML parsing/entity decoding without scripts, network or browser DOM.
No HTTP framework, persistence service, CMS or renderer is added.

## Sample selection

Recovered audit IDs: 16905, 12365, 11323, 11332. The three presentation-story slugs
were checked against the live API. 16905 is both the Foton story and the audited
title-markup example. Bounded oldest-post discovery supplied 11319 and 11340 to
cover early archive material without random searches. Discovery is **not** part
of the repeatable command; there is no latest-post selection or archive crawler.

| ID / original public URL                                                                                                                   | Why included                                                       | Kind decision                   |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ | ------------------------------- |
| [16912](https://mmeditorial.com.br/zf-demonstra-como-veiculos-comerciais-definidos-por-software-ja-geram-valor-para-os-clientes/)          | Known ZF software-defined vehicles story; trailing Unicode spacing | Explicit release mapping        |
| [16908](https://mmeditorial.com.br/zf-e-finalista-do-premio-automotive-business-2026/)                                                     | Known ZF Automotive Business 2026 story                            | Explicit release mapping        |
| [16905](https://mmeditorial.com.br/foton-amplia-rede-em-quase-130-e-chega-a-77-concessionarias-no-brasil/)                                 | Known Foton story; strong tag in title; Foton plus Sem categoria   | Explicit release mapping        |
| [12365](https://mmeditorial.com.br/boris-feldman-do-autopapo-testa-o-vision-zero-vehicle-da-zf/)                                           | Audited 2017 YouTube iframe                                        | Proposed editorial; not emitted |
| [11323](https://mmeditorial.com.br/zf-conclui-a-aquisicao-da-trw-automotive-2/)                                                            | Duplicate-title pair; no featured media; inline HTTP/1px image     | Proposed release; not emitted   |
| [11332](https://mmeditorial.com.br/zf-conclui-a-aquisicao-da-trw-automotive/)                                                              | Other duplicate-title record; repeated inline images               | Proposed release; not emitted   |
| [11319](https://mmeditorial.com.br/zf-adquire-os-negocios-de-transmissoes-industriais-e-de-turbinas-para-energia-eolica-da-bosch-rexroth/) | Earliest retrieved post, May 2015; Page 1/2 artifact               | Proposed release; not emitted   |
| [11340](https://mmeditorial.com.br/11340-2/)                                                                                               | Next distinct early record; market study and numeric public path   | Unresolved; not emitted         |

`confirmed` in this staging manifest means an explicit technical kind mapping of
the three known corporate press stories. It does **not** mean client publication
approval, reviewed body/media, or a confirmed MM business relationship. Proposed
and unresolved kinds cannot produce an Article in this probe. No category-only
classifier is implemented.

## Architecture and trust boundaries

`tools/wordpress-probe/` contains:

- `read-client.ts`: native fetch, public GET-only endpoint allowlist (`posts/:id`,
  `media`, `categories`, `tags`), `context=view`, no authentication or cookies,
  redirects refused, 20s timeout, at most two transient retries with 250/500ms
  backoff. Errors and attempt status are retained. Maximum response: 4 MiB.
- `contracts.ts`, `staging.ts`: Zod validation of selected source fields plus raw
  response envelopes, stable source keys and SHA-256 fingerprints.
- `html-analysis.ts`: inert metadata text normalization and body feature inventory.
- `analyze.ts`: mapping proposals, diagnostics, unapproved Article metadata candidates.
- `probe.ts`: sequential orchestration, bounded metadata requests and snapshot audit.
- `sample.ts`, `cli.ts`: fixed reviewed sample and local generated JSON output.

Metadata requests include only referenced IDs, up to 20 per request and 40 per
resource across the probe. Pagination totals are recorded; extra pages are reported
but never followed automatically. Referenced media not returned is diagnosed.
No attachment/image, iframe, linked document, author profile or public HTML page is
downloaded by the command. `_embedded` is restricted to featured media and terms.

Raw source envelopes are retained even for malformed post rows. Staging preserves
source system/site/type/ID, original URL/slug, local and GMT creation/modification
dates, rendered title/excerpt/body, author/category/tag/media IDs, requested embeds,
extraction timestamp and response fingerprint. These are not permanent Article
fields. One invalid post or missing metadata collection does not discard the batch.

Identity is `normalized source site | post | WordPress ID`, never title or slug.
Candidate content IDs derive from that same tuple. Revision fingerprints include
source fields, classification mapping and probe version; extraction time alone
does not change them. Changed input or mapping produces a different revision.
Stable serialization sorts object keys. Reports are deterministic for identical
responses, sample and injected extraction time; real executions necessarily record
their own timestamp and network-attempt history.

## Normalization and domain candidates

Parse title/excerpt markup inertly, decode entities once, compose Unicode to NFC,
collapse whitespace/NBSP and trim. Preserve case, wording and bracketed product
text such as `[pro]`. Script/style/embedded fallback text is not headline content.
The result is plain text, **not safe HTML**. Raw originals remain available.

Body HTML is never rewritten. Inventory: tags, paragraphs, headings, emphasis,
lists, captions, links/download extensions, inline images/IDs/srcset/dimensions,
embeds, unsupported tags, parser errors, active attributes and likely artifacts.
Page markers and known shortcode-like syntax are reported, not stripped. This is
an inventory, not a sanitizer or complete HTML correctness/security validator.
An empty diagnostic list does not authorize rendering the source HTML.

Media inventory keeps source URL, MIME, dimensions, alt, caption, description,
original file path and WordPress sizes. HTTP URLs, empty alts, 1px inline geometry,
missing featured media and size families are reported. Captions do not replace alt.
No file hashing, download, auto-alt or definitive duplicate-image decision occurs.

Category/tag IDs, names and slugs remain legacy staging terms. Labels ZF/Foton
can produce explicitly proposed/unreviewed organization suggestions with source
term evidence. They never create Organizations, contextual roles, current/historical
MM relationship status or domain taxonomy. Duplicate labels across taxonomies
remain separate. WordPress `Eventos` would not create an Event.

Candidates reuse Slice 01 provenance/revision and Slice 02 Article/URL validation.
Only trustworthy GMT timestamps map to provenance; local times are retained in
staging, never assigned an inferred zone. Literal canonical paths are validated
before URL normalization can conceal traversal. Legacy root paths are preserved;
no `/releases/` prefix is forced. Empty relationship arrays mean **unmapped**, not
verified absence. Byline and media association are withheld.

Every candidate has no authorization. `evaluatePublication()` confirms public
denial. `auditContentSnapshot()` checks the metadata-only candidate collection with
no fabricated Organizations/terms. Its success is structural, not migration-ready
or publication-ready status. Duplicate titles/slugs and URL collisions are reported;
no automatic deduplication, deletion or redirect is performed.

## Diagnostics and exit status

Each diagnostic has code, source post ID/URL, severity, field/path and message.
Codes cover source fetch/shape/date, title normalization, unsupported body/artifacts/
sizing, missing media/alt, HTTP media, inline images/variants, invalid metadata,
unmapped taxonomy, unresolved kind, unreviewed organization proposals, malformed/
colliding URLs, duplicate title/slug candidates, invalid domain candidate and caps.

The CLI writes the report even for partial failures; error-severity diagnostics set
exit code 1. Expected mapping/media review warnings do not fail the command.
Normal `npm test` never calls WordPress. Fixtures are small synthetic equivalents
of inspected source shapes, not production/presentation records.

## Observed live run — 2026-09-03

8 requested / 8 fetched / 8 staged; 3 valid, unauthorized Article candidates;
5 withheld by classification. 13 unique attachment metadata records, 4 legacy
terms. 0 HTTP failures; one connection/response timeout was recovered by retry.
The discovery response advertised 1,292 posts; only the fixed eight are probed.

Observed diagnostic instances: unresolved kind 5; body artifact 1; missing alt 16;
HTTP media 6; inline images 6; size families 10; unmapped taxonomy 8; legacy sizing 2;
duplicate-title candidates 2; missing featured media 1; unsupported body 1;
unreviewed organization suggestions 5; normalized titles 2. Counts are diagnostic
instances, not unique posts/assets. All 13 retrieved attachments had empty alt.

Implications for Slice 04: preserve the two TRW records until explicit duplicate
review; support deliberate YouTube/embed policy; distinguish repeated inline images,
featured images and generated variants; resolve 1px layout remnants without losing
source; retain captions separately from alt; review Page 1/2 artifacts; define an
explicit body-normalization contract before any renderer. Numeric historical paths
must remain possible. No full-archive conclusions follow from this sample.

Deferred: complete importer, taxonomy/organization reconciliation, rich body model,
renderer/sanitizer, media migration/rights/optimization, redirects, persistence,
CMS selection, publication authorization and active-consumer integration.
