# Article revision assembly — Slice 06

Isolated composition of Article metadata and an exact document revision. No
Article route, active CMS consumer, renderer or previous publication semantics
change. All release/editorial/native/WordPress/external records use the same path.

## Binding, not a second Article model

`ArticleRevisionContent` composes `article`, `body`, `binding`, `assemblyId`.
`DocumentRevisionArtifact` contains explicit content/revision IDs, validated
EditorialDocument, generic source/normalization trace and normalization status.
Media references stay owned by Article/document; review targets are derived, not
copied into another asset collection. Article's existing contract is unchanged.

`DocumentRevisionBinding` is an **expected immutable manifest** held by a trusted
revision adapter/registry, separately from the received body. It records:

- exact contentId and revisionId;
- metadata, document and trace SHA-256 fingerprints;
- bound normalization assessment and manifest version.

`assembleArticleRevision(input, policy?)` is async and receives unknown Article,
body, expected binding and complete structural snapshot. It validates boundaries,
compares identities/fingerprints, checks the supported normalization version and
calls the existing `auditContentSnapshot()`. The snapshot must contain the exact
Article, not a same-ID substitute. Errors accumulate; invalid results have no value.
The function never mints a replacement expected binding or chooses a latest body.

## Deterministic identity and trust limits

Fingerprints use SHA-256 through standard Web Crypto, over canonical JSON with
sorted object keys and meaningful array order. No clock, randomness, database,
Node-specific import or new dependency. `contentFingerprint()` expects trusted
JSON values; assembly validates untrusted artifacts before hashing them.

Body digest covers the entire normalized document, including media references,
alt/caption and source metadata. Trace digest covers sourceKey, sourceRevision,
normalizationVersion and inputFingerprint. Trace is vendor-neutral; raw source,
WordPress post IDs, HTML and parser diagnostics remain in staging.

Metadata digest includes identity and editable Article fields/provenance. It
excludes authorization, availability and extraction time: these are lifecycle or
operational metadata. Approval/withdrawal/re-extraction do not rewrite the body.
Original source dates and public URL remain covered. Normalization assessment is
separately bound. Assembly ID is a version-prefixed digest of the complete binding.

Editing body/media/metadata requires a new revision and binding. Passing Body B
with Body A's retained binding fails. Copying revision 1's authorization to revision
2 fails the unchanged revision schema. Revision 1 remains independently valid.

`auditRevisionBindings(records)` rejects conflicting manifests for the same
content/revision pair; identical repeats are idempotent. Future persistence must
run this check against **retained records**, not just the incoming batch, and enforce
append/immutable semantics. This slice intentionally adds no persistent registry.

Important limit: hashes are not signatures or authorization. A stateless function
cannot detect a caller replacing both the content and its supposedly authoritative
manifest while hiding all prior records. Keep manifests separate from untrusted
body delivery. Do not regenerate an expected binding on read or approve metadata
before recording its complete content binding. These are adapter/storage duties,
not a security claim that hashing alone prevents malicious replacement.

## Readiness versus authorization

`assessArticleReadiness(validAssembly, reviewEvidence?)` returns `ready`,
`review-required` or `blocked` with diagnostics. It consumes a trusted successful
assembly, not arbitrary cast objects. `evaluateArticleDelivery()` reassembles its
input before invoking readiness/publication, preventing a stale success flag from
making mutated input eligible.

`evaluateArticleDelivery(input, { publication, review?, readinessPolicy? })` returns
assembly, readiness, publication decision and delivery result separately:

| Condition | Outcome |
| --- | --- |
| Invalid assembly | Blocked; publication policy is not called |
| Ready, no authorization | Publication denied; not deliverable |
| Authorized, review-required | Publication remains allowed; default delivery withheld |
| Authorized, ready | Eligible under the existing channel/clock policy |
| Blocked readiness | Never deliverable, even with authorization |

Default `require-ready` delivery policy withholds pending review. A trusted caller
can explicitly choose `allow-review-required` for a review delivery use case;
this does not change authorization or allow blocked assemblies. There is no active
caller selecting either policy yet. Channel/exposure/now remain explicit inputs;
`evaluatePublication()` is unchanged.

## Media/accessibility interface

`ArticleReviewEvidence` is bound to an exact assemblyId. Each derived media target
may have source/accessibility/rights/delivery assessments. Missing assessments
require review; blocked assessments block readiness. Unknown/duplicate targets,
invalid evidence and evidence from another assembly are errors. Targets are paths
within the exact bound revision, not permanent asset IDs or array-based body IDs.

Missing logical media identity and missing alt remain review findings even if a
caller marks review fields ready. Empty alt does not imply decorative approval;
explicit accessibility review can establish that intent for an unlinked image.
Linked empty alt still lacks a textual alternative. No alt is generated.

Generic category/state/code/path/message checks accept upstream editorial,
accessibility or media findings. A renderer adapter can translate its diagnostics
to this interface without content importing presentation. No workflow roles,
rights licenses, storage vendor, final media resolver or approval engine is modeled.
Review evidence is trusted upstream input, not a self-certification API for authors.

An optional `normalization` assessment can explicitly resolve normalization
warnings for this exact assembly without rewriting its historical trace/status.
It can never override a blocked/partial normalized body.

Dependency direction: migration tooling and presentation may consume content;
content does not import either. Domain checks express unresolved semantics, not
instructions about React markup or the renderer's placeholder behavior.

## Probe adapter

`tools/wordpress-probe/assemble.ts` independently attempts assembly for the same
eight staged posts. It accepts only the exact unapproved candidate recomputed from
that stage and explicit classification. Source revision, source key and normalized
input fingerprint must match. It never relabels a mismatched normalized artifact.

The probe creates **initial binding proposals**, not authoritative persisted
manifests. Reimports must compare these proposals with retained bindings before
accepting changes. The probe refuses approved candidates; it cannot attach a new
body to previously authorized metadata. No generated proposal is committed.

Three confirmed candidates (16912, 16908, 16905) can assemble. Five unresolved
classifications retain normalized bodies but no fabricated Articles. Media/rights/
accessibility and legacy mapping/featured-media association remain explicitly
review-required. Featured media is not injected into the body. Existing Article
authorization remains absent; the probe never publishes.

`content:probe` adds `articleAssemblies` alongside previous staging/body results.
Per-record errors do not discard raw staging or other records. No sample expansion,
asset download or WordPress write occurs. Generated reports remain ignored.

## Validation and deferred work

```sh
npm test
npm run typecheck
npx eslint src/content src/presentation/editorial-document tests tools/wordpress-probe
npm run build
npm run content:probe
```

Tests cover identity/trace/document/metadata mutations, stale approval, manifest
rebinding, source/kind independence, media/readiness evidence, integrity and
deterministic hashing/delivery. This is eight-post evidence, not full-archive support.

Deferred: trusted immutable manifest persistence/registration, review-evidence
storage, editor workflow and revision selection, media rights/delivery decisions,
Article routes, active CMS adapters and any presentation changes.
