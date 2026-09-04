# Foton editorial evidence pilot — Slice 10

Scope: post **16905** only, on top of `6902a118106fa4d0f107c4c4cf24f9526d85fb4e`.
No Article metadata, document, binding, authorization, URL decision, route, SEO
policy, media bytes or visual composition changed. The two ZF pilots are untouched.

## Implemented boundary

The existing `ArticleReviewEvidence` / `articleReviewSchema` remains the only review
contract. Generic checks gain optional `evidenceRequired: true` and `aspects`:

```ts
{ aspect, state: "ready" | "review-required" | "blocked", basis: [
  { record, fingerprint, locator, fact }
] }
```

A ready aspect requires at least one nonempty source fact and SHA-256 record
fingerprint. An evidence-required ready check requires aspects. Duplicate aspects,
unknown fields, invalid digests and aggregate states more permissive than an aspect
are rejected as `INVALID_REVIEW_EVIDENCE` by existing readiness evaluation. A
conservative aggregate may remain pending even with proven subfacts. Missing
evidence in a pending check stays pending, never defaults to ready.

This is backward-compatible, opt-in substantiation of **trusted** adapter input,
not an approval service or verifier of legal documents. Existing trusted adapters
without these fields keep their semantics. Schema validity cannot prove an
authored fact true; code review must inspect cited evidence. Removing the opt-in
requirement or substituting retained evidence is not an authorized way to clear
a check. Hashes identify evidence; they are not signatures or permissions.

`src/presentation/article-review/foton-evidence.ts` retains investigated facts as
data; `getFotonReviewEvidence()` returns detached copies. `foton-fixture.ts` uses
that evidence in its existing review field. No bindings are recomputed on reads.
No new readiness engine, media target collection, network code or persistence.

The existing flow is unchanged: fixed Article/body/binding are assembled, then
`assessArticleReadiness()` evaluates assembly-scoped evidence, then
`assessArticleProduction()` evaluates public admission with an unresolved URL.
The renderer/page receives no audit dossier or raw HTML.

## Exact evidence inspected

1. Existing bounded probe, rerun without changes at **2026-09-04T17:24:32.109Z**:
   `.content-probe/raw-staging.json` and `report.json` (ignored, not committed).
   Source key `https://mmeditorial.com.br/|post|16905`, response fingerprint
   `3feae0b1256f66327f531e5684eb4797b2f16593092df61b02b9d61414bb9549`.
   This equals the retained body trace source revision. The live normalized
   document and binding proposal exactly match the fixture, without replacement.
   Public request:
   `https://mmeditorial.com.br/wp-json/wp/v2/posts/16905?context=view&_embed=wp%3Afeaturedmedia%2Cwp%3Aterm`.
   No media binaries, attachment pages or additional posts were fetched.
2. `/categories`, `/tags`, `/_embedded/wp:term`: category **127**, `Foton` / `foton`;
   category **1**, `Sem categoria` / `sem-categoria`; no tags. The existing probe's
   Organization proposal is `proposed` / `unreviewed`, based on category 127.
3. `/featured_media` and `/_embedded/wp:featuredmedia/0/id`: both **16821**.
   Embedded source URL:
   `https://mmeditorial.com.br/wp-content/uploads/2026/07/Caminhoes-Foton-Aumark-S-315-scaled.jpeg`.
   Source dimensions **2560×1866**. `media_details.sizes.portfolio-landscape`:
   `Caminhoes-Foton-Aumark-S-315-800x600.jpeg`, **800×600**, **107192 bytes**.
   This proves the legacy featured association, independent of which older
   attachment page owns that reused WordPress media record.
4. Same embedded media: `alt_text` and `caption.rendered` empty;
   `media_details.image_meta.credit` and `.copyright` empty. Absence does not prove
   no rights exist; these fields simply provide no grant or credit instruction.
5. Local `public/Caminhoes-Foton-Aumark-S-315-800x600.jpeg`: JPEG header
   **800×600**, **107192 bytes**, SHA-256
   `4e4c2074af68def107e229362cc77af169d3f18c9c3092f902ecf71e3b84ba2d`.
   Filename, dimensions and byte count agree with the declared WP variant.
   **Remote/local byte equality was not tested**; matching metadata and the local
   digest do not constitute production asset delivery or reuse approval.
6. `src/cms/mock/presentation-posts.ts` at the baseline commit, SHA-256
   `cae266ff52c637256c0dc12b978a89402d9fbbf1a0aa9ef0a2ea3bade824aeda`:
   `post-presentation-foton-rede.cover.alt` is
   “Fila de caminhões Foton Aumark em pátio de concessionária”. Retained verbatim
   as existing display context, not newly generated or production-approved.
   `publicationApproved` is false.
7. `foton-fixture.ts`, `docs/ARTICLE_REVIEW_VERTICAL.md`,
   `docs/ARTICLE_REVISION_ASSEMBLY.md`, `docs/WORDPRESS_PROBE.md`, and
   `PENDING_CONTENT.md` at the baseline: no final rights/relationship approval
   is established. Some pending-content route descriptions predate the DEV index;
   current code takes precedence. No inspected record supplies a production grant,
   approved Organization mapping, accessibility sign-off or delivery decision.

