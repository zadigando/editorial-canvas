# Editorial persistence — Articles, Organizations and Cases

This is the D1-backed persistence foundation used by `/admin`.
Server-side Access authentication, request-scoped services, Article and
Organization and Case authoring/private preview, publication lifecycles and native image
authoring are available. Cloudflare Access remains the external login boundary;
there is no application login page, media library or asset-management UI.

## Scope

Articles (`kind: "release" | "editorial"`), Organizations and Cases are persistent.
Events/People/Metrics/Backstage/Historical brands/Media mentions are **not**
modeled here. The Article schema (`db/migrations/0001_init.sql`), Organization
schema (`db/migrations/0004_organizations.sql`) and Case schema
(`db/migrations/0005_cases.sql`) stay deliberately entity-specific rather than
forming a speculative generic CMS schema. Each has
its own identity, working draft, append-only revisions, publication head, URL
ownership and lifecycle audit.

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
  `AsyncLocalStorage` containing the raw env and untrusted Access assertion,
  installed once at `src/server.ts`'s
  own `fetch(request, env, ctx)` (wrapping the existing call into the
  TanStack Start server entry). Nitro's Vite SSR service forwards only the
  request, whose runtime-owned `runtime.cloudflare.env` carries the bindings;
  direct Worker callers can still pass env explicitly. No global env is read.
  This is the same kind of primitive TanStack
  Start itself uses internally for `getRequest()`/`getCookie()` — it safely
  isolates concurrent in-flight requests in the same Worker isolate,
  unlike a mutable module-global (`let currentDb = env.EDITORIAL_DB`),
  which a second concurrent request would silently overwrite.
- **`runtime/services.ts`** — `createEditorialServices(db)`, a small,
  grouped (`drafts`/`revisions`/`urls`/`publication`), dependency-free
  composition over the _existing_ persistence functions — no new SQL, no
  new business rules, no class/DI framework. Knows nothing about Cloudflare
  or the current request, so tests call it directly with any D1Database
  (real or local).
- **`runtime/index.ts`** — `getEditorialServices()`, combining the two
  above: reads the current request's env, validates the binding, returns
  composed services. This is what future server-side code calls. It fails
  **lazily** — only when actually invoked — so the binding's absence never
  breaks the current public site, which never calls it.

## Editorial authentication contract

`auth/index.ts` exposes three distinct responsibilities together with runtime:

- `getEditorialServices()` (from `runtime/index.ts`) is infrastructure only;
  it does **not** grant permission to a browser request.
- `requireEditorialActor()` authenticates the current Access assertion and
  checks the explicit editor allowlist. It does not require a D1 binding.
- `requireEditorialContext()` authorizes first, then returns `{ actor, services }`
  using the same existing request scope and its real `EDITORIAL_DB` binding.

Configure these **server-only Worker runtime bindings** when Access is provisioned:

| Binding                     | Required value                                                               |
| --------------------------- | ---------------------------------------------------------------------------- |
| `EDITORIAL_ACCESS_ISSUER`   | Exact `https://<team>.cloudflareaccess.com` issuer, without a trailing slash |
| `EDITORIAL_ACCESS_AUDIENCE` | The Access application's audience tag                                        |
| `EDITORIAL_EDITOR_EMAILS`   | JSON array of individually authorized, exact Access email claims             |

No real issuer, audience, editor address or credential is checked in. Email
matching is exact after trimming surrounding whitespace and lowercasing both
configured emails and the verified claim. No wildcard, alias removal or fuzzy
matching is performed. Removing an email
revokes application authorization on subsequent requests using that config.
There is one editorial permission level, no user table and no RBAC.

`jose` verifies **RS256 signature, configured issuer and audience, expiration,
issuance and any not-before claim** against the configured team's Access JWKS
at `/cdn-cgi/access/certs`. A nonempty subject, valid email and human application
token (`type: "app"`, not a service identity) are required. Only the
`Cf-Access-Jwt-Assertion` credential is read; an email header or cookie alone
never grants access. The key URL never comes from the token. Public signing keys
are cached with bounded resolver storage, refresh/cooldown and a network timeout;
tokens, actors and authorization decisions are never cached between requests.

