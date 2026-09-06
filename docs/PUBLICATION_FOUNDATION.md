# Publication foundation — Slice 01

Scope: characterize the current provider and introduce an **unconnected** future
policy. No provider, CMS type, fixture, route, Homepage component or environment
configuration is switched or corrected by this slice.

## Running the checks

Use Node 22.18+ (validated on Node 24) and the project's installed dependencies:

```sh
npm test
npm run typecheck
npx eslint src/content tests
npm run build
```

No new dependency or lockfile update is needed. Tests use `node:test`; the current
CMS harness uses the existing TypeScript compiler to execute actual source in
fresh in-memory module caches. It replaces only `import.meta` with explicit test
environment values. It does not copy visibility functions, mutate `process.env`,
load Vite configuration or modify application fixtures on disk. Test files are
also typechecked by `tsconfig.tests.json`.

## Current visibility: characterized, not endorsed

`development` means `import.meta.env.DEV === true`; `presentation` means DEV is
false and `VITE_PRESENTATION_MODE === "true"`; `public` means both are false.
These are explicit harness inputs, not a promise that a Vite mode name alone sets
DEV. The active implementation remains `src/cms/providers/local.ts`.

| Record                                       | Development | Presentation | Public |
| -------------------------------------------- | ----------- | ------------ | ------ |
| Ordinary published + approved                | Yes         | Yes          | Yes    |
| Ordinary unapproved, draft or archived       | No          | No           | No     |
| Sample, even draft/archived/unapproved       | Yes         | No           | No     |
| Presentation, even draft/archived/unapproved | Yes         | Yes          | No     |
| Both sample and presentation flags           | Yes         | Yes          | No     |
| Approved + presentation flag                 | Yes         | Yes          | No     |
| Ordinary published/approved with future date | Yes         | Yes          | Yes    |

The matrix is exercised through list AND slug methods for Cases, Releases,
Events and Posts. Clients have a separate approval/sample gate. HomeProof adds
an ALL-referenced-clients-allowed requirement; ordinary content does not.

Known contradictions have `UNDESIRABLE` test names:

- Future `publishedAt` does not embargo content.
- Presentation takes precedence over sample, permitting a contradictory sample
  record in presentation. No such new fixture is introduced into the app.
- Special flags bypass draft/archived status and approval.
- Approval does not promote a presentation-marked record to final production.
- The real HomeProof presentation module references sample-only Clients. Those
  Clients are denied in presentation, so the entire module is excluded. The test
  removes dependencies ONLY in its isolated memory copy to demonstrate the cause.

Related-content tests also document invisible/missing refs, unused `clientIds`,
duplicate output and the absence of equivalent dependency validation on Cases.
The real dataset still yields three non-sample Home stream items in development
and presentation, zero in public; proof is allowed only in development.

## Future contracts

`src/content/domain/publication.ts` defines only identity, provenance,
revision-specific authorization, availability and delivery inputs. It does NOT
replace Client/CaseStudy/Release/EventEntry/Post.

- Identity is `{ contentId, revisionId }`, independent of URL/slug.
- Provenance is native, WordPress or another named external source. WordPress
  carries source site/type/ID, original URL and optional original dates, plus
  extraction time. Raw HTML, import hashes, retries and transformation versions
  belong to future staging, not this contract.
- Authorization refers to the exact content AND revision, with approval time and
  effective NEW-site publication time. A historical publication date is not this
  publication time and never grants authorization.
- Availability is active, archived or withdrawn. Archived means retained/read-only
  and can remain public when authorized. Withdrawn is denied in every channel.
  Merely being old or imported does not change availability.
- Exposure (`standard`, `fixture`, `presentation`) and channel are trusted adapter
  inputs, separate from editorial truth. A single exposure value replaces
  contradictory flags; legacy flags are rejected at this boundary.

## Pure policy API

```ts
evaluatePublication(input: unknown): PublicationDecision
```

Input shape:

```ts
{
  revision: { identity, provenance, availability, authorization? },
  exposure: "standard" | "fixture" | "presentation",
  channel: "development" | "presentation" | "public",
  now: "2026-09-03T12:00:00Z",
  includeFixtures?: boolean
}
```

Output is `allowed` with a basis, `denied` with a reason, or `invalid` with issue
paths/messages. The function validates untrusted shape and fails closed. It reads
no environment, system clock, CMS, network, React or route state and has no effects.

