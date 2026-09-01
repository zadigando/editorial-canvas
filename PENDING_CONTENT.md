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
| Logo file (actual image asset) | **Missing** | No image file anywhere in `public/` or `src/` (`public/` contains only `favicon.ico` and `robots.txt`). The palette was reportedly pixel-sampled from a logo file, but that file itself is not in the repo. The header wordmark (`src/components/layout/Header.tsx`) is rendered as styled text, not a logo image. |
| Favicon | **Unknown** | `public/favicon.ico` exists and is referenced in `__root.tsx`, but nothing in the repo confirms it's the official brand mark rather than a scaffold default. |
| Social share image (`og:image`) | **Missing** | `Seo.image` field exists on the content model (`src/cms/types.ts`) but is not set by any route's `head()` (checked `index.tsx`, `cases.tsx`, `clientes.tsx`, `blog.tsx`, `eventos.tsx`, `releases.tsx`). No `og:image`/`twitter:image` meta tag is emitted anywhere. |

## 2. Site metadata & business information

| Item | Status | Evidence |
|---|---|---|
| Root `<head>` placeholder scaffolding | **Missing / placeholder** | `src/routes/__root.tsx` still declares `title: "Lovable App"`, `description: "Lovable Generated Project"`, `author: "Lovable"`, `og:title/description: "Lovable App" / "Lovable Generated Project"`, `twitter:site: "@Lovable"`. Individual routes override `title`/`description`/`og:title`/`og:description`, but **none** override `author` or `twitter:site` — those scaffold values ship on every page in production. |
| Canonical domain | **Unknown** | `src/config/site.ts`: `url: "https://mmeditorial.com.br"` with an inline comment "Domínio definitivo pendente — ver DNS_CUTOVER.md". That file does not exist in the repo, so the domain cannot be confirmed as final from the current state. |
| Legal name | **Ready** (verify accuracy) | `siteConfig.legalName = "Araújo e Cassane Editores Associados Ltda - ME"` — populated with a real-looking value, not empty or a sample marker. Repo cannot confirm this is currently correct/up to date. |
| Official contacts (email, phone, address) | **Missing** | `siteConfig.contacts = []`. Code comment: "Contatos oficiais pendentes de entrega — ver PENDING_CONTENT.md". `ContactLinks.tsx` renders nothing in production when empty (a dev-only placeholder note shows in development). |
| Social media links | **Missing** | `siteConfig.socials = []`. `Footer.tsx` conditionally hides the social list when empty — no broken UI, just absent. |
| Legal/policy links (privacy, terms) | **Missing** | `siteConfig.legalLinks = []`. Code comment: "adicionar quando os documentos existirem." Footer hides the row when empty. |

## 3. Team ("Pessoas")

| Item | Status | Evidence |
|---|---|---|
| All team members (names, roles, bios, portraits, LinkedIn) | **Missing** | `mockPeople: Person[] = []` in `src/cms/mock/index.ts`, with the comment "nenhum nome ou retrato inventado." `PeopleSection.tsx` returns `null` when the list is empty, so the "Quem escreve" chapter is currently absent from the Home page entirely, not just hidden-but-present. |

## 4. Clients ("Clientes")

| Item | Status | Evidence |
|---|---|---|
| Client roster (5 entries: Iveco, ZF, TRW, Foton, Librelato) | **Sample / Needs approval** | `src/cms/mock/clients.ts` — every entry has `isSampleContent: true` and `publicationApproved: false`. Comment: "nomes abaixo constam do briefing, porém logos e exposição pública dependem de aprovação." All 5 are hidden in production. |
| Client logos | **Missing** | No client in `clients.ts` declares `logoLight` or `logoDark`. Comment confirms this is deliberate ("nenhuma logo é declarada"). |
| Relationship metadata (`relationshipLabel`, `relationshipStart/End`, `isCurrent`) | **Missing** | Not set on any of the 5 sample clients. |

Effect while unresolved: the `/clientes` page and the Home "Automotivo como experiência" chapter both render their empty-state fallback copy in production (`src/routes/clientes.tsx`, `src/routes/index.tsx`), not the client list.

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

**Total pending items tracked above: 19**
(counts every row above marked Missing, Sample, Needs approval, or Unknown; Ready/Optional-and-present items excluded)

**Publication blockers** — things that leave the site materially non-functional or unprofessional as a real business site if unresolved:
1. Official contacts (`siteConfig.contacts`) — the Contact chapter and Footer currently show nothing to act on.
2. Root `<head>` scaffold text ("Lovable App", "Lovable Generated Project", "@Lovable") still shipping in production metadata on every route.
3. Canonical domain confirmation — affects `og:url`/canonical metadata sitewide.
4. Client roster approval — `/clientes` and the Home automotive chapter run on fallback copy without it.
5. At least some real, approved case studies — `/cases` and the Home automotive chapter have no real evidence to show without them.
6. Homepage narrative copy approval — real, unflagged, visible copy currently live with no confirmable sign-off.

**Requires client input** (MM Editorial and/or their clients):
Logo file, favicon confirmation, social share image, official contacts, social links, legal/policy documents, canonical domain confirmation, team bios/photos, client authorization + logos (per client), real case studies, real releases, real events, real blog posts, institutional video + poster, homepage copy approval.

**Can be resolved internally** (agency/engineering, no new client asset required):
Root `<head>` scaffold cleanup (author/twitter:site/default title-description), final CMS provider decision, wiring `Seo.image` through once an asset exists, deciding whether case/release/event/post detail routes are needed before real content migration.

**Content areas already ready for publication:**
- Brand color palette (`src/config/brand.ts`, `src/styles.css`)
- Typography system (Playfair Display + Inter)
- Site navigation / information architecture (`src/config/site.ts` — Clientes, Cases, Eventos, Releases, Blog)
- Legal name field (populated; accuracy not independently verifiable from the repo)
