# Article production readiness — Slice 09

Foton's later evidence investigation is recorded in [FOTON_EVIDENCE_PILOT.md](FOTON_EVIDENCE_PILOT.md).
Both content checks remain pending; no admission, URL or authorization rule changes.

## Responsibility

`src/application/article-production.ts` composes the approved content and SEO
boundaries. It is an application service, not a domain-to-presentation dependency.
No current route imports it. No Article is published by calling it.

```ts
assessArticleProduction(assemblyInput: unknown, {
  now: string,
  review?: unknown,
  publicUrl: unknown,
  seoEvidence?: unknown,
}): Promise<ArticleProductionResult>
```

The assembly input is the existing `{ article, body, binding, snapshot }` envelope.
The service never creates a binding or approval, nor resolves a missing body.

```mermaid
flowchart TD
  A[Article + body + fixed binding + snapshot] --> B[Existing delivery assessment]
  B --> C[Assembly and readiness evidence]
  B --> D[Exact-revision publication decision]
  C --> E[Production admission]
  D --> E
  U[Explicit production URL decision] --> E
  S[Verified SEO fields] --> E
  E --> R[READY package or BLOCKED diagnostics]
```

Four separate concerns remain: technical readiness, authorization, public URL
identity, and actual exposure. READY satisfies the first three at the injected
evaluation time; it does **not** create a route, canonical tag, sitemap entry or
deployment. A future delivery adapter must reassess current evidence/lifecycle;
this result is not a permanent permission token.

## Existing rules composed, not replaced

`evaluateArticleDelivery()` performs `assembleArticleRevision()` (including
snapshot integrity, document validation and fixed fingerprints),
`assessArticleReadiness()`, and the existing publication policy. This service fixes
channel/exposure to `public`/`standard` and requires readiness `ready`; callers
cannot enable the DEV presentation exception. Invalid assembly prevents the
publication decision from being evaluated. Independent URL input diagnostics
(invalid or unresolved) still accumulate. A structurally resolved URL with an
invalid assembly has evidence `not-evaluated`: no valid assembly identity exists
to compare. `PUBLIC_URL_REVISION_MISMATCH` requires a valid assembly and a
different URL evidence assemblyId; unavailable comparison is not a mismatch.

Authorization continues to belong to **contentId + revisionId**. Borrowed approval
fails existing revision validation. A changed body fails the retained binding.
Normalization/media findings remain the original diagnostics, including their
paths; no second media or accessibility rule engine is introduced.

One explicit admission rule differs from general Slice 01 retention: `archived`
cannot enter a **new production Article route** through this pilot. Slice 01 still
allows authorized archived records to be retained/read elsewhere; its semantics
are unchanged. Withdrawn and scheduled states use the existing publication verdict.
The policy verdict is not expanded into speculative secondary reasons: e.g. a
withdrawn record returns the policy's `withdrawn` reason, not an invented approval.

## Blocker taxonomy

| Typed blocker                  | Evidence / meaning                                                                   |
| ------------------------------ | ------------------------------------------------------------------------------------ |
| `INVALID_ASSEMBLY`             | Original metadata, document, binding, normalization-version or integrity diagnostics |
| `CONTENT_REVIEW_REQUIRED`      | Existing warning-level readiness findings                                            |
| `CONTENT_BLOCKED`              | Existing error-level readiness findings, including blocked normalization             |
| `PUBLICATION_DENIED`           | Existing typed reason: unauthorized, scheduled, withdrawn, etc.                      |
| `PUBLICATION_INVALID`          | Original policy validation issues, including invalid evaluation time                 |
| `CONTENT_ARCHIVED`             | Retained archive is not new-route admission                                          |
| `PUBLIC_URL_UNRESOLVED`        | No reviewed production URL decision                                                  |
| `PUBLIC_URL_INVALID`           | Invalid decision/path shape                                                          |
| `PUBLIC_URL_REVISION_MISMATCH` | Decision belongs to another assembly                                                 |
| `SEO_INPUT_MISSING`            | Missing verified summary or original publication date                                |
| `SEO_INPUT_INVALID`            | Invalid/stale date evidence or conflicting/impossible chronology                     |

BLOCKED returns `{ state, blockers, evidence }`. Evidence contains assembly
validity/diagnostics, readiness, publication verdict and URL/SEO gate states.
It deliberately contains **no Article object, assembly value, canonicalPath,
SEO input or production package**. SEO `available` means prerequisite fields are
available, not that a production SEO identity has been constructed.

