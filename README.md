# MM Editorial

The website and digital editorial experience for MM Editorial, a boutique corporate communications and press-relations agency. The site is built as a living editorial publication — a continuous narrative flow — rather than a conventional institutional agency site.

## Project direction

The homepage is composed as a sequence of narrative chapters, not the usual Hero → About → Services → Clients → Cases → Blog stack. MM Editorial itself — its people, its history — is the first layer of the experience; clients, cases, releases, events, and editorial posts form an interconnected archive around it, tied together by a proprietary visual motif (the "editorial thread"). Automotive and transportation is the agency's strongest historical area of experience, and the content model is built to expand naturally into new sectors and stories without requiring rework.

Full art-direction and design-system doctrine — typography, grid, motion, color, componentry, anti-patterns — lives in [`DESIGN.md`](DESIGN.md).

## Current status

- **Foundation implemented**: routing, layout, the editorial component system, and the CMS/data abstraction described below are in place and functioning.
- **Brand foundation delivered**: the official color palette and typography (Playfair Display + Inter) are implemented in `src/config/brand.ts` / `src/styles.css` — this has moved past the "pending" state described in the original brief (see [`docs/HISTORICAL_BRIEF.md`](docs/HISTORICAL_BRIEF.md)).
- **All content is currently sample/mock data**: every client, case, release, event, and post in the repository is marked `isSampleContent: true` and `publicationApproved: false`, so it is hidden automatically outside of local development. Nothing sample-tagged is production content.
- **Real content is pending client approval**: the team page is empty, official contact/social details are unset, and no case, release, event, or post has been approved for publication yet.
- **External CMS integration is deferred**: only a local mock provider is active; a Notion provider exists only as an unimplemented stub.
- **Design refinement is ongoing**: the visual system in `DESIGN.md` reflects current, actively maintained direction rather than a finished, frozen spec.

See [`PENDING_CONTENT.md`](PENDING_CONTENT.md) for the detailed, itemized content-readiness checklist and publication blockers.

## Tech stack

Verified against `package.json` and the current source:

- **[TanStack Start](https://tanstack.com/start)** — full-stack React framework (SSR entry in `src/server.ts`, build via Nitro)
- **[TanStack Router](https://tanstack.com/router)** — file-based routing (see [Routing](#routing)); this project does **not** use React Router, despite that appearing in the historical brief
- **React 19** + **TypeScript**
- **Vite** — build tooling, configured through `@lovable.dev/vite-tanstack-config` (bundles the TanStack Start plugin, Tailwind, path aliases, and the Nitro build target)
- **Tailwind CSS v4** — `@theme inline` token-based setup, no separate `tailwind.config`
- **shadcn/ui-style components** — Radix UI primitives + `class-variance-authority` + `tailwind-merge`, adapted to the project's flat, zero-radius visual language rather than used as-is
- **TanStack Query** — client-side query cache, wired in `src/router.tsx`

## Architecture

```
src/
├── cms/            # content model + data access (see Content architecture)
├── components/
│   ├── editorial/  # NarrativeSection, EditorialThread, HeroCover/HeroMedia, StoryCard, ...
│   ├── layout/      # Header, Footer, ContactLinks
│   └── ui/          # shadcn/ui-derived primitives
├── config/          # brand.ts, motion.ts, site.ts
├── hooks/
├── lib/
├── routes/          # file-based routes (see Routing)
├── router.tsx        # TanStack Router + Query client setup
└── styles.css        # design tokens, type scale, editorial-thread utilities
```

`graphify-out/` contains a generated code-graph analysis of the repository. It's a derived artifact for navigation/impact-analysis, not hand-authored documentation — treat it as a tool output, not a source of truth.

## Routing

Routing uses TanStack Start / TanStack Router **file-based routing**: every `.tsx` file under `src/routes/` defines a route, and `src/routes/__root.tsx` is the only app shell. See [`src/routes/README.md`](src/routes/README.md) for the naming conventions (dynamic segments, splats, layouts).

Currently implemented routes: `/`, `/clientes`, `/cases`, `/eventos`, `/releases`, `/blog` (each a list page today — no per-item detail routes exist yet).

## Content architecture

Content is modeled around five entity types — `Client`, `CaseStudy`, `Release`, `EventEntry`, `Post` — plus `Person` for the team, all defined in `src/cms/types.ts`. Clients link to related cases/releases/events, and cases/releases/posts can reference a client back; `src/cms/related.ts` resolves these into a normalized "related content" list used across the site.

The visual layer consumes this through a provider interface (`CmsProvider`, `src/cms/providers/types.ts`) rather than being coupled to any specific backend:

- The **local mock provider** (`src/cms/providers/local.ts`, backed by `src/cms/mock/`) is the only active provider today.
- An external/headless CMS integration (Notion was the originally discussed option) is **deferred** — `src/cms/providers/notion.ts` is an explicit, unimplemented placeholder.
- Every content entry carries `isSampleContent` and `publicationApproved` flags. The active provider hides anything sample-tagged in production and requires `status === "published" && publicationApproved` for everything else — see `src/cms/providers/local.ts`.

## Content integrity

**Production-visible client content must never be fabricated** — no invented metrics, testimonials, client names, logos, or case results. This is enforced mechanically by the sample/publication gating described above, not just by convention. See [`PENDING_CONTENT.md`](PENDING_CONTENT.md) for exactly what's still missing versus what's real.

## Development

```sh
npm i
npm run dev       # start the dev server (vite dev)
```

Other verified scripts (`package.json`):

```sh
npm run build      # production build (vite build)
npm run build:dev  # development-mode build
npm run preview    # preview a production build locally
npm run lint        # eslint .
npm run format      # prettier --write .
```

Both `package-lock.json` and `bun.lock` are present in the repo; either `npm` or `bun` works for install/scripts. No environment variables are currently required to run the project locally.

## Documentation

| Document | Purpose |
|---|---|
| `README.md` (this file) | Entry point: what this is, current state, how to run it |
| [`CLAUDE.md`](CLAUDE.md) | Operational guide and source-of-truth hierarchy for working in this repo |
| [`DESIGN.md`](DESIGN.md) | Current art-direction and design-system doctrine |
| [`PENDING_CONTENT.md`](PENDING_CONTENT.md) | Content-readiness checklist and publication blockers |
| [`src/routes/README.md`](src/routes/README.md) | File-based routing conventions |
| [`AGENTS.md`](AGENTS.md) | Lovable synchronization constraints (git history rules) |
| [`docs/HISTORICAL_BRIEF.md`](docs/HISTORICAL_BRIEF.md) | Original Lovable build brief — historical context, not current fact |

When sources disagree, `CLAUDE.md` has the full precedence order; in short: **implementation → README/CLAUDE.md → domain docs (DESIGN.md, this table) → historical brief.**

## Historical context

This project originated as a Lovable-generated scaffold from a detailed build brief, preserved in full at [`docs/HISTORICAL_BRIEF.md`](docs/HISTORICAL_BRIEF.md). The repository remains connected to Lovable; see [`AGENTS.md`](AGENTS.md) for the git-history constraints that come with that sync.

## Deployment

No deployment provider or CI/CD workflow is currently configured in this repository (no `wrangler.toml`, Vercel config, or GitHub Actions deploy workflow). The Lovable-managed Vite configuration defaults its Nitro build target to Cloudflare, but that is a build-tooling default, not an active, documented deployment pipeline — publishing today happens through Lovable's own sync/publish flow.
