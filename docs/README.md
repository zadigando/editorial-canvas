# Documentation index

This folder is an engineering record, not a live spec. Each document was written at a specific
point in the project's implementation history (many are labeled "Slice N") and describes what was
true — and why — at that point. Where a document and the current codebase disagree, **the
codebase wins** (see the root [`CLAUDE.md`](../CLAUDE.md) source-of-truth hierarchy). None of the
documents below are deleted or treated as obsolete just because they're old: we keep engineering
history over an artificially tiny docs folder. Several documents explicitly note where their
behavior later moved or was superseded — those notes are preserved in place rather than summarized
away here.

For current, non-engineering project state (what content is published, what's pending from the
client, what's deliberately deferred), see [`../PENDING_CONTENT.md`](../PENDING_CONTENT.md), not
this folder.

## Architecture / editorial platform

The content model and rendering pipeline shared by Articles, Cases, Organizations and Events.
Read together, roughly in this order, for the full picture of how content goes from a normalized
document to a rendered page.

| Document | What it covers |
| --- | --- |
| [`PUBLICATION_FOUNDATION.md`](PUBLICATION_FOUNDATION.md) | Slice 01 — the provider architecture foundation the CMS is built on |
| [`EDITORIAL_DOCUMENT.md`](EDITORIAL_DOCUMENT.md) | Slice 04 — `EditorialDocument`, the canonical body data contract, and legacy-body normalization |
| [`CANONICAL_CONTENT_BODY.md`](CANONICAL_CONTENT_BODY.md) | How `EditorialDocument` became the shared body contract for Release/Post/Event, and why `RichContent` remains transitional for Case |
| [`EDITORIAL_RENDERER.md`](EDITORIAL_RENDERER.md) | Slice 05 — the generic React renderer package for `EditorialDocument` (see its own note on where review-only behavior later moved) |
| [`ARTICLE_REVISION_ASSEMBLY.md`](ARTICLE_REVISION_ASSEMBLY.md) | Slice 06 — how Article metadata and a document revision compose into one immutable, bindable unit |
| [`ARTICLE_PRODUCTION_READINESS.md`](ARTICLE_PRODUCTION_READINESS.md) | Slice 09 — the publish-readiness assessment service (`assessArticleProduction`) |

## Operations / presentation

How the site is built and served for development, client presentation, and the transitional
article-review tooling used during migration.

| Document | What it covers |
| --- | --- |
| [`PRESENTATION_BUILD.md`](PRESENTATION_BUILD.md) | The three build modes (development / client presentation / final production), what each gates, and the `VITE_PRESENTATION_MODE`/`VITE_PRESENTATION_ORIGIN` mechanism |
| [`RELEASES_REVIEW_SYSTEM.md`](RELEASES_REVIEW_SYSTEM.md) | Slice 08 — current behavior of the transitional review registry/routing (`src/presentation/article-review/registry.ts`) |

## SEO / migration

| Document | What it covers |
| --- | --- |
| [`SEO.md`](SEO.md) | Current technical SEO architecture: indexability policy, meta/OG/canonical building, structured data |
| [`SEO_MIGRATION.md`](SEO_MIGRATION.md) | The WordPress → new-site URL migration **procedure** (not the actual URL mapping — that export hasn't been performed; see `../PENDING_CONTENT.md` §4) |

## Historical / implementation records

Preserved for engineering context. Some describe tooling or routes that are no longer the current
path (each says so explicitly, and points at what replaced it); none are deleted, since they
document real decisions and constraints that shaped later slices.

| Document | What it covers |
| --- | --- |
| [`HISTORICAL_BRIEF.md`](HISTORICAL_BRIEF.md) | The original AI-assisted build brief used to bootstrap the project. Superseded by the actual implementation and by the root `README.md`/`CLAUDE.md`/`DESIGN.md` wherever they disagree. |
| [`WORDPRESS_PROBE.md`](WORDPRESS_PROBE.md) | Slice 03 — the one-time legacy-WordPress content probe tool (`npm run content:probe`). Tooling only; no active consumer. |
| [`ARTICLE_REVIEW_VERTICAL.md`](ARTICLE_REVIEW_VERTICAL.md) | Slice 07 — the original single-route Foton review vertical. Self-documents as historical: current routing/registry behavior lives in `RELEASES_REVIEW_SYSTEM.md`. |
| [`FOTON_EVIDENCE_PILOT.md`](FOTON_EVIDENCE_PILOT.md) | Slice 10 — a scoped evidence-pilot record for one specific post (16905), documenting real WordPress-attachment provenance facts (exact original URL, byte size, dimensions) used to validate the review evidence contract. |