## URL and SEO gates

`ProductionUrlDecision` is `unresolved` or
`resolved: { assemblyId, canonicalPath, disposition }`. Disposition is
`preserve-existing` or `new-path`; neither is selected for the real pilots.
`productionUrlSchema` reuses the existing `publicUrlSchema` path validator.
Root-level legacy paths remain possible. No redirects or global migration policy.

Title, kind, summary and optional byline come from validated Article metadata.
WordPress's verified original publication date comes from existing provenance.
Native/external sources can supply an explicit, assembly-scoped `seoEvidence`
publication date. Authorization time is **not** an editorial publication date.
An optional modification date must be explicit and assembly-scoped; it is never
copied from publication time or inferred from extraction time. Conflicting source
dates, modification before publication and dates after evaluation are rejected.
Missing byline stays absent; `kind: none` does not become an invented author.

Only after all gates pass does the service create `ArticleSeoInput` and exercise
the existing `buildArticleMeta()` / `articleJsonLd()` contract. No parallel SEO
builder and no current route integration. Optional SEO covers are deliberately
omitted in this minimal package; review cover mappings are not public media proof.

READY returns a detached, recursively frozen package with readonly types:
`identity`, `assemblyId`, `document`, `authorization`, resolved `publicUrl`,
`seoInput`, and injected `evaluatedAt`. There is no raw HTML, staging record,
WordPress client, review component or nullable required field. Document media
references retain their approved contract; no storage/CDN/resolver is invented.

## Machine-derived pilot (evaluation: 2026-09-04T12:00:00Z)

The tests pass the existing three registry fixtures and their original review
evidence through the public API. Algorithms contain no WordPress-ID branches.

| Post  | Assembly | Body normalization | Readiness findings | Result  |
| ----- | -------- | ------------------ | -----------------: | ------- |
| 16912 | Valid    | review-required    |                 13 | BLOCKED |
| 16908 | Valid    | review-required    |                  8 | BLOCKED |
| 16905 | Valid    | complete           |                  2 | BLOCKED |

All three return `CONTENT_REVIEW_REQUIRED`, `PUBLICATION_DENIED` (reason
`unauthorized`) and `PUBLIC_URL_UNRESOLVED`. Required non-URL SEO fields are
available, but no production SEO input is returned.

Exact remaining content findings:

- **16912:** normalization review; source/accessibility/rights/delivery review for
  `body.blocks.17.media` and `body.blocks.18.media`; unreviewed decorative intent
  for both empty alts; legacy organization/taxonomy mapping; featured-media review.
- **16908:** the same issues for one inline reference, `body.blocks.10.media`,
  plus normalization review, legacy mapping and featured-media review.
- **16905:** `LEGACY_MAPPING_REVIEW_REQUIRED` and
  `FEATURED_MEDIA_REVIEW_REQUIRED`. Complete body normalization alone does not
  clear those two independent findings.

Each also needs exact-revision authorization and an explicit production URL
decision. Existing inline metadata has captions/dimensions but no reviewed
meaningful alt or decorative decision. Captions, filenames and surrounding text
are not substituted for alt. Existing cover alt is not borrowed for body images.
No fixture, source media, binding or review evidence is changed by this slice.

## Validation and deferred work

21 new deterministic tests cover READY (synthetic only), stale approval, changed
body, missing binding, invalid/raw document, readiness, URL, availability, timing,
SEO, immutability and the three unpublished pilots. Existing SEO/privacy/review
tests remain intact. Run `npm test`, `npm run typecheck`, affected-file lint,
`npm run build`, and the unchanged `npm run content:probe`.

The bounded probe fetched 8/8, zero HTTP failures; three valid assemblies remain
unauthorized and five classifications unresolved. No sample expansion. Production
SSR from the compiled handler returns 200/noindex for the releases placeholder
and 404 for all three details and an unknown slug, without canonical tags.
DEV composition/static regressions pass. A live DEV HTTP attempt was canceled by
the environment; Worker emulator/browser checks were unavailable and are not
claimed. No screenshots or new visual approval.

Deferred: editorial evidence/alt/rights decisions, final production media delivery,
final canonical mapping, current authorization storage/adapter, public routes,
CMS/persistence, archive expansion and redirects. Nothing here grants those
decisions or changes Home, route exposure, sitemap, canonical policy or Graphify.