## Decisions applied to the same revision

| Aspect | State | Meaning / remaining evidence |
| --- | --- | --- |
| Legacy terms inventory | ready | Exact categories/tags known, not interpreted as domain entities. |
| Mapping decision | review-required | No reviewed Organization/role/taxonomy mapping or explicit no-mapping decision. |
| Featured association | ready | WP post 16905 selects attachment 16821; legacy association only. |
| Source identity | ready | WP attachment/site/variant identifiable; remote/local byte equivalence not claimed. |
| Production accessibility | review-required | Empty source alt; presentation copy lacks production review. |
| Reuse rights | review-required | No explicit permission/license for new-site publication or credit instructions. |
| Production delivery | review-required | Local review file exists, but no reviewed production asset/path/identity contract. |

`LEGACY_MAPPING_REVIEW_REQUIRED` is **retained**. Foton is mentioned in the story,
but this does not select a final domain Organization identity or MM relationship.
Category 127 is not automatically an Organization, sector or client. No current
client is inferred. `organizationRefs` / `taxonomyRefs` stay empty; no claim is
made that mapping is unnecessary. A future accepted metadata mapping requires an
explicit **new revision**, not regeneration of this binding.

`FEATURED_MEDIA_REVIEW_REQUIRED` is **retained**, with two technical subfacts
substantiated and three independent production concerns pending. Cover evidence
uses generic checks, not invented body-media targets: zero inline images and no
`mediaIds`. No cover is added to the production package or SEO bridge.

## Exact assembly / machine-derived result

Assembly:
`article-assembly-v1:3076cf6cff293f6d4026877a39173bc6fa979d385b9105a9614c9f9c618af9de`.

Article revision:
`probe-v1:6fba86add70d79935e3a41722b4bc0dbd3296ce0295fff9f6121ad3b31ebf1e9`.
Metadata/body/trace fingerprints remain unchanged and regression-tested. Findings
from another assembly cannot clear this one. Editing metadata fails the retained
binding before readiness/publication, including in DEV composition.

| Result | Before | After |
| --- | --- | --- |
| Assembly | valid | valid, same identity |
| Body | complete; 12 blocks, no inline images | unchanged |
| Readiness | review-required; 2 diagnostics | review-required; same 2 codes |
| Publication policy | denied / unauthorized | denied / unauthorized |
| Production URL | unresolved | unresolved |
| Production assessment | BLOCKED | BLOCKED |

At injected `now = 2026-09-04T12:00:00Z`, the real pipeline yields, in order:

- `CONTENT_REVIEW_REQUIRED`: `LEGACY_MAPPING_REVIEW_REQUIRED` and
  `FEATURED_MEDIA_REVIEW_REQUIRED`.
- `PUBLICATION_DENIED`: `unauthorized`.
- `PUBLIC_URL_UNRESOLVED`.

Source-derived SEO fields remain available but no READY package, production cover,
canonical, sitemap identity or Article JSON-LD is emitted. Proven subfacts never
authorize publication. URL resolution and exact-revision authorization remain
separate decisions outside this pilot.

## Validation / deferrals

Run `npm test`, `npm run typecheck`, affected-file ESLint, `npm run build`, and the
unchanged `npm run content:probe`. Tests exercise evidence requirements, independent
facets, stale evidence/bindings, unchanged media/metadata, deterministic assessment,
DEV/public gating, sitemap/SEO isolation and existing privacy regressions.

Live probe: 8 requested/fetched/staged; 0 HTTP failures; 3 candidate assemblies and
5 unresolved classifications. Foton: exact retained document and binding, complete
body, 2 pending readiness checks, unauthorized. Not archive-wide evidence.

Slice validation: **426 tests passed** (407 retained + 19 new); typecheck,
affected-source/test ESLint and production build passed. The 43 public build
files match the local pre-change build byte-for-byte. The baseline source files
used for that build were checked against the remote tree before editing.

DEV Vite HTTP/SSR: `/releases` and the known Foton detail return 200, one H1,
`noindex, nofollow, noarchive`, no canonical and no Article JSON-LD. Unknown slug
returns 404. Production compiled Worker handler executed directly under Node:
`/releases` returns the 200 noindex placeholder; Foton detail returns 404, no Foton
content/canonical/Article JSON-LD. This is local SSR/handler validation, **not** a
Cloudflare deployment, Worker-emulator or browser visual approval. No remote
deployment/configuration was changed.

Still needed: an explicit mapping/no-mapping decision (and a new revision if
metadata changes); production accessibility review of the chosen asset;
reuse permission/license and required credits; reviewed production asset identity
and delivery mapping. These are independent from later publication authorization
and final public URL review. No reviewer accounts, storage, CMS, approval UI,
archive migration, redirect work or ZF evidence resolution is implemented.
