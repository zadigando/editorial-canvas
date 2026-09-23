# Organizations bulk migration — Phase 2A (drafts only)

**Disposable, one-shot, production-only.** This tool creates **21 new
historical Organization drafts** and sets **FPT Industrial's sector to
`Automotivo`**. That is the whole write set: 22 operations, frozen in
`manifest.ts`.

## What it does

- `preflight` (read-only): verifies the 21 local logo files, then reads
  production D1/R2 and prints a deterministic plan:
  `NO_OP_BASELINE`, `UPDATE_EXISTING`, `ALREADY_APPLIED`, `CREATE`,
  `RESUME_CREATED`, `RECONCILED`, `REUSE_MEDIA`, `UPLOAD_MEDIA`. If there is
  any blocker, it exits nonzero.
- `apply`: always runs its own fresh preflight first (there is no way to skip
  it). Then it applies the operations one by one in manifest order: the 21
  CREATE rows, then FPT. It stops at the first failure, then runs postflight
  automatically.
- `postflight` (read-only): proves all 21 drafts are exact and unpublished,
  that FPT's sector is `Automotivo`, that the 10 baseline Organizations match
  the pre-apply baseline (including their publication heads), that the 5
  locked clients are still `current`, and that every uploaded logo is stored
  in R2 and referenced by its Organization. It requires the pre-apply baseline
  file, and there is no mode that accepts the current live state instead.

Every route also enforces two server-side invariants that don't depend on
any local file:

- each of the 10 baseline Organizations is published;
- each baseline draft equals its published revision (FPT may differ only in
  `sector`).

Pending, unpublished edits on any baseline Organization are therefore a
blocker.

## What it cannot do

- **Publish.** There is no publish route, operation, flag or call anywhere in
  this tool. Phase 2A ends with verified drafts, and public `/clientes` is
  unchanged. Publication is a separate, later phase that follows human review.
- Write the 8 REVIEW brands or the 2 EXCLUDE items. It also never reserves
  their slugs or uploads their logos.
- Modify ACAV, FOTON, Grupo ZF, Librelato, Grupo SVD, Clarion Events,
  Horizonte Turismo, Hotel Don Raúl or Iveco.
- Touch FPT's logo, logo review, summary, body, highlights, relationship,
  history or canonical URL.
- Target staging or any other database or bucket. There is no override flag.
  The client refuses to run unless `wrangler.jsonc` binds exactly
  `mm-editorial-production` (`2b7740a3-4e23-478c-bedb-e59b66ee186e`) and
  `mm-editorial-production-media`, and the Worker URL is
  `https://mm-editorial-organization-import-once.<subdomain>.workers.dev`.

## Temporary Worker

`worker.ts` is deployed as **`mm-editorial-organization-import-once`**. It is
never the real `mm-editorial` Worker. It exists only so that `core.ts` can
use native D1/R2 bindings (the same bridge pattern as
`tools/release-import/one-shot/`). All mutations use canonical application
paths:

- **Create:** `services.organizations.drafts.create`, with the same
  unclassified name + slug shell that the Admin "Nova organização" creates.
  The only difference is the content ID. The importer uses a **deterministic**
  ID, `org-import-2a-<hash of phase + sourceBrandId>`, instead of a random
  UUID. That ID is the proof that a draft belongs to the importer. A
  hand-made draft always has a random UUID, so it can never be reconciled or
  resumed as an importer draft.
- **Save:** the Organization Admin save (`createOrganizationAdminOperations`)
  with the one-shot actor `organization-import:phase-2a-one-shot` injected.
- **Logos:** the native media upload handler (`createUploadMediaHandler`).

### Reads and request budget

Each request takes **one fresh snapshot**: a single D1 `batch` of 8
read-only SELECTs. That is one consistent transaction, and each row is
validated through the canonical draft/revision schemas. The snapshot is
reused for the rest of the request and never cached between requests. The
tool uses no parallelism within a request and has no module-level mutable
state.

Measured counts (tests pin them):