The actor is immutable and separate from content People, bylines and authorship.
Its audit `id` is `cloudflare-access:<validated issuer>#<encoded subject>`;
email is descriptive and does not define historical audit identity.
**Future publish/withdraw handlers must obtain `actor.id` from
`requireEditorialContext()` and pass that string to the existing publication
services. Never accept an audit actor from browser input.** The existing audit
schema and persistence signatures are unchanged. Authentication does not replace
future endpoint validation, origin/CSRF protections or publication readiness checks.

Missing/malformed config throws `EditorialAuthConfigurationError` only when
editorial auth is requested. Invalid/missing credentials or unavailable/unusable
JWKS throw `EditorialAuthenticationError`; a valid unlisted identity throws
`EditorialAuthorizationError`. These errors contain no credential or low-level
verification diagnostics. The authentication layer does not own HTTP or login;
admin handlers map its errors without exposing config or tokens. Public routes
never request auth and continue to work with no Access bindings.

Tests use fixed **publicly known test-only** RSA keys and local JWKS with real
signature verification. The server factory allows isolated test composition;
production exports always use the actual Access verifier and real clock. There
is no development env flag, local-header shortcut, remote test tenant or global
verifier override. Auth stays under the existing `**/server/**` import protection.
The admin now imports this verifier server-side. Its UI receives only an email
for display; actor construction, configuration, JWKS and D1 stay in the Worker.

## Admin slice 1

`/admin` opens Conteúdos. `/admin/conteudos/$contentId` edits only title and
summary. `src/admin/functions.ts` contains TanStack Start server functions with
server-only imports in their handlers. Every operation in `admin/operations.ts`
requires the trusted context before validating input or touching persistence.
Strict schemas reject actor, kind changes and hidden metadata in save
payloads. Existing CSRF middleware remains active. Admin SSR and RPC responses
are private/no-store; SSR access failures return 401/403/503 before rendering.

`drafts.list()` extends the existing service surface; there is no second store.
Search/type/situation filters and ordering run on the server. Situations are
projections of the saved draft, published revision and publication events.
Comparison includes all draft metadata and the canonical body, not timestamps
or draft version. No status column, revision or publication mutation is added.
The first slice lists the complete collection; pagination is deferred.

Saving re-reads the current draft server-side, preserves all unexposed metadata
and body, and calls the existing atomic optimistic-concurrency save. The UI uses
manual save (including Cmd/Ctrl+S), a router blocker with save/stay/discard choices,
and native unload protection while dirty. Conflicts preserve local text and offer
copy plus an explicitly confirmed reload; there is no forced overwrite.

Navigation protection uses TanStack Router's existing `useBlocker`: in-app
links and same-document browser Back show save/stay/discard choices. Refresh,
cross-document navigation and closing a tab use the browser's native
`beforeunload` warning while dirty or saving, after user interaction. That
warning offers only stay/leave, not an asynchronous "save and leave" action;
stay and save in the editor first. Browsers may suppress it, especially when
a mobile browser is suspended or killed. Crashes/forced closes are not
recoverable in V1: there is no autosave or local recovery store.

Local QA uses `tools/editorial-admin/local-preview.mjs` after a normal build:

```bash
node --experimental-strip-types tools/editorial-admin/local-preview.mjs --check
node --experimental-strip-types tools/editorial-admin/local-preview.mjs
```

The tool executes the actual built Worker in local workerd with real D1. It
injects the existing test fixture's signed RS256 assertion and intercepts only
the synthetic team's JWKS transport; every other outbound request is blocked.
Production code has no testing switch or bypass. Browser data is local-only in
`.wrangler/admin-local-preview/`. Creating `fail-save` in that directory simulates
a POST transport failure in QA tooling, and removing it restores transport.
Never provision this synthetic issuer, audience or signing key in production.

