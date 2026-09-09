# Editorial persistence — Phase 1 (Articles: drafts, revisions, publication)

This is the D1-backed persistence foundation the future `/admin` will call.
No UI, no auth, no upload, no R2 and no public-route wiring exist yet — this
slice proves the persistence engine only. See the PR/commit description for
the full scope; this file covers local setup and the persistence boundary.

## Scope

Articles only (`kind: "release" | "editorial"`). Cases/Events/Organizations/
People/Metrics/Backstage/Historical brands/Media mentions are **not**
modeled here. The schema (`db/migrations/0001_init.sql`) is intentionally
narrow rather than a speculative generic CMS schema; a future entity would
get its own tables following the same shape (identity table + working-draft
table + append-only revision table), not a shared generic one.

## Local D1 setup

Local dev/test persistence uses **real Cloudflare D1 semantics** via
[`miniflare`](https://www.npmjs.com/package/miniflare) (the same local D1
emulator `wrangler dev`/`wrangler d1` use), pinned to the latest **stable**
release (`4.20260730.0` — not the `5.x` line, which is currently alpha-only
with a still-changing constructor API). Everything runs fully offline: no
Cloudflare login, no remote database, no production database ID anywhere in
this repository.

```bash
# Apply migrations to the local, persisted dev database
# (.wrangler/mm-editorial-d1-local/ — already gitignored, survives restarts)
npm run db:migrate:local

# Wipe the local dev database (safe — it's local-only, gitignored)
npm run db:reset:local

# Run just the persistence tests
node --experimental-strip-types --test tests/editorial-persistence.test.ts
```

`npm test` never touches `.wrangler/mm-editorial-d1-local/` — every test in
`tests/editorial-persistence.test.ts` opens its own isolated, ephemeral
miniflare/D1 instance (`tests/helpers/local-d1.ts`), so the full suite never
depends on a manually-provisioned database or a developer's machine state.

## Server-only boundary

Everything under `src/server/editorial/` is server-only. `vite.config.ts`
already enforces this at build time (`importProtection.client.files:
["**/server/**"]`) — the client bundle cannot import from this directory at
all. `db/d1-types.ts` declares a minimal, hand-written `D1Database` shape
(not the full `@cloudflare/workers-types` package) that both a real
Cloudflare D1 binding and miniflare's local D1 structurally satisfy, with
zero import coupling to either.

**`miniflare` itself never appears under `src/`** — only under `tests/` and
`tools/editorial-db/migrate-local.ts` (a standalone script, never part of
the Vite/Nitro build graph). This guarantees it can never reach the
production Cloudflare Worker bundle, even transitively.

## Persistence boundary: reuse, not reinvention

This layer **records trusted decisions**; it does not make them. In
particular:

- `article-revisions.ts` builds every new revision through the *existing*
  `assembleArticleRevision()`, `articleMetadataFingerprint()` and
  `contentFingerprint()` (`src/content/**`) — never a second fingerprint
  system. The same function re-validates a revision on every read, so
  corrupt/tampered persisted JSON is rejected before it reaches the rest of
  the application (see `CorruptPersistedDataError`).
- `publication.ts`'s `publishProductionPackage()` takes the *result* of the
  real `assessArticleProduction()` (`src/application/article-production.ts`)
  and persists it if and only if `state === "READY"`. It never
  re-implements readiness/authorization/SEO rules itself.
- New CMS-authored revisions use `provenance: { system: "native" }` — never
  fabricated WordPress IDs, source URLs or staged keys.

## Immutability

`article_revisions` rows are never updated — enforced both by application
design (no repository function issues an `UPDATE` against that table) and
by a database trigger (`article_revisions_immutable`) that makes any
`UPDATE` fail outright. Correcting a revision means creating a new one.

## Publication vs. drafting

`article_drafts` (editable working state), `article_revisions` (immutable
history) and `article_publication_head` (the public pointer) are three
separate tables on purpose. Saving a draft or creating a revision never
touches the publication pointer; only `publishProductionPackage()` and
`withdrawPublishedArticle()` do. Withdrawal deletes the pointer row — it
never deletes a revision, a draft or a canonical URL reservation, and never
mutates a revision's provenance/availability.
