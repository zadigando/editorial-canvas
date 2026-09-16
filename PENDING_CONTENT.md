# PENDING_CONTENT.md — MM Editorial

**Snapshot:** 15/09/2026
**Repository:** zadigando/editorial-canvas
**Branch:** `claude/mm-post-marta-evolution`
**Checkpoint:** `9da6bac9e832149e44cc56c6847dc1a73b25a9f0` — "New Images" (owner-supplied photo commit; starting point for the ABAV Home microfix documented below, itself built on the ABAV Home closure round at `282a8af`)

**Current environments** (operational state, supplied by the project owner — not derivable from this repository):

| Environment | URL | Notes |
| --- | --- | --- |
| Staging Worker | `https://mm-editorial-staging.zadigdebem.workers.dev` | Includes all Launch Closure work through this checkpoint. |
| Presentation/client-review Worker | `https://mm-editorial.zadigdebem.workers.dev` | Client-facing preview build (`VITE_PRESENTATION_MODE`). Not the final production domain. |
| Live production site | `https://mmeditorial.com.br` | **Still the current WordPress site.** Has not been replaced. Final-domain cutover is a separate future operation (§6). |

Staging/presentation D1 migrations required by the current application state (through `0008_permanent_delete.sql`) have already been applied and validated in those two environments, per the project owner. Migration `0009_events.sql` exists in code (Eventos CMS Slice A) and has already been applied and validated in both staging D1 and presentation/client-review D1 (`mm-editorial-production`), per the project owner; it is untouched by this ABAV round and not part of this document's remaining scope.

**ABAV client-feedback round (15/09/2026):** Marcel and Marta reviewed the platform and requested a preliminary Home narrative/typography/color pass for ABAV, explicitly accepting a placeholder-imagery version now with a post-ABAV refinement round to follow. Implemented: new Home chapter structure (01 O trabalho da MM → 02 Em circulação → 03 A MM por dentro → 04 Profundidade → 05 Novos capítulos → 06 Contato) with client-provided copy; a new opening headline (Marcel) with a secondary brand statement (Marta); DM Serif Display + Inter as the site's only two typefaces (Playfair Display and the public monospace "meta" family retired); a terracotta supporting color token alongside the official orange/black; and editorial image placeholders everywhere the client asked for imagery that does not exist yet. Real photography remains pending content (see the placeholder labels documented inline in `src/routes/index.tsx`).