## Admin slice 2 — write, save, preview

The existing editor now edits title, summary, canonical body and the existing
`byline` display contract (person/institution/name, none, or undefined). The
byline is editorial content, never the authenticated account or a new Person
registry. No schema migration is needed. Category/taxonomy and organization
selectors await persistent registries; existing contextual references remain
untouched. Cover, display date, draft slug and search/social overrides are
deferred: the current draft contract does not own those fields. `mediaIds` is
not a cover selector, provenance timestamps are not editable dates, and the
canonical URL reservation remains owned by the URL service. Title and summary
remain the source for future automatic SEO; preview is always noindex.

ProseMirror provides selection, transactions, history and clipboard handling.
Its deliberately restricted schema maps to `EditorialDocument`; neither HTML
nor ProseMirror JSON is persisted. All current block families are supported,
including preservation of imported H4–H6, ordered-list starts, line breaks,
image provenance and inline captions. Untouched blocks retain their original
canonical structure. Version 1 stays version 1. Unknown blocks fail visibly
instead of being dropped. Word/Docs paste keeps basic semantics and strips
source styles; unsupported layouts are flattened with a notice, and missing
media is represented by explanatory text rather than a fake managed reference.

There is no trusted asset registry/resolver yet. Existing images permit only
per-article alt/caption edits; no upload or new-image insertion is offered.
The server rejects invented media references, changed provenance and document
version conversion. Captions remain independent rich inline content. Missing
alt is allowed while saving an incomplete draft; informative images without
meaningful alt are withheld by the real renderer, with an actionable preview
message. Explicitly decorative, unlinked images may have empty alt. Unresolved
files are shown as unavailable, never loaded from legacy/external source URLs.

Title, summary, body and byline share one manual optimistic save. Omitted
editable fields still preserve their server values (compatibility with slice 1);
the current UI submits all its fields together. Other metadata is reread and
preserved server-side. No partial autosave, merge or forced overwrite exists.
Conflict copy includes article text and byline; the editor retains the complete
local canonical document until the user explicitly reloads/discards it.

`/admin/previa/$contentId?version=N` is an authenticated **read-only saved-draft
version**, not a revision/history action. It uses `ArticleContent` and the same
`EditorialDocumentRenderer` available to future public Article delivery. The
GET operation accepts only an article identity and saved version; browser-only
body/actor data is rejected. A loaded tab holds that saved content, without
automatic updates. If the draft is saved again, refreshing an old preview URL
returns a clear expired-preview response (409), never a newer version under
the old URL. Reopen preview from the editor. Older preview versions are not
retained as a browsable history. This avoids forcing incomplete drafts and
unresolved registry references through revision assembly merely to preview.

Preview creates **no** revision, publication event, pointer or URL reservation.
Both SSR and RPC use the existing trusted context and private/no-store/noindex
headers. Dirty editors offer "Salvar e pré-visualizar"; failed/conflicting saves
keep local content and close the blank tab. Popup blocking leaves a real link
to the successfully saved preview. The existing navigation/unload limitations
described above still apply to all fields. No publication readiness grant or
Publish action is introduced.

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
      "database_id": "00000000-0000-0000-0000-000000000000",
    },
  ],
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

- `article-revisions.ts` builds every new revision through the _existing_
  `assembleArticleRevision()`, `articleMetadataFingerprint()` and
  `contentFingerprint()` (`src/content/**`) — never a second fingerprint
  system. The same function re-validates a revision on every read, so
  corrupt/tampered persisted JSON is rejected before it reaches the rest of
  the application (see `CorruptPersistedDataError`).
- `publication.ts`'s `publishProductionPackage()` takes the _result_ of the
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
touches the publication pointer; publication services own those writes, including the authenticated Slice 3
`lifecycle.publish/withdraw` composition described below. Withdrawal deletes the pointer row — it
never deletes a revision, a draft or a canonical URL reservation, and never
mutates a revision's provenance/availability.