| Future input                                              | Decision                    |
| --------------------------------------------------------- | --------------------------- |
| Authorized standard revision, effective time <= now       | Visible                     |
| Native/legacy/external origin without authorization       | Hidden                      |
| Selected presentation content in development/presentation | Visible, not approved       |
| Selected presentation content in public, even approved    | Hidden                      |
| Fixture in development with explicit opt-in               | Visible                     |
| Fixture without opt-in or in another channel              | Hidden                      |
| Standard publication scheduled after now                  | Hidden until effective time |
| Withdrawn revision                                        | Hidden in all channels      |
| Old or archived authorized revision                       | Visible                     |
| Contradictory/unknown fields or malformed authorization   | Invalid                     |

Presentation exposure is explicitly a review override of ordinary publication
eligibility, not a public grant or authentication mechanism. Scheduled content
may be reviewed there. The real authorization/access layer remains out of scope.

## Validation and revision invariant

Zod validates only this boundary: strict object shapes, exclusive exposure,
nonempty opaque identities, positive safe-integer WordPress IDs, HTTP(S) URLs,
matching source origins and timezone-qualified valid timestamps. Approval cannot
be in the future or after the effective publication time; extraction cannot be
in the future or before supplied source publication/modification timestamps.
Native/external variants cannot masquerade as WordPress through extra fields.
Fixtures cannot carry public authorization.

Authorization must match both identity fields. Editing requires a NEW immutable
revision ID supplied by the eventual editor/adapter. Reusing the previous approval
for that ID is invalid; removing approval leaves the new revision denied while
the previous authorized revision remains independently public. This slice does
not store revisions, compare bodies or select the public revision. It cannot
detect an editor illegally mutating a body while reusing the same revision ID.

## HomeProof future resolution

Do not expose all samples in presentation. Separate real historical organization
references from synthetic fixtures, with their own explicit review selection and
later public authorization. Resolve the proof and its required real dependencies
under the same channel policy. Do not imply current-client status. Integrate only
after the relationship/domain slice and presentation compatibility review.

## Intentionally not integrated

No active import points from `src/cms`, routes or components to `src/content`.
No workflow roles, persistence, authentication, scheduler, CMS, importer, URL
registry, Article/Organization migration or HomeProof compatibility fix is added.
No automatic public-revision replacement occurs. All frozen presentation files
and existing visibility behavior remain unchanged.

## Slice 02 — content domain and relationships

`src/content/domain/archive.ts` adds parallel future contracts; it does not migrate
the active CMS. New tests import these modules directly with Node, without the
legacy `tests/helpers/current-cms.ts` transpilation harness.

### Entities and editorial truth

- **Organization** identifies an institution, not a current MM client. Its optional
  `mmRelationship` is absent, explicitly `unclassified`, or source-supported
  `current` / `historical`. Optional periods retain year/month/day precision. A
  current profile cannot carry an end date. Classification never grants publication.
- **Article** has `kind: release | editorial`, sharing identity, revision,
  provenance, publication, URLs and associations. Optional person/institution/no
  byline supports a later editorial decision. Rich body is deliberately deferred.
- **Case** describes a documentary operation, without mandatory
  challenge/solution/result fields. It supports opaque evidence/media IDs.
- **Event** represents an occurrence, not an imported category. Day-precision
  dates or offset-qualified instants with a timezone describe the occurrence;
  optional location is independent of new-site publication time.

All entities compose Slice 01 `RevisionCandidate`. Shared runtime checks now live
in `validation/revision.ts`; `validation/publication.ts` retains channel/exposure,
fixture restrictions and injected-clock checks. Original source dates remain in
provenance; effective publication remains in revision authorization. The archive
validator checks structural/relative time consistency, not eligibility at `now`.
Only `evaluatePublication()` evaluates that eligibility. No second approval or
provenance model is introduced.

### Single-write relationship direction

| Owner        | Authoritative outgoing references                         |
| ------------ | --------------------------------------------------------- |
| Article      | `organizationRefs`, `caseIds`, `eventIds`, `taxonomyRefs` |
| Case         | `organizationRefs`, `eventIds`                            |
| Event        | `organizationRefs`                                        |
| Organization | None                                                      |