**ABAV Home closure round (15/09/2026 — Marcel client-directed clean-home pass):** a second, explicitly client-directed round: Marcel/Marta like the visual direction from the round above and asked to simplify, reorder and de-duplicate ahead of ABAV — not a redesign. Implemented: Home restructured to HERO (unnumbered) → 01 30 anos de história → 02 O Que Estamos Fazendo Agora → orange Frentes de comunicação + MM em números (unnumbered, single movement, no white intro between them) → 03 Quem Somos → Marcas na trajetória da MM (unnumbered) → 04 Novos capítulos → 05 Contato, with new exact client copy throughout (Hero, 01, 02's lead paragraph, 03's teaser, 05's lead/supporting copy). Removed from Home composition (components/CMS/routes themselves untouched — see §8): `HomeCases` (Cases CMS/`/cases`/detail pages unaffected), the entire "Em circulação" chapter and `EditorialStream` usage (Blog/Releases/Article routes/media CMS unaffected), the "Histórias da MM circulam por aqui" media `LogoMarquee`, the white "04 Profundidade" intro chapter (the orange `CapabilityStrip`/`MetricsStrip` movement itself is kept, just repositioned), the Método/Tempo `methodNotes` cards, `PeopleHistoryMovement`'s verbose Home usage (component untouched, still usable elsewhere), and `BackstageReel` from the Home composition (component/data domain untouched — `mockBackstageMoments` stays empty pending real material, §4). Capability terms reduced from 9 to the 6 the client asked to keep (Assessoria de imprensa, Comunicação corporativa, Redes sociais, Eventos, Audiovisual, Projetos especiais); Relações públicas/Comunicação institucional/Conteúdo removed. The brand-trajectory `LogoMarquee` now leads with real current-client logos (real `item.path` links, from whatever `PublicOrganization` records are actually persisted — never hardcoded) followed by historical brands, IVECO reintroduced per explicit Marcel/ABAV request (**supersedes** the prior exclusion decision — see §9), reusing the existing `cl_iveco_01.jpg` asset unchanged. Toyota and Assobens were also requested but have **no logo asset anywhere in this repository** — not added; see §3.1. Contact chapter lost its photo placeholder and gained a real, optional, config-gated WhatsApp CTA (see §7) — the honest e-mail fallback (`ContactLinks`/`ContactAddress`/`SocialLinks`) is unchanged, kept because the Footer does not reproduce this information elsewhere. Surfacing dense client-page content (Cases/Articles per Organization) on client detail pages instead of Home was evaluated per Marcel's stated intent but **not implemented in this round** — see §7.

**ABAV Home microfix (15/09/2026 — client-supplied photography + official contacts):** a small follow-up on top of the ABAV Home closure round, not a reopening of it. The client supplied a second explicit direction with an official WhatsApp number, confirmation of the already-configured Instagram, and four real photographs with an exact destination mapping, committed to the repository under `public/fotos/` ahead of this round (`9da6bac`, "New Images"). Implemented: `fotos/topo-home.jpg` now fills the Hero's media box in every environment (superseding the black placeholder box); `fotos/30-anos-de-historia.jpg` is a new single supporting photograph in chapter 01 (still text-led, never restoring the old "Trabalho da MM em ação" placeholder or a denser pre-ABAV composition); `fotos/quem-somos.jpg` is a restrained, explicitly-preliminary supporting image in chapter 03 (teaser copy/CTA to `/quem-somos` unchanged); `fotos/novos-capitulos.jpg` replaces (not adds to) chapter 04's previous presentation-only placeholder, now visible in every environment since it's real content. The official WhatsApp (`https://wa.me/5511993693707`) was added to `siteConfig.contacts`, activating the CTA seam the closure round had already wired up — no other code changed. Instagram (`https://www.instagram.com/mmeditorial/`) was already correctly configured; nothing changed there. Home's chapter order/numbering, Marcel's copy, capability labels, metrics behavior, and brand-proof architecture are all unchanged — see §8.

This document answers one question: **what still needs to happen before the new MM Editorial application can replace the WordPress site at `mmeditorial.com.br`?** It is a launch-readiness checklist, not a changelog — see §8 for what is locked and must not be re-litigated.

**Never fabricate** client information, people, metrics, results, outlets, dates, case outcomes or media assets to close a pending item.

## Status legend

| Status | Meaning |
| --- | --- |
| `CLOSED` | Engineering decision/system is finished; do not reopen absent a real bug or new client requirement. |
| `READY` | Implemented and backed by real data/config; nothing left to build. |
| `READY — CONTENT SPARSE` | The route/feature works correctly; more real published content would make it feel finished. |
| `PENDING CONTENT` | Implementation exists; real copy, data or media is still missing. |
| `PENDING APPROVAL` | Real material exists but is not yet signed off as final/public. |
| `PENDING DECISION` | A product, business or legal decision is needed — not an engineering gap. |
| `CUTOVER REQUIRED` | Operational work needed specifically to replace WordPress and go live on the final domain. |
| `DEFERRED` | Intentionally not doing this for initial launch; revisit later if a real need appears. |
| `OPTIONAL` | Nice-to-have; does not block launch either way. |

---

## 1. Executive status

- **Platform engineering is mature and launch-capable for Articles/Releases/Blog, Organizations and Cases.** Each of these content types has a persistent D1-backed draft → revision → publish → withdraw → Trash → Restore → Permanent Delete lifecycle, a protected Admin CMS, and real public routes.
- **All three "Launch Closure" engineering slices are complete** (navigation/SEO gaps, dynamic sitemap, public date formatting + Portuguese error states — see §8).
- **Eventos is a required launch content type. All engineering slices are now complete — persistence, the application/runtime/Admin server boundary, visible Admin authoring UI, Trash/Restore/Permanent-Delete UI, and real public archive/detail delivery with SEO/sitemap integration.** Slice A (persistent Event D1/lifecycle foundation, locked at `731b5392e9182d91f08bb0734368e51a77256e5f`) is complete; Slice B (application/runtime service composition + Event Admin server boundary + Article/Case eventIds plumbing) is complete; Slice C (visible Event Admin authoring UI) is complete; Slice C2 (visible Event Trash/Restore/Permanent-Delete UI) is complete; Slice D (public `/eventos` archive, `/eventos/$slug` detail, data-aware SEO/indexability, and unbounded sitemap integration) is now also complete. **This does not mean Eventos is launch-ready in the content sense**: with zero currently-published Events, the archive correctly renders a real (not placeholder) empty state and stays `noindex` — real, approved Event content still needs to be authored and published before this area is substantively public. See §3.1/§7.
- **The remaining work across the whole document, Eventos included, is now predominantly real content, client approvals, the WordPress → new-site migration, and the final production cutover** — not missing CMS functionality. Eventos' engineering (§3.1) is complete as of Slice D; what remains there is authoring and publishing real, approved Event content, the same kind of item as everything else below.

No completion percentage is given — the remaining work is heterogeneous (content, approvals, a migration operation) and a single number would misrepresent it.

## 2. Closed technical foundation

| System | Status | Notes |
| --- | --- | --- |
| Persistent Articles (Releases + Blog) | `CLOSED` | D1 drafts/revisions/publish/withdraw/republish; Trash/Restore/Permanent Delete. |
| Persistent Organizations | `CLOSED` | D1 drafts/revisions/publication lifecycle; current/historical/unclassified relationship; native logo media; Trash/Restore/Permanent Delete. |
| Persistent Cases | `CLOSED` | D1 drafts/revisions/publication lifecycle; Organization relationship; Article ↔ Case relationships; Home Case curation; Trash/Restore/Permanent Delete. |
| Native media (images) | `CLOSED` | D1 + R2, with review/publication evidence gating. |
| Admin CMS | `CLOSED` | `/admin`, Cloudflare Access-protected; preview, publish, withdraw, republish, trash, restore, permanent-delete flows. |
| Public routes | `CLOSED` | Home, `/quem-somos`, `/clientes` (+detail), `/cases` (+detail), `/releases` (+detail), `/blog` (+detail) are real, finished routes — not a prototype. |
| Dynamic `/sitemap.xml` | `CLOSED` | Runtime-generated; stable routes + every currently-published Organization/Case/Release/Blog URL; no 50/100-item cap; no stale static file shadowing the Worker route. |
| Presentation/staging SEO isolation | `CLOSED` | `VITE_PRESENTATION_MODE` / `VITE_STAGING_MODE` builds are `noindex, nofollow, noarchive` with no canonical/OG/JSON-LD leak; final production build is unaffected. |
| Eventos navigation | `CLOSED` | Client-clarified requirement: Eventos must be a visible public site area. Restored to desktop, mobile/drawer and footer navigation (`navigation`/`primaryNavigation`, `src/config/site.ts`). `/eventos` itself remains `PUBLIC_NOINDEX` and out of the sitemap — see §3.1/§5 for the still-open content requirement. |
| Public Organization date formatting | `CLOSED` | `formatPartialDate()` (`src/lib/format.ts`) renders `YYYY` / `YYYY-MM` / `YYYY-MM-DD` deterministically in pt-BR; raw ISO strings no longer reach public rendering. |
| Portuguese 404/error states | `CLOSED` | `__root.tsx`'s 404 and generic-error UI, and the catastrophic-SSR-failure fallback page, are localized; retry/home behavior and 404/noindex/status semantics unchanged. |

See §8 for the full "do not reopen" list, which is broader than this table.

## 3. Launch blockers / P0

Only items that can genuinely block replacing WordPress. Grouped by kind, because the remedy differs.

### 3.1 Content

| Item | Status | Action |
| --- | --- | --- |
| Marta — role, bio, portrait | `PENDING CONTENT` | Needed for Home people preview and `/quem-somos`. No invented bio. |
| Marcel — role, bio, portrait | `PENDING CONTENT` | Same, plus should factually evidence his journalism/tourism background. |
| ZF Case | `PENDING CONTENT` | Client explicitly requested ZF as a published Case. Clearest missing commercial content; needs real copy/assets — do not invent results. |
| Tourism positioning | `READY — CONTENT SPARSE` | ABAV feedback round added a real "Novos capítulos" Home chapter naming tourism/hospitality/gastronomia as new markets, with a careful, non-invented reference to Marcel Vincenti's tourism/travel journalism background (client-confirmed fact, no fabricated employers/projects/years). ABAV Home microfix supplied the chapter's real photograph (`fotos/novos-capitulos.jpg`), resolving the old placeholder. Still needs: a real event/project once one exists. **No generic "Novos Mercados" tab** (explicit client direction) — still respected, this is a narrative chapter, not a tab. |
| Initial real Release/Blog inventory | `READY — CONTENT SPARSE` | Routes work; not enough real published entries yet for Home/archives to feel like finished editorial output rather than a QA shell. |
| Eventos — substantive public experience | `PENDING CONTENT` | Client explicitly requires Eventos to exist as a real public area (not just a navigation entry). The product owner has **chosen a persistent Event CMS** as the implementation approach (see §7) — Slices A/B/C/C2/D (persistence, application/runtime boundary, Admin authoring UI, Trash/Restore/Permanent-Delete UI, and public archive/detail delivery with SEO/sitemap integration) are all complete. Navigation is restored and `CLOSED` (§2); `/eventos` is a real archive and `/eventos/$slug` a real detail route, both correctly data-aware (indexable only once a Event is actually published, `noindex` with zero). Real, approved Event content still needs to be authored and published — do not invent event content, dates or client names merely to fill the page. |
| Toyota / Assobens trajectory logos | `PENDING CONTENT` | ABAV Home closure round: Marcel asked for these alongside Iveco in the brand-trajectory strip. Neither has a logo asset anywhere in this repository (no file, no filename/text reference) — not added to `historical-brands.ts`. Add only once a real, sourced asset exists; never a placeholder/fabricated mark. |

### 3.2 Approvals / business / legal

| Item | Status | Action |
| --- | --- | --- |
| Historical trajectory brand set (10 logos) | `PENDING APPROVAL` | Real, sourced logos are wired but `publicationApproved: false`; needs explicit MM approval before final production exposure. Count is now 10 (Iveco reintroduced in the ABAV Home closure round — §9); Toyota/Assobens remain unaddressed pending real assets (§3.1). |
| Privacy/legal page(s) | `PENDING DECISION` | `siteConfig.legalLinks` is still empty. Decide whether Privacy/Terms pages are required, and whether any analytics/tracking stack needs them — do not invent a legal requirement. |
| Final Home / `/quem-somos` copy sign-off | `PENDING APPROVAL` | Current positioning copy is ready for review; needs final client sign-off, especially once real people/media are inserted. |
| Blog visibility if inventory stays sparse | `PENDING DECISION` | Decide whether Blog stays in navigation at initial cutover if no credible initial editorial set is ready, and who owns it afterward. |

### 3.3 Migration / cutover

See §6 for the full checklist. Summary: Legacy WordPress URL inventory and redirect mapping, selective content migration, a final production build (no presentation/staging flags), final-domain DNS/infrastructure cutover, and a final production QA pass are all `CUTOVER REQUIRED` and have not happened yet.

## 4. High-priority content / P1

Meaningfully improves launch quality; each is independently scoped and individually omittable (an empty optional module is a deliberate launch decision, not an engineering blocker).

| Item | Status | Action |
| --- | --- | --- |
| Organization logos | `PENDING CONTENT` | Model supports native logo media; upload/review where real assets exist (else the initial-letter fallback renders, which is correct, not broken). |
| Organization sectors / summaries | `PENDING CONTENT` | Add only where factually verified. |
| Organization relationship dates | `OPTIONAL` | Formatting is solved (§2); only real evidenced `start`/`end` values are still optional content. Never invent a date. |
| Case cover images / evidenced results | `PENDING CONTENT` | Add where real approved imagery/metrics exist; a Case remains valid without fabricated numbers. |
| Additional Cases beyond ZF | `OPTIONAL` | Strengthens commercial proof; not required to prove the platform. |
| Final Home Case curation (1–3) | `PENDING DECISION` | Select/order in Admin once ZF (and any other priority Case) is published. |
| "MM em números" values | `READY — CONTENT SPARSE` | One client-confirmed metric is now live: **30+ anos de experiência em comunicação**, based on Marcel's explicit ABAV feedback ("há mais de 30 anos"). Additional metrics remain pending and must not be invented. |
| Backstage documentary media | `PENDING CONTENT` | `mockBackstageMoments` is empty by design; need real MM work (recordings, events, press, production) with enough context to read as documentary, plus confirmed publication rights. |
| Press/outlet proof | `PENDING CONTENT` | `mockMediaMentions` is empty by design; need approved outlet names/logos/evidence — never a fabricated logo wall. |
| Historical Organizations archive | `OPTIONAL` | Public route already supports historical/unclassified groups; expand only if it helps commercial proof. |

## 5. Route-by-route readiness

| Route | Engineering | Content state | Pending action |
| --- | --- | --- | --- |
| Home (`/`) | `READY` | ABAV Home closure round (see top of document) simplified the composition to Hero → 01 história → 02 clientes atuais → frentes de comunicação/números → 03 quem somos → marcas na trajetória → 04 novos capítulos → 05 contato. Current clients render from real persistent `PublicOrganization` data with no fixture autofill, each linking to its real detail page. "MM em números" still has one client-confirmed metric (30+ anos de experiência em comunicação). Home Case curation, `EditorialStream` ("Em circulação"), the media-mentions `LogoMarquee`, `PeopleHistoryMovement` and `BackstageReel` are no longer part of the Home composition (per client request) — none of the underlying CMS/data/components were removed, only Home's use of them; see §8. | Populate/approve the remaining proof modules per §4 (trajectory brand approval, Toyota/Assobens assets, backstage/media-mentions content) if/when they are reintroduced elsewhere (e.g. client detail pages, §7); add further metrics only when factually verified. |
| `/quem-somos` | `READY` | Origin/positioning narrative is ready for final sign-off; portraits are presentation placeholders (no people records yet). | Marta/Marcel bios + portraits (§3.1); tourism positioning (§3.1); final sign-off after media is inserted. |
| `/clientes` (+ detail) | `READY` | 5 current Organizations (ACAV, FOTON, Grupo ZF, Librelato, Grupo SVD — confirmed by Marta) on the persistent model. | Logos/sectors/summaries enrichment (§4). |
| `/cases` (+ detail) | `READY` | FOTON Case is real and published. | ZF Case (§3.1, P0); optional additional Cases + visual enrichment (§4). |
| `/releases` (+ detail) | `READY — CONTENT SPARSE` | Route and publication flow are real; initial inventory is thin. | Select/migrate a credible initial real Release set from WordPress (§6) — do not blindly copy everything. |
| `/blog` (+ detail) | `READY — CONTENT SPARSE` | Same infrastructure as Releases (`kind = editorial`); no published entries yet. | Decide initial editorial set and ongoing ownership (§3.2), or keep out of primary navigation if launching empty. |
| `/eventos` (+ `/eventos/$slug`) | `READY` (engineering) / `PENDING CONTENT` (real Events) | Navigation visibility is restored and closed (§2). Persistent Event CMS Slices A/B/C/C2/D (D1/lifecycle foundation, application/runtime boundary, Admin authoring UI, Trash/Restore/Permanent-Delete UI, real public archive/detail delivery with data-aware SEO/sitemap) are all implemented. `/eventos` renders a real archive (a real empty state, never a placeholder, with zero published Events) and `/eventos/$slug` resolves only currently-published Events, `noindex` and 404 otherwise. | Client requires a real public Eventos experience before final launch (§3.1) — the engineering is done; what remains is authoring and publishing real, approved Event content so the area stops being substantively empty. Do not invent content to fill it in the meantime. |

## 6. Final cutover checklist

Full procedural detail (redirect rules, Search Console steps) already lives in `docs/SEO_MIGRATION.md` — this is the condensed operational sequence; consult that document when executing.

1. **Legacy WordPress URL inventory** — `CUTOVER REQUIRED`. `npm run content:probe` exists but is a bounded, ~8-post manual probe (`docs/WORDPRESS_PROBE.md`), not a full crawl. The complete ~1,292-URL export (with publish date, status, inbound-link/Search Console signal) still needs to be performed.
2. **Redirect mapping** — `CUTOVER REQUIRED`. One row per legacy URL: migrate (new canonical path), keep path unchanged, consolidate, or delete (true 404 — never a soft-redirect to Home). No redirect chains.
3. **Content migration** — `CUTOVER REQUIRED`. Migrate only approved/useful Releases/Blog content into the persistent CMS; do not migrate indiscriminately. Map media and canonical paths intentionally; validate each migrated entry through the real publication flow.
4. **Final production build** — `CUTOVER REQUIRED`. No `VITE_PRESENTATION_MODE`, no `VITE_STAGING_MODE`; final canonical/indexability/JSON-LD identity enabled (already implemented — see §2); review/placeholder routes hidden.
5. **Final-domain infrastructure** — `CUTOVER REQUIRED`. Route `mmeditorial.com.br` to the new application; preserve the `EDITORIAL_DB` (D1) and media (R2) bindings; verify Cloudflare Access protects only `/admin` and intended server surfaces, never the public site.
6. **Final production QA** — `CUTOVER REQUIRED`. Home, `/quem-somos`, `/clientes` (+detail), `/cases` (+detail), `/releases` (+detail), `/blog` (+detail), `/sitemap.xml`, `robots.txt`, canonical/OG, 404, mobile, admin auth, media delivery, publish/withdraw smoke test.
7. **Search migration** — `CUTOVER REQUIRED`. Activate redirects; confirm canonical consistency; submit the final sitemap to Search Console (if MM controls that property); monitor 404s/crawl errors post-cutover.
8. **Rollback readiness** — `PENDING DECISION`. Define what reverting a bad cutover actually means operationally (e.g. re-pointing DNS back to WordPress) before cutover — do not assume infrastructure that does not exist today.

None of the above has been performed yet.

## 7. Deferred / optional

Not required for initial launch; each needs a real client need to justify building.

**Eventos implementation approach (§3.1) — CHOSEN: persistent Event CMS, in progress, not deferred:**
the requirement that Eventos exist is a launch requirement, and the product owner has explicitly
chosen a persistent Event CMS — a full D1-backed draft/publish lifecycle matching
Articles/Organizations/Cases — over a curated/static alternative. **Eventos CMS Slice A is
implemented and locked** at `731b5392e9182d91f08bb0734368e51a77256e5f`: it provides the persistent
Event D1/lifecycle foundation (`migration 0009_events.sql` exists in code, and has already been
applied and validated in both staging D1 and presentation/client-review D1
(`mm-editorial-production`), per the project owner). **Slice B
(application/runtime service composition, the Event Admin server boundary, and the Article/Case
eventIds plumbing) is complete. Slice C (visible Event Admin authoring UI) is complete: an
authorized editor can see "Eventos" in the protected Admin nav, list/create/open/edit/save/
preview/publish/withdraw an Event, set its occurrence (Ano/Mês/Dia precision with optional end),
location, Organization relationships, cover image and EditorialDocument body, complete required
media review, and see publication history — and Article/Case editors have a compact "Eventos
relacionados" picker. Slice C2 (visible Event Trash/Restore/Permanent-Delete UI) is now also
complete:** Events are a first-class participant in the existing Admin Trash page (its own "Eventos"
group, restore, and permanent delete with the same real dependency preview and destructive-confirm
pattern every other content type uses), and both `EventList` and `EventEditor` expose the same
row-level/editor-level "Excluir…" affordance Case already has — no parallel Trash architecture was
introduced. As part of this pass, Organization's permanent-delete preview UI was also fixed to
surface `referencedByEventCount` (the server already computed and enforced it as a real blocker;
the client previously dropped it silently). **Slice D (public Event archive/detail delivery, SEO
and sitemap integration) is now also complete:** `/eventos` is a real public archive (currently
published Events only, partial-date-safe deterministic ordering, an honest empty state — never a
placeholder or mock fallback) and `/eventos/$slug` a real detail route (published immutable
revision only, project-native 404 for anything unknown/unpublished/withdrawn/trashed/deleted, no
draft leakage). Indexability is data-aware: `/eventos` becomes `PUBLIC_INDEXABLE` with a real
canonical only once at least one Event is currently published, and stays `PUBLIC_NOINDEX`
otherwise (still true in production today, since no real Event content exists yet) — staging and
presentation isolation are preserved unconditionally either way. The sitemap gained a matching
unbounded Event path projection (`listAllPublicEventPaths`, never the archive's UI list limit),
included only when at least one Event is published, in deterministic position after
Organizations/Cases/Releases/Blog; a configured-but-broken Event lookup still fails the whole
sitemap response (no partial 200). Schema.org Event JSON-LD was deliberately NOT added: the
persisted occurrence model's partial-date precision (year/month/day-only) and free-text location
cannot honestly satisfy `startDate`/venue expectations without inventing precision that was never
captured. The Admin preview for Event remains an internal-review-only screen, now genuinely
distinct from (not a mockup of) the real public page, which exists. What's still open is entirely
content, not engineering: no real, approved Event has been authored/published yet.

Recommended remaining sequence:

1. Author and publish real, approved Event content once it exists — the engineering to deliver it
   publicly (archive, detail, SEO, sitemap) is already complete.

**WhatsApp CTA — `RESOLVED` (ABAV Home microfix):**
Marcel wanted a prominent WhatsApp CTA on Home's Contact chapter. The ABAV Home closure round
built the seam (`src/config/site.ts`'s `contacts: ContactLink[]` array, looked up by
`label === "WhatsApp"` in `routes/index.tsx`) without a number, since none existed yet. The ABAV
Home microfix populated it with the official value the client supplied —
`{ label: "WhatsApp", value: "+55 11 99369-3707", href: "https://wa.me/5511993693707" }` — no other
code changed. The Contact chapter now renders a real, prominent WhatsApp action with this exact
`href`. The honest existing `mailto:` fallback remains live alongside it. Instagram
(`https://www.instagram.com/mmeditorial/`) was already correctly configured in `siteConfig.socials`
before this round — confirmed unchanged, not duplicated.

| Item | Status |
| --- | --- |
| Official WhatsApp number/URL | `RESOLVED` — ABAV Home microfix: official number/URL supplied by the client and configured (see note above). |
| CRM / contact form / Calendly | `DEFERRED` — direct mailto/WhatsApp CTAs remain the current and sufficient conversion channels; add another only on explicit client request. |
| Client detail pages surfacing their own Cases/Articles | `DEFERRED` — Marcel's stated strategic intent is for dense content removed from Home (Cases, editorial/publication material) to eventually live on client detail pages. Evaluated in the ABAV Home closure round: Cases-by-Organization is feasible later with zero new persistence (reuse `services.cases.public.list()` + application-level filtering by `organization.path`, matching the existing `primaryOrganization()` helper pattern in `HomeCommercialProof.tsx`); Articles-by-Organization has no existing reuse path and would need new persistence/schema work. Neither was implemented in this round to keep it a genuinely small ABAV slice — do not add `organization.caseIds`/`organization.articleIds` reverse-relationship storage; any future pass should compute this at query time, not store it. |
| Advanced RBAC (beyond current Access allowlist) | `DEFERRED`. |
| Media cropper / image transformation pipeline | `DEFERRED` — current upload/review flow is sufficient. |
| CI pipeline expansion | `DEFERRED`. |
| Speculative performance engineering | `DEFERRED` — no known performance problem today. |
| Source vector logo (SVG/AI/EPS) | `OPTIONAL` — current raster assets are sufficient; request only if a future production use needs it. |
| Historical Organizations archive expansion | `OPTIONAL` (also listed in §4). |

## 8. Do not reopen

Locked platform/product decisions. Treat as closed unless a real bug or a new, explicit client requirement appears:

- Persistent Article, Organization and Case architecture (drafts/revisions/publication).
- Publication lifecycle (publish/withdraw/republish).
- Trash / Restore / Permanent Delete lifecycle.
- Native media (D1 + R2 review/publication evidence).
- Admin CMS foundation.
- Article ↔ Case relationships.
- Home Case curation — the curation/ordering mechanism and its Admin persistence are unchanged; ABAV Home closure round only stopped Home from *rendering* `HomeCases` (the component and route stay fully functional — see below).
- Presentation/staging SEO isolation.
- Public dynamic sitemap.
- Eventos navigation restoration (§2) — Eventos is visible in desktop, mobile/drawer and footer navigation; do not hide it again absent a new explicit client reversal. This does not lock the `/eventos` page's own content or indexability, which remain open per §3.1/§5.
- Organization public date formatting.
- Portuguese 404/error states.
- ~~Hero visual redesign (current direction is approved; do not redesign)~~ — **superseded** by the ABAV client-feedback round: Marcel and Marta explicitly requested a new Home narrative/Hero direction (new opening headline, new section structure, typography, terracotta accent), implemented as a preliminary ABAV version with an explicit post-ABAV refinement round to follow. Do not revert to the prior "Redação antes de Agência" Hero without a new explicit client reversal.
- The persistent Event CMS as Eventos's chosen implementation approach (§3.1/§7) — Slice A is locked; do not revert to a static/curated Eventos page without a new explicit product-owner reversal. This does not mark the remaining Event Admin/public application work (Slice B onward) as complete — see §3.1/§7 for what is still open.
- CRM / forms / Calendly (see §7). WhatsApp is **resolved, not deferred** — the ABAV Home closure round added the config-gated CTA seam, and the ABAV Home microfix populated it with the client's official number (§7); the CTA is live.
- Advanced RBAC, a media cropper/transformation pipeline, CI expansion, speculative performance engineering (see §7).
- ABAV Home closure round (15/09/2026, this document's top section) — the simplified Home composition (Hero → 01 → 02 → frentes/números → 03 → marcas na trajetória → 04 → 05) and the removal of `HomeCases`/`EditorialStream`/media `LogoMarquee`/`PeopleHistoryMovement`/`BackstageReel` *from Home specifically* are locked; do not reintroduce any of them into Home without a new explicit client request, and do not treat their removal from Home as a reason to delete the underlying components/routes/CMS data, which remain fully intact and used elsewhere (or available for future client-detail-page work, §7).

## 9. Content & claims discipline (binding)

Applies to every item in §3/§4, not just to closing them:

- "30+ anos" (framed as "há mais de 30 anos") is now **client-confirmed** (ABAV feedback round) and may be used in Home/`quem-somos` copy — this supersedes the earlier caution against it as an unverified claim. No OTHER numeric claim may be invented — only values with a verified, documented basis.
- No invented Marcel/Marta projects, tourism cases or results.
- Do not claim all work is directly executed by the partners — the approved framing is that projects/clients are *acompanhados de perto pelos sócios*.
- Historical trajectory logos (§3.2) are proof of trajectory, not a current-client claim — keep them visually/contextually distinct from confirmed current Organizations.
- IVECO: the prior "do not reintroduce without explicit client approval" instruction is **superseded**. The ABAV Home closure round reintroduced IVECO into the trajectory strip per Marcel's explicit request, reusing the existing `cl_iveco_01.jpg` asset unchanged (never redrawn/recropped). Do not exclude it again without a new explicit client reversal.
- No fabricated testimonials, awards, campaigns, outlet logos/names or case outcomes.
- No published Case/metric numeric proof (media reach, outlet count, event attendance, etc.) without a sourced basis.
- No generic "Novos Mercados" public tab for tourism positioning — factual integration into existing pages only.

## 10. Definition of launch-ready

What must be true before DNS/domain cutover (`mmeditorial.com.br` → new application):

- [ ] All P0 content items in §3.1 are resolved or explicitly descoped by the client (Marta/Marcel profiles, ZF Case, tourism positioning, initial Release/Blog inventory).
- [ ] The substantive Eventos public experience (§3.1) is resolved — the engineering side is already done (Slices A/B/C/C2/D: application/runtime/Admin boundary, visible Admin authoring UI, public Event archive/detail routes, content-aware SEO/sitemap activation, and Trash/Restore/Permanent Delete are all complete); what remains is real, approved Event content.
- [ ] All P0 approvals/decisions in §3.2 are resolved (trajectory brand approval, legal/privacy decision, final copy sign-off, Blog visibility decision).
- [ ] The full cutover checklist in §6 is complete (URL inventory, redirects live, content migrated, final production build, final-domain infrastructure, production QA, Search Console steps).
- [ ] No `VITE_PRESENTATION_MODE` / `VITE_STAGING_MODE` flag is set in the final production environment.
- [ ] `https://mmeditorial.com.br/sitemap.xml` serves only final, approved, currently-published URLs.
- [ ] Cloudflare Access protects `/admin` and intended server surfaces only; the public site is fully reachable without authentication.
- [ ] No fabricated content, metrics, testimonials, dates or outlet evidence is live anywhere on the public site (§9).

Until every box above is checked, the new application is **not ready to replace WordPress**, regardless of how complete the underlying platform is.