## Admin Slice 3 — publication lifecycle and public delivery

`services.lifecycle.publish/withdraw` are request-scoped, D1-backed operations.
Admin POST functions require `requireEditorialContext()` before parsing input;
the only browser inputs are the content identity and expected saved draft version.
The audit actor always comes from `actor.id`, never byline, email input or a UI name.

Publication builds canonical revision content in memory with the existing assembly
builder and calls `assessArticleProduction()` with trusted, exact-revision
publication authorization. Summary and body are required; no extra taxonomy,
organization, cover or byline requirement was added. Media publication still needs
real review evidence and a delivery resolver; this slice cannot invent those.
Existing image/provenance data stays intact when publication is withheld.

URL reservation remains an independent durable phase. A conditional first-draft
reservation prevents simultaneous attempts from allocating multiple primary URLs
for one identity. The proposed path comes from the saved title under `/releases/`
or `/blog/`; existing supported reservations (including trailing slashes) stay fixed.
Collisions are reported; paths are never reassigned or silently suffixed.

Revision insertion, publication head selection and audit insertion share one D1
batch. The insertion checks the expected draft version and observed head inside
that batch, and gates the other two statements. A race creates no revision/head/
event; a database failure rolls the entire batch back. URL reservation may remain.
An unchanged selected revision produces no new revision/event. Republishing after
withdrawal uses the same admission path. Withdrawal conditionally appends its event
and deletes the observed head in one batch; draft, revisions and URLs survive.

`publicArticles.get/list` use canonical URLs and publication heads, then validate
immutable stored revisions. They never consult drafts. Ordinary SSR loaders use
this request-scoped composition directly via `createIsomorphicFn`. Client navigation
uses an anonymous read-only GET `/api/public-articles`, not `/_serverFn/*`, so Access
protection of admin RPC does not gate public readers. Private IDs/actors/history are
not projected into the public DTO. Missing D1 means the existing index placeholder
or a normal article 404; broken configured D1 remains an error. Public editorial
responses use no-store to avoid serving withdrawn content from HTTP caches.

Public and private views share `ArticleContent` and `EditorialDocumentRenderer`.
Article SEO uses canonical title/summary/byline and actual publication-event times.
Staging forces noindex/nofollow in SSR metadata and the existing response header;
presentation retains its stronger review directive. Existing DEV review material
stays DEV-gated and the public index placeholders remain when no D1 articles exist.
The read-only editor history projects events and revision positions, with a current
public marker. Opaque audit identities remain stored but are not invented as names.
Preview remains saved-draft-version based and creates no lifecycle writes.

Local QA: build normally, then run
`node --experimental-strip-types tools/editorial-admin/local-preview.mjs --check`.
For a staging-mode build add `--staging` to assert its Article robots metadata and
header. The 390px local harness also accepts public Release/Blog article paths.
No remote Worker, Access policy, D1 binding, migration or deployment is changed.

### Slice 3 targeted review corrections

Public listings use two statements: an active-head relational integrity guard and
one metadata/binding projection capped at 50, ordered by publication event ID.
They never load revision documents. Detail retains full assembly validation.
The guard checks all active heads, including those beyond the display boundary;
missing/ambiguous primary URLs, invalid revision identity and absent/inconsistent
latest publication evidence are errors, not missing entries. HTTP errors are
sanitized. Unknown URLs and legitimately unpublished/withdrawn content remain 404.

Admin lists use one joined projection, capped at the 100 most recently active
contents. The interface explicitly announces when search/filter/sort operate on
that bounded window. Full pagination is deferred; no hidden unlimited scan of
Article bodies is performed. The projection loads the current draft document only
where needed for canonical fingerprint comparison; it does not load revision bodies,
URL detail or per-item history/revision collections. The compact list and editor
share canonical metadata equality. History is loaded only by detail/preview reads.