An organization reference has exactly one contextual role: `operation-client`,
`mentioned` or `partner`. `operation-client` says nothing about the company's
current MM relationship. Repeated organizations, including conflicting roles,
are rejected; adapters must resolve them explicitly rather than silently dedupe.

`buildRelationshipIndex(unknown)` first audits a complete snapshot, then returns
either `{ valid: false, diagnostics }` or `{ valid: true, index, diagnostics: [] }`.
The index derives `articlesForOrganization`, `casesForOrganization`,
`eventsForOrganization`, `articlesForCase`, `articlesForEvent`, `casesForEvent` and
`relatedContentForOrganization`. Queries preserve snapshot order and return
detached data. Unknown anchors return `null`; known anchors with no relationships
return empty collections. No inverse ID arrays are stored.

**These are structural queries, not public-content queries.** They can return
unapproved or withdrawn records. A future service must select an appropriately
authorized snapshot and resolve dependency policy before public delivery. There
is no such integration in this slice.

### Boundary and integrity validation

`auditContentSnapshot(unknown)` aggregates diagnostics with paths rather than
throwing on the first error. It checks strict entity shapes, allowed roles,
global content-ID uniqueness, typed/missing targets, impossible self-references,
duplicate/conflicting references, taxonomy targets/kinds and exact public-path
collisions. Invalid rows are reported while other parseable rows are audited.
An invalid snapshot is never returned as a silently repaired collection.

A snapshot contains one selected revision per content ID, not revision history.
Media/evidence IDs are checked for shape and duplication only; existence, rights,
storage and rendering await the media foundation. Taxonomy term IDs form a
separate namespace. Content IDs are global across all four entity collections.

`PublicUrl` is optional and separate from identity: a canonical site-relative path,
optional slug and historical paths. Existing root-level WordPress paths remain
representable. Unsafe paths, queries/fragments and traversal are rejected. Exact
path collisions are diagnosed, but URL normalization, redirects, routing and a
persistent registry are not implemented.

Sector/topic/tag terms use explicit typed IDs, distinct from Organization and
Article kind. Duplicate labels are permitted. WordPress categories named `ZF`
or `Eventos` create neither organizations nor events and cannot classify clients.
Any future mapping requires explicit migration/review decisions.

The HomeProof example test uses a real-domain historical Organization plus a Case
with explicit presentation selection. Both can be reviewed without synthetic
fixture exposure, current-client classification or public approval. This
demonstrates the future separation; the existing HomeProof bug stays characterized
and unchanged.

Deferred: active adapters/consumers, persistent revisions, importer, rich bodies,
asset/evidence entities, authorship policy, CMS, routes, public dependency selection
and redirect infrastructure. No environment flags belong to archive entities.

## Slice 03 — isolated legacy probe

See [WORDPRESS_PROBE.md](WORDPRESS_PROBE.md) for the bounded GET-only sample,
raw-staging boundary, diagnostics and metadata-only candidate validation.
The active CMS and all Slice 01/02 domain contracts remain unchanged.

## Slice 04 — isolated editorial document

See [EDITORIAL_DOCUMENT.md](EDITORIAL_DOCUMENT.md) for the closed body grammar,
inert normalization, media-reference and embed boundaries, diagnostics and
completeness states. Raw staging remains separate. Body normalization does not
require Article classification or confer publication authorization. No renderer
or active consumer is introduced; Article's current metadata contract is unchanged.

## Slice 05 — isolated presentation adapter

See [EDITORIAL_RENDERER.md](EDITORIAL_RENDERER.md) for the semantic React renderer,
single input-validation boundary, explicit media resolver, accessibility diagnostics
and SSR tests. It lives outside `src/content` so the domain remains framework-free.
All active consumers and the Slice 04 document/normalizer remain unchanged.
(Current location: graduated to `src/rendering/editorial-document` — see
[CANONICAL_CONTENT_BODY.md](CANONICAL_CONTENT_BODY.md).)

## Slice 06 — Article revision assembly

See [ARTICLE_REVISION_ASSEMBLY.md](ARTICLE_REVISION_ASSEMBLY.md) for exact metadata/
body binding, deterministic fingerprints, snapshot integrity and separate readiness
and authorization gates. Expected bindings require immutable retention upstream;
the probe only proposes initial unapproved bindings. Active consumers and the
existing publication policy remain unchanged.