| Route                                       | D1 statements              | R2 calls       |
| ------------------------------------------- | -------------------------- | -------------- |
| preflight (any state)                       | 15 (8 once FPT is applied) | 21 heads       |
| apply-one CREATE (constant for rows #1–#21) | 36                         | 1 head + 1 put |
| apply-one CREATE, already reconciled        | 8                          | 1 head         |
| apply-one FPT update / already applied      | 38 / 8                     | 0              |
| postflight                                  | 8                          | 21 heads       |

Each route stays below 50 D1 + R2 operations combined. 50 is the lowest
per-invocation D1 query limit Cloudflare documents (Workers Free), so the
importer doesn't depend on the account's plan.

### Required secrets (never tracked)

| Secret                             | Value                                       |
| ---------------------------------- | ------------------------------------------- |
| `ORGANIZATION_IMPORT_TOKEN`        | a fresh random bearer token                 |
| `ORGANIZATION_IMPORT_MANIFEST_SHA` | the manifest SHA-256 printed by `preflight` |

The Worker refuses every request when either secret is missing, or when its
own compiled manifest does not hash to `ORGANIZATION_IMPORT_MANIFEST_SHA`.

## Manifest SHA

`computeManifestSha256()` hashes `canonicalManifest()`: all 22 operations
(including each logo's path, MIME, dimensions, byte size, SHA-256 and media
ID) plus the baseline/locked/review/exclude lists, serialized with sorted
keys. The test suite pins the value, and every client run prints it. The
client and the Worker compute it independently from the same module. `apply`
and `postflight` require `--confirm <sha>`. There is no "latest manifest"
behavior.

## Logo rights and accessibility

`apply` also requires `--confirm-logo-rights <sha>`, which must be the same
manifest SHA. Passing it is the operator's explicit confirmation that MM holds
usage rights for all 21 logos and approves the manifest `alt` values. The
Worker re-checks it on every `apply-one`. Only then does the canonical save
record the rights/accessibility review for each logo, attributed to the
one-shot actor. The regular publication gate is unchanged.

## Operator sequence (manual — nothing here runs automatically)

Run these from `tools/organization-import/` unless noted:

1. Deploy: `npx wrangler@4.130.0 deploy --config wrangler.jsonc`
2. Set the secrets:
   `npx wrangler@4.130.0 secret put ORGANIZATION_IMPORT_TOKEN --config wrangler.jsonc`
   `npx wrangler@4.130.0 secret put ORGANIZATION_IMPORT_MANIFEST_SHA --config wrangler.jsonc`
3. Preflight (from the repo root; the token comes from the environment or
   `--token-file`, never from an argument):
   ```
   ORGANIZATION_IMPORT_TOKEN=… npm run organizations:import:preflight -- \
     --worker-url https://mm-editorial-organization-import-once.<subdomain>.workers.dev
   ```
   Expect 21 `CREATE`, 21 `UPLOAD_MEDIA`, 1 `UPDATE_EXISTING` and 9
   `NO_OP_BASELINE` lines, with no blockers.
4. Apply (only after reviewing the plan):
   ```
   npm run organizations:import:apply -- --worker-url … \
     --confirm <sha> --confirm-logo-rights <sha>
   ```
5. Postflight (standalone; apply also runs it automatically):
   ```
   npm run organizations:import:postflight -- --worker-url … --confirm <sha>
   ```
6. Review the drafts in the Admin. Publication is a separate phase.

The local ledger and the pre-apply baseline live in the gitignored
`.content-organization-import/` directory (`--ledger` overrides the path).

## Partial failure and retry

- Just re-run the same `apply`. Live state always wins over the ledger.
- A row that is already exactly applied (for example after a lost response)
  shows up as `RECONCILED`, with no writes.
- A create whose first save never landed shows up as `RESUME_CREATED` and is
  saved in place, never duplicated. This only happens when **all** of the
  following hold; otherwise the tool fails closed:
  - the deterministic importer content ID;
  - version 1, with `created_at` equal to `updated_at` (never saved);
  - not trashed;
  - metadata is exactly `{name, name-derived slug, unclassified}`, so no
    summary, sector, logo, highlights or period;
  - the canonical empty body;
  - no logo review rows;
  - no publication head or events;
  - no canonical or alias URL owned by it, and `/clientes/<slug>` not
    reserved by anyone else.
- Logos are uploaded **before** the draft is created. An interruption
  therefore leaves at most a content-addressed media asset, which the next
  run reuses (`REUSE_MEDIA`). The tool never deletes it automatically and
  never re-uploads different bytes under the same key.
- Losing the local ledger never causes duplicates: the Worker never trusts
  it. A forged or stale ledger can only make postflight fail. Apply ignores
  it for every decision.
- The **pre-apply baseline file** (`ledger.baseline.json`) is captured once,
  from the untouched initial state only. Each run re-verifies it against its
  own fingerprint. If it is lost after any Phase 2A write, apply and
  postflight both **stop**; the baseline is never re-captured from live state
  that might already have drifted. Restore the file, or stop for human
  review.
- Anything divergent (a different summary, an extra or unknown Organization,
  a duplicate name or slug, a published import draft, a locked client that is
  no longer `current`, FPT with a different sector, or a baseline that drifted
  since the first apply) **fails closed**. Nothing is rolled back or deleted
  automatically.

## Cleanup (only after publication is fully finished)

1. `npx wrangler@4.130.0 delete --config wrangler.jsonc` (from this directory)
2. Discard the token: shell history, any `--token-file`, and the environment
   variable.
3. Archive or delete `.content-organization-import/` locally.
