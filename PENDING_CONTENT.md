# PENDING_CONTENT.md — MM Editorial

Checklist of content still needed from the client (or still pending an internal decision) before the site can run on real, approved content. Derived entirely from the current repository state — `src/cms/mock/`, `src/cms/types.ts`, `src/cms/providers/local.ts`, `src/config/site.ts`, `src/routes/*`, `src/routes/__root.tsx`, and `public/` — not from assumption.

**How to read status labels:**
`Missing` — no value/asset exists anywhere in the repo. `Sample` — a placeholder value exists, tagged `isSampleContent: true`, and is hidden in production by `src/cms/providers/local.ts` (`SHOW_SAMPLE_CONTENT = import.meta.env.DEV`). `Needs approval` — a real-looking value exists but `publicationApproved: false`, so it's gated off in production. `Optional` — absence doesn't block launch; the component hides gracefully. `Ready` — implemented with a real, non-sample value. `Unknown` — repo has no signal either way; do not assume.

Reminder baked into the codebase itself (`CLAUDE.md`, `src/config/site.ts`): never fabricate client information, and never fill a pending item with invented content.

---

## 1. Brand & visual identity

| Item | Status | Evidence |
|---|---|---|
| Color palette | **Ready** | `src/config/brand.ts` / `src/styles.css` — `BRAND_PALETTE_CONFIGURED = true`; `--brand-primary: #ff8300`, sampled from the client's logo file per code comments. |
| Typography | **Ready** | `BRAND_TYPOGRAPHY_CONFIGURED = true`; Playfair Display (display) + Inter (body/meta) wired into `styles.css`. |
| Logo file (actual image asset) | **Ready** | `public/logo-mm.png` — the real official lockup (overlapping orange/black MM + "EDITORIAL"), added to the repo, transparent background, already tightly cropped. `public/logo-mm-symbol.png` is a derived crop (monogram only, no wordmark) generated from it for compact/header use — the original file is untouched. `Header.tsx` uses the full lockup at small scale; `Footer.tsx` uses it larger as the closing brand moment. No source vector (SVG/AI/EPS) was found in the repo — only the raster PNG — so any future need for a true vector should still be requested from the client. |
| Favicon | **Ready** | A real `public/favicon.ico` (multi-resolution, 16×16/24×24) was added for the technical-SEO pass and is wired via `<link rel="icon">` in `__root.tsx` (`src/seo/site.ts` → `FAVICON_PATH`). |
| Social share image (`og:image`) | **Ready** | `public/og-image.png` was added for the technical-SEO pass — the approved institutional card ("MM Editorial — Redação antes de agência."), verified at 1731×909px (not literally 1200×630, but the same ~1.91:1 OG aspect ratio). Wired as the global `og:image`/`twitter:image` fallback in `__root.tsx` via `src/seo/site.ts` → `GLOBAL_OG_IMAGE`. See `docs/SEO.md`. The content-model-level `Seo.image` field (`src/cms/types.ts`) remains unset per item — that's the future per-article override path, not this global fallback. |

## 2. Site metadata & business information

| Item | Status | Evidence |
|---|---|---|
| Root `<head>` placeholder scaffolding | **Ready** | `src/routes/__root.tsx` now declares `title`/`description`/`author`/`og:title`/`og:description` from `siteConfig` (`src/config/site.ts`) instead of scaffold defaults. No `twitter:site` is set — no verified handle exists, so the field is omitted rather than invented. |
| Canonical domain | **Unknown** | `src/config/site.ts`: `url: "https://mmeditorial.com.br"` with an inline comment "Domínio definitivo pendente — ver DNS_CUTOVER.md". That file does not exist in the repo, so the domain cannot be confirmed as final from the current state. |
| Legal name | **Ready** | Confirmed directly by the client and stored in `siteConfig.legalCompany.name` for the public footer: `Araújo e Cassane Editores Associados Ltda. – ME`. |
| CNPJ | **Ready** | Confirmed directly by the client and stored in `siteConfig.legalCompany.cnpj` for the public footer. |
| Official contacts (email, phone, address) | **Missing** | `siteConfig.contacts = []`. `ContactLinks.tsx` renders nothing — in any environment — when empty; no on-page note either, since that read as CMS-internal language in a presentation context. This file (PENDING_CONTENT.md) is the only place this gap is now recorded. |
| Social media links | **Missing** | `siteConfig.socials = []`. `Footer.tsx` conditionally hides the social list when empty — no broken UI, just absent. |
| Legal/policy links (privacy, terms) | **Missing** | `siteConfig.legalLinks = []`. Code comment: "adicionar quando os documentos existirem." Footer hides the row when empty. |

