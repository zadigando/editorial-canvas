# CLAUDE.md

Project-level guide for Claude Code working in this repository. Keep this file operational and current — it is the second stop after the code itself (see "Source-of-truth hierarchy" below).

## Project identity

MM Editorial is a boutique corporate communications / editorial agency. The site should behave like a living editorial publication — narrative, restrained, print-influenced — not a generic institutional agency website or a SaaS product marketing site.

## Current stack

What's actually implemented today:

- **TanStack Start** (not Next.js, not Remix)
- **TanStack Router**, file-based routing under `src/routes/` — see `src/routes/README.md` for conventions (file → route mapping, dynamic/splat segments, `__root.tsx`). Don't duplicate those conventions here; read that file.
- **React 19**, **TypeScript**
- **Tailwind CSS v4** (`@theme inline` tokens, not a JS `tailwind.config`)
- **shadcn/ui** primitives where they genuinely help (forms, dialogs, popovers) — never as the default visual language. Hand-written editorial components in `src/components/editorial/` take precedence over generic component-library look.

`README.md`'s original build brief (§50–51) specifies React Router for routing. That is **superseded** — the project runs on TanStack Router. Trust this file and the code over that brief for anything stack-related.

## Non-negotiable project rules

1. **Never sacrifice the project's editorial/art direction for generic component-library defaults.** If a shadcn or third-party component's default look fights the editorial identity (rounded corners, drop shadows, SaaS-style hover effects), don't ship it as-is — adapt or replace it.
2. **Never fabricate client information** — testimonials, cases, metrics, logos, releases, events, or any editorial content. Real client content is often not yet available; that's expected, not a gap to paper over with invented material.

Rule 2 is enforced mechanically, not just by convention: every content entry carries `isSampleContent?: boolean` and `publicationApproved: boolean` (`src/cms/types.ts`). `src/cms/providers/local.ts` hides anything `isSampleContent` in production (`SHOW_SAMPLE_CONTENT = import.meta.env.DEV`) and otherwise requires `status === "published" && publicationApproved`. Any new mock/sample data you add must be tagged `isSampleContent: true` and follow this gate — never add content that looks real without it.

## Design and motion doctrine

Sources of truth (read these, don't rely on a paraphrase of them):
- `src/config/brand.ts` — palette/typography role contract
- `src/config/motion.ts` — motion budget and doctrine
- `src/styles.css` — actual token values, type-scale utilities, `--radius`

Principles that should constrain any UI decision without re-deriving them from scratch each time:
- Editorial, not SaaS — no product-marketing visual language.
- Zero/minimal border radius where already established (`--radius: 0px` is deliberate).
- Orange (`--brand-primary`/`--brand-accent`) is an intentional accent — never a background fill or default UI color.
- Motion is moderate and purposeful, never decorative by default.
- No scroll hijacking.
- No custom cursor gimmicks.
- No decorative parallax for its own sake.
- Avoid generic glassmorphism or other component-library visual clichés.

## Content architecture

- `src/cms/` is a headless-CMS abstraction: `getClients()`, `getCases()`, `getReleases()`, etc., backed by a `CmsProvider` interface (`src/cms/providers/types.ts`).
- **Only a local mock provider is implemented today** (`src/cms/providers/local.ts`, sourced from `src/cms/mock/`). Treat it as the real data layer for now — don't build around a CMS that doesn't exist yet.
- A Notion provider is deferred and intentionally unimplemented (`src/cms/providers/notion.ts` — explicitly marked "não implementar agora"). Don't wire it up unless specifically asked to.
- Related content is resolved via `resolveRelated()` (`src/cms/related.ts`), which normalizes cross-references (client → cases/releases/events, etc.) into `StreamItem[]`. Use this rather than hand-rolling relation lookups.
- Sample/publication gating is described under "Non-negotiable project rules" above — it's part of the content architecture, not a separate concern.

## Source-of-truth hierarchy

When sources disagree, resolve in this order:

1. **Current implementation/code** — what the app actually does today always wins.
2. **This file (CLAUDE.md)**
3. **Domain-specific current documentation** (e.g. `src/routes/README.md`; future docs like `DESIGN.md`)
4. **`README.md`'s historical build brief** — useful for original intent and rationale, not for current technical fact.
5. **Generated Graphify artifacts** (`graphify-out/*`) — see "Graphify" below.

If documentation conflicts with the implementation, the implementation wins — *unless* the task at hand is explicitly about changing that implementation to match the documentation.

## Lovable synchronization

This project is connected to Lovable. See `AGENTS.md` for the operational constraint (don't rewrite published git history — no force-push, rebase, or amend on the synced branch) rather than duplicating it here.

## Graphify

This repository includes a Graphify code graph in `graphify-out/`.

Before manually exploring the codebase for architecture, dependencies, impact analysis, or implementation planning, use Graphify first whenever appropriate.

Preferred commands:

```bash
graphify query "<question>"
graphify explain "<symbol-or-component>"
graphify path "<source>" "<target>"
```

Rules:
- For codebase questions, first run `graphify query "<question>"` when `graphify-out/graph.json` exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than `GRAPH_REPORT.md` or raw grep output.
- If `graphify-out/wiki/index.md` exists, use it for broad navigation instead of raw source browsing.
- Read `graphify-out/GRAPH_REPORT.md` only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- `graphify-out/*` (graph, report, wiki) is **generated** — not hand-authored, and not something to hand-edit. If it looks wrong (e.g. a mislabeled `source_file`), regenerate rather than patch it directly.
