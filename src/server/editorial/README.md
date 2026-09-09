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

## Runtime composition (accessing editorial persistence from server code)

`src/server/editorial/runtime/` is the one boundary server-side application
code (a future route, server function, or `/admin` handler) should go
through to reach editorial persistence — never by reading `env` directly:

- **Binding name:** `EDITORIAL_DB` (a `D1Database`, see `db/d1-types.ts`).
  Chosen once, used consistently in local dev, tests and any future
  production deployment.
- **`runtime/env.ts`** — `extractEditorialBinding(env)` structurally
  validates `env.EDITORIAL_DB` (prepare/batch/exec present) and throws a
  specific `MissingEditorialBindingError` — never an in-memory mock — when
  it is absent or malformed. The only file that knows the binding's name.
- **`runtime/request-context.ts`** — a request-scoped
  `AsyncLocalStorage<{ env: unknown }>`, installed once at `src/server.ts`'s
  own `fetch(request, env, ctx)` (wrapping the existing call into the
  TanStack Start server entry). This is the same kind of primitive TanStack
  Start itself uses internally for `getRequest()`/`getCookie()` — it safely
  isolates concurrent in-flight requests in the same Worker isolate,
  unlike a mutable module-global (`let currentDb = env.EDITORIAL_DB`),
  which a second concurrent request would silently overwrite.
- **`runtime/services.ts`** — `createEditorialServices(db)`, a small,
  grouped (`drafts`/`revisions`/`urls`/`publication`), dependency-free
  composition over the *existing* persistence functions — no new SQL, no
  new business rules, no class/DI framework. Knows nothing about Cloudflare
  or the current request, so tests call it directly with any D1Database
  (real or local).
- **`runtime/index.ts`** — `getEditorialServices()`, combining the two
  above: reads the current request's env, validates the binding, returns
  composed services. This is what future server-side code calls. It fails
  **lazily** — only when actually invoked — so the binding's absence never
  breaks the current public site, which never calls it.

## Local development

`npm run dev` (`vite dev`) does **not** provide a Cloudflare env at all —
the `nitro` plugin (which is what gives a request access to `env`/`ctx`,
via the `cloudflare-module` preset) is only added to the Vite build for
`command === "build"` in `vite.config.ts`, never for `dev`. This is a real,
confirmed limitation of the pinned stack, not an oversight: under ordinary
`npm run dev`, `getEditorialServices()` always throws
`MissingEditorialBindingError`, exactly as it should with no binding
present — the dev server simply never reaches the branch of
`src/server.ts` that would supply one.

To actually run the built Worker locally with a real, working D1 binding,
use `wrangler dev` against the build output — this **is verified working**
in this repository's environment, fully offline, with no Cloudflare login
and no remote resource:

```bash
npm run build   # produces .output/server/index.mjs (cloudflare-module preset)
```

Then, outside this repo (never committed — see "why no wrangler.json is
checked in" below), create a minimal wrangler config:

```jsonc
// wrangler.local.jsonc — NOT committed, local-only
{
  "name": "mm-editorial-local-dev",
  "main": ".output/server/index.mjs",
  "compatibility_date": "2024-09-19",
  "compatibility_flags": ["nodejs_compat"],
  "d1_databases": [
    {
      "binding": "EDITORIAL_DB",
      "database_name": "mm-editorial-local-only",
      // Any string works here for local-only dev — wrangler's `--local`
      // mode never validates this against Cloudflare's API. Replace with
      // the real ID only once a real database exists (see "Production
      // binding" below).
      "database_id": "00000000-0000-0000-0000-000000000000"
    }
  ]
}
```

```bash
npx wrangler dev --config wrangler.local.jsonc --local \
  --persist-to .wrangler/mm-editorial-d1-local
```

This was smoke-tested directly while building this slice: a minimal Worker
with an `EDITORIAL_DB` D1 binding genuinely receives a working D1Database
under `wrangler dev --local` (confirmed `prepare`/`bind`/`run`/`first`/
`exec` all work, no login prompt, no remote call) — the same local D1
engine (`workerd` + miniflare's storage layer) this repo's tests already
use directly via `miniflare`. Pointing `--persist-to` at the same
`.wrangler/mm-editorial-d1-local/` directory `npm run db:migrate:local`
already uses means the running app and the CLI migration tool share the
same local data.

**Why no `wrangler.json`/`.jsonc`/`.toml` is committed to the repo root:**
Nitro's `cloudflare-module` preset defaults `cloudflare.deployConfig` to
`true`, meaning **any** such file in the repo root (or `cloudflare.wrangler`
config passed into `nitro()` in `vite.config.ts`) gets merged into an
auto-generated `.output/server/wrangler.json` on every `npm run build` —
including the builds run for this task's own validation. Committing a
binding (even with an obviously-fake local ID) risks it being mistaken for
real deploy config later. Confirmed by inspecting a real build: today's
`.output/server/wrangler.json` contains no `d1_databases` entry at all.

## Production binding (deferred, not provisioned)

No production D1 database exists, and this repository does not claim one
does. When one is created (`wrangler d1 create <name>` — a real Cloudflare
action deliberately **not** performed in this slice), add its real
`database_id` either to a checked-in `wrangler.jsonc` or to
`nitro({ cloudflare: { wrangler: { d1_databases: [...] } } })` in
`vite.config.ts` — at that point, and only then, `npm run build`'s
auto-generated deploy config will actually declare the `EDITORIAL_DB`
binding. Until that happens, no build output here references any D1
database ID, real or placeholder.

Production **migrations** remain the explicit, separate operational step
they already are locally (`npm run db:migrate:local`'s production
equivalent would be `wrangler d1 migrations apply <name> --remote`, run by
a human, never automatically from application startup or build — see
"Migrations at runtime" below).

## Migrations are never run automatically at runtime

`runtime/index.ts`'s `getEditorialServices()` does not call
`applyMigrations()` and never will as part of this composition boundary —
migrations stay an explicit, separate operational step
(`npm run db:migrate:local` locally; a human-run `wrangler d1 migrations
apply` in production). Application startup and every request served by
`src/server.ts` never mutate schema.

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