## 3. Team ("Pessoas")

| Item | Status | Evidence |
|---|---|---|
| All team members (names, roles, bios, portraits, LinkedIn) | **Missing** | `mockPeople: Person[] = []` in `src/cms/mock/index.ts`, with the comment "nenhum nome ou retrato inventado." The standalone "Quem escreve" chapter (`PeopleSection.tsx`) was removed from the Home page in the narrative restructure — it isn't part of the approved chapter sequence and always rendered `null` with no data anyway. A people rail still exists inside chapter 03 ("A MM por dentro") and stays fully collapsed until real people are added. |

## 4. Clients ("Clientes")

| Item | Status | Evidence |
|---|---|---|
| Client roster (5 entries: Iveco, ZF, TRW, Foton, Librelato) | **Sample / Needs approval** | `src/cms/mock/clients.ts` — every entry has `isSampleContent: true` and `publicationApproved: false`. Comment: "nomes abaixo constam do briefing, porém logos e exposição pública dependem de aprovação." All 5 are hidden in production. |
| Client logos | **Missing** | No client in `clients.ts` declares `logoLight` or `logoDark`. Comment confirms this is deliberate ("nenhuma logo é declarada"). |
| Relationship metadata (`relationshipLabel`, `relationshipStart/End`, `isCurrent`) | **Missing** | Not set on any of the 5 sample clients. |
| Home "Profundidade" module (historical proof) | **Presentation content / Needs approval** | `src/cms/mock/home-proof.ts` (`mockHomeProofModules`) — `isSampleContent: false`, `isPresentationContent: true`, `publicationApproved: false`, referencing the same 5 sample clients above by ID. Comment: the two operations kept (Iveco HI-WAY launch in Chile, Fenatran press coverage) were located auditing the previous public site — real, already-public, not fabricated. Two other previously-listed fragments (Hannover/IAA, Publicações customizadas) were trimmed from the Homepage in the narrative restructure for comprehension (one dominant + one secondary proof, not three); they can return later on a Cases/Client page. Visible in development and in an explicit presentation build (`VITE_PRESENTATION_MODE=true`, see `src/cms/providers/local.ts`); hidden in a normal production build like everything else not yet `publicationApproved`. |

Effect while unresolved: the Home "Profundidade" chapter (`src/components/editorial/AutomotiveProofSection.tsx`, now chapter 04, opening with the "Poucas contas. Muita profundidade." statement) is entirely absent in a plain production build (`src/routes/index.tsx` renders nothing when no proof module passes the gate) and only appears in dev or an explicit presentation build. `/clientes` (like `/cases`, `/releases`, `/eventos`, `/blog` — see below) currently shows a deliberate temporary "chapter em edição" state instead of a client list, regardless of environment.

## 5. Cases

| Item | Status | Evidence |
|---|---|---|
| Case studies (3 entries) | **Sample** | `src/cms/mock/index.ts` — `status: "draft"`, `publicationApproved: false`, `isSampleContent: true` on all three. Body copy is explicitly placeholder text ("Este bloco existe apenas para demonstrar a renderização..."). |
| Metrics / results | **Partially present, sample-only** | Only `case-exemplo-2` has `metrics` and `results` populated (with placeholder values); the other two have neither. |
| Gallery, credits, cover video | **Missing** | None of the three sample cases set `gallery`, `credits`, or `coverVideo`, though the type (`CaseStudy`) supports them. Whether real cases will need these is unconfirmed. |
| Case detail pages | **Unknown / not built** | No `cases.$slug`-style route exists in `src/routes/` — only the `/cases` list route. Links generated for individual cases (e.g. via `StoryCard`, `resolveRelated`) point to `/cases/{slug}` URLs with no matching route today. Noted here because it affects what "publishing a case" currently means, not as a content item per se. |

## 6. Releases

| Item | Status | Evidence |
|---|---|---|
| Releases (1 entry) | **Sample** | `mockReleases` — one entry, `draft` / `publicationApproved: false` / `isSampleContent: true`, placeholder body, `publishedAt: "2026-01-15"` (a stub date). No real releases have been migrated. |

## 7. Events

| Item | Status | Evidence |
|---|---|---|
| Events (1 entry) | **Sample** | `mockEvents` — one entry, `draft` / unapproved / sample, placeholder body, `startDate: "2026-05-10"` stub. |

## 8. Blog / editorial articles

| Item | Status | Evidence |
|---|---|---|
| Posts (1 entry) | **Sample** | `mockPosts` — one entry, `draft` / unapproved / sample, placeholder body, `publishedAt: "2026-02-02"` stub. |