Publication-event IDs are the causal order, irrespective of timestamps or UUIDs.
Display versions are assigned by the first publication event for each revision;
unpublished revisions receive no publication number. A publish following withdrawal
is labelled Republicado. The head determines which published revision is current.
DEV Releases deduplicate canonical paths with live D1 precedence, preserving the
remaining review entries. Production and staging never import that review registry.

## Admin Slice 4A — native media storage foundation

A smaller, deliberate checkpoint of the approved Slice 4 media architecture:
upload, durable storage and immutable delivery for native (document v2) images
only. It does **not** make any article with an image publishable — that needs
Slice 4B's evidence/readiness work, untouched here — and it does not add any
UI. `preserveMediaReferences()` (admin/operations.ts) is unchanged: no new
`mediaId` can enter a saved draft yet, so nothing here is reachable from the
authoring surface until 4B relaxes that check against a real `media_assets`
row.

**R2 is optional, never global.** `EDITORIAL_MEDIA` (an R2 bucket) is
extracted by its own `extractEditorialMediaBinding()` (runtime/env.ts),
deliberately separate from `MMCloudflareEnv`/`extractEditorialBinding()` and
never threaded through `createEditorialServices()`/`getEditorialServices()`.
Every EDITORIAL_DB-only capability (drafts, publish/withdraw, public text
Article reads) works identically whether or not EDITORIAL_MEDIA is bound.
Only the two Slice 4A routes below call `extractEditorialMediaBinding()`
directly, the same way they call `extractEditorialBinding()` directly for D1.

**Identity is content**: `mediaId = "native-image:" + sha256(bytes)`
(media/identity.ts). Same bytes always produce the same id; different bytes
always produce a different one. The R2 object key is always
`native/<hex>` — derived solely from that hash, never from a client-supplied
filename, so path traversal is structural, not merely validated against.
`media_assets` rows (migrations/0002_media_foundation.sql) are
infrastructure facts only (object key, mime, size, measured dimensions,
uploader, timestamp) — deliberately outside `EditorialDocument`'s
fingerprinted content tree, so this table's existence changes nothing about
how any existing document/revision/fingerprint is computed. Rows are never
updated or deleted; a "replacement" image is simply a different hash, hence a
different row, never an edit to this one.

