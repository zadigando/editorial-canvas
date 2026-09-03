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