**Current state of all five list routes (Clientes/Cases/Releases/Eventos/Blog):** as of the presentation-polish pass, `src/routes/{clientes,cases,releases,eventos,blog}.tsx` no longer load or render the CMS/sample data described in sections 4–8 above at all — each route now renders a single shared, deliberate "chapter em edição" state (`src/components/editorial/ChapterInProgress.tsx`: site header, chapter index/label, page title, one line — "Este capítulo está em edição." — an optional rule, footer). This was a presentation-readiness decision, not a content resolution: the sample data, mock arrays, `isSampleContent`/`publicationApproved` flags, and their own dedicated components (`RelatedContentPreview`, `CaseResultsDisclosure`, `SampleTag` usage on these pages) are all still intact and unused-but-ready in the codebase for when each route gets its real redesign/content pass. Nothing in sections 4–8 below is stale because of this — the sample data still exists exactly as described, it's just not rendered by these five routes anymore.

## 9. Hero media (institutional video)

| Item | Status | Evidence |
|---|---|---|
| Institutional video + poster | **Missing (Optional for now)** | `src/routes/index.tsx` hardcodes `media={{ mode: "art" }}` on `HeroCover`. `HeroMedia.tsx` supports `image`/`ambient`/`narrative` modes but no `VideoAsset` or `MediaAsset` is supplied anywhere in the codebase — the typographic "art" fallback is the deliberate, documented behavior for "no asset yet," not a bug. Not a blocker per current design doctrine, but the real asset is still outstanding. |

## 10. Homepage narrative copy

| Item | Status | Evidence |
|---|---|---|
| Chapter copy (02–09) on the Home page | **Unknown — approval status not determinable from repo** | This copy (e.g. "Somos uma redação antes de sermos uma agência.") is hardcoded directly in `src/routes/index.tsx`. Unlike every other content type in this project, it carries no `isSampleContent`/`publicationApproved` flag and is not routed through the CMS gate — it renders in production as-is today. The repository gives no signal on whether this text has been client-approved as final copy. |

## 11. Platform note (not a content item)

CMS choice is still open: only the local mock provider (`src/cms/providers/local.ts`) is active. `src/cms/providers/notion.ts` is an explicit, unimplemented stub ("ESPAÇO RESERVADO (NÃO IMPLEMENTAR AGORA)"). Flagged here only because it determines how future real content gets in, not because it's a content gap itself.

---

## Summary

**Total pending items tracked above: 18**
(counts every row above marked Missing, Sample, Needs approval, Unknown, or a variant of those — e.g. "Missing (Optional for now)", "Partially present, sample-only"; Ready/Optional-and-present items excluded. Recounted during the technical-SEO pass — favicon and the social share image both moved to Ready with real assets, which is why this number reads differently than it used to.)

**Publication blockers** — things that leave the site materially non-functional or unprofessional as a real business site if unresolved:
1. Official contacts (`siteConfig.contacts`) — the Contact chapter and Footer currently show nothing to act on.
2. Canonical domain confirmation — affects `og:url`/canonical metadata sitewide.
3. Client roster approval — the Home "Profundidade" chapter (historical proof + relationship index) has no real evidence to show without it (and stays entirely absent in a plain production build either way).
4. At least some real, approved case studies — needed before `/cases` (or any of the other four list routes) can carry real content again.
5. Homepage narrative copy approval — real, unflagged, visible copy currently live with no confirmable sign-off.

**Requires client input** (MM Editorial and/or their clients):
Official contacts, social links, legal/policy documents, canonical domain confirmation, team bios/photos, client authorization + logos (per client), real case studies, real releases, real events, real blog posts, institutional video + poster, homepage copy approval. A source vector file for the logo (SVG/AI/EPS) would help too, though the current PNG is usable as-is.

**Can be resolved internally** (agency/engineering, no new client asset required):
Final CMS provider decision, wiring `Seo.image` through once a real per-article/per-client asset exists (the site-wide `og:image` fallback is already wired — see `docs/SEO.md`), deciding whether case/release/event/post detail routes are needed before real content migration, the real redesign/content pass for the five list routes currently showing a temporary "chapter em edição" state.

**Content areas already ready for publication:**
- Brand color palette (`src/config/brand.ts`, `src/styles.css`)
- Typography system (Playfair Display + Inter)
- Official logo (`public/logo-mm.png`, plus a derived `logo-mm-symbol.png` crop), integrated in the header and footer
- Site navigation / information architecture (`src/config/site.ts` — Clientes, Cases, Eventos, Releases, Blog)
- Legal name field (populated; accuracy not independently verifiable from the repo)
- Favicon (`public/favicon.ico`) and global social share image (`public/og-image.png`) — see `docs/SEO.md`