**Upload is a raw route, not a createServerFn RPC.** `POST
/api/admin-media-upload` (admin/media-upload.ts) is dispatched directly in
src/server.ts, the same way `/api/public-articles` already is — confirmed by
reading `@tanstack/start-server-core`'s dispatch source directly:
`createServerFn`'s FormData and JSON input paths both fully buffer the
request body (`request.formData()`/`request.json()`) before any application
code runs, which makes true streaming size enforcement impossible there.
This route reads the body itself (media/body-limit.ts's `readBoundedBody()`)
so an oversized upload — including one lying about or omitting
Content-Length via chunked transfer — is rejected mid-stream, never after
being fully buffered.

**This path is not yet covered by Cloudflare Access.** Access today protects
only `/admin` and `/_serverFn/*`. `requireEditorialActor()` is this route's
_only_ gate, and it fails closed by construction: Access only ever injects
the `Cf-Access-Jwt-Assertion` header for paths it is configured to protect,
so until `/api/admin-media-upload` is added to that application's protected
paths, every request here simply arrives with no assertion header and is
rejected (401), never silently allowed through. **Before any real
deployment, add `/api/admin-media-upload` to the same Cloudflare Access
application/policy that already covers `/admin*` and `/_serverFn/*`** — this
is a manual Cloudflare Dashboard step, not something this codebase can do
for itself, and not yet performed.

Every upload is validated from its own bytes, never from client-declared
metadata: real magic-byte sniffing (media/sniff.ts) identifies JPEG/PNG/WebP
and is cross-checked against the declared `Content-Type` (a mismatch, or
anything that doesn't match one of the three signatures — SVG included — is
rejected); intrinsic width/height are parsed from each format's own
container header, bounds-checked throughout so a truncated/malformed file
returns null rather than reading out of range or throwing. R2 is written
_before_ the D1 row, always — a `media_assets` row must never claim a valid
asset exists when the R2 write failed. Identical-byte re-uploads dedupe for
free (content-addressed `ON CONFLICT DO NOTHING`); no deletion or garbage
collection exists anywhere in this slice.

**Delivery** (`GET /media/<encoded-media-id>`, media-delivery.ts) is
anonymous — same posture as every existing public `<img>` reference in this
app — and validates the id's shape before any lookup; the R2 object key
always comes from the looked-up row, never from the request. Missing DB
metadata, a missing R2 binding and a missing R2 object are three distinct,
all-safe outcomes (404/503/404 respectively), never a crash. Responses are
cached `public, max-age=31536000, immutable` with a stable ETag — correct
forever because the URL is content-addressed and objects are never mutated.

**The real `EditorialMediaResolver`** (`src/rendering/editorial-document/
resolve-native-media.ts`) is implemented and tested, but **deliberately not
wired into `ArticlePage.tsx`/`admin.previa.$contentId.tsx` in this slice**.
Reason, discovered rather than assumed: `resolveBodyImage()` (media.ts)
validates a resolver's `src` with `isDocumentWebUrl()`, which requires an
absolute `http(s)` URL — a bare relative `/media/<id>` path fails that
existing check (`new URL()` with no base throws on a relative input), and
this slice does not modify that boundary. `createNativeMediaResolver(origin)`
is therefore a factory: given a real absolute origin it builds a fully valid
URL via `new URL(path, origin)`. No existing code path in this app currently
exposes "the real origin the current request is being served from" as a
clean value a route component can pass in (`src/seo/site.ts`'s `SITE_ORIGIN`
is a static constant pointing at the separate WordPress domain, not this
Worker). Wiring the resolver in for real — and deciding where that origin
value comes from — is Slice 4B work, not invented here.

## Admin Slice 4B — native image authoring and review evidence

`Article.cover` is optional Article metadata; body images remain canonical
`EditorialDocument` v2 blocks. Both use immutable `native-image:<sha256>`
identities and measured intrinsic dimensions. The editor uploads bytes first
through the Slice 4A raw endpoint, then saves only the managed identity and
per-Article usage metadata. A media library, cropper, variants, deletion and
garbage collection remain deliberately absent.

Migration `0003_media_review_confirmations.sql` stores per-content/per-target
rights and accessibility decisions. Fingerprints bind rights to target + media
identity and accessibility to target + media identity + alt. Actor and timestamp
come from the trusted request context. Draft content and its complete current
confirmation set are written in one D1 batch guarded by the same optimistic
save, so a stale save cannot alter either. Existing valid confirmation actor/time
is retained when the relevant fingerprint has not changed.

Body targets are intentionally positional (`body.blocks.<index>.media`) in this
slice. Moving an image therefore reopens both confirmations. A stale decision
cannot authorize a different image at the same position because each persisted
decision also binds the native media ID; changing alt independently reopens
accessibility while retaining rights for the same usage/media identity.

Publication assembles evidence only from a structurally valid `media_assets`
row plus current matching confirmations. Upload alone, a generated URL or
nonempty alt never grants readiness. Legacy/imported images and `Article.mediaIds`
keep their previous review-required semantics. A newly submitted native identity
may enter a draft only when server-owned D1 persistence proves the uploaded asset
and measured dimensions; a browser string alone remains insufficient.

The serving origin is captured from the platform `Request.url` at the existing
Worker request boundary and carried in request-scoped storage. Forwarded headers,
`SITE_ORIGIN` and hardcoded Worker hosts are not used. Preview and public Article
views pass that origin to the same native resolver and shared renderer. Missing
R2 still does not prevent text rendering or D1-only operations; upload fails 503
and individual media delivery may be unavailable. A native cover supplies the
Article image for OG, Twitter and JSON-LD metadata, while no-cover Articles keep
the existing global social fallback behavior.
