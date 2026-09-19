# MM Editorial — Pending Content / Launch Readiness

**Checkpoint:** `7a97f04bffba3defe5bd8e7202af55590ba0b085` (branch `claude/mm-post-marta-evolution`)
**Last reconciled:** 19/09/2026, against production D1 (`mm-editorial-production`) verified directly.
SEO Slices 1–4 (article SEO indexability gating, BreadcrumbList structured data + Home Hero fetch
priority, route head integrity, and legacy URL alias/redirect infrastructure) and the final
integrated SEO audit are complete as of this checkpoint — see `docs/SEO.md` and
`docs/SEO_MIGRATION.md`.

## Current status

**The presentation / client-review version of the site is technically complete at this checkpoint.** Production infrastructure (Worker `mm-editorial`, D1 `mm-editorial-production`, R2 `mm-editorial-production-media`) is already provisioned and live at `https://mm-editorial.zadigdebem.workers.dev/`, serving real, D1-backed content: 5 published Blog articles, 23 published Releases, 5 published Organizations with logos and highlights, and 1 published Case. No broken routes, fabricated content, or placeholder copy exist anywhere in the current build. What remains is genuine client content (see §1) and a small, well-defined set of operations needed only to go from *presentation build* to *final public launch* (see §4) — **final public launch has not happened and is not claimed here.**

**Never fabricate** client information, people, metrics, results, outlets, dates, case outcomes or media assets to close a pending item.

---

## 1. Client content still needed

### Needed before final content sign-off

| Item | What's needed |
| --- | --- |
| Marta — role/title, bio, portrait | The current approved `/quem-somos` composition is explicitly built for three principals — Marta, Mauro, Marcel (see `src/routes/quem-somos.tsx`'s `REVIEW_PEOPLE_PLACEHOLDERS`, and the canonical contact `marta@mmeditorial.com.br` in `src/config/site.ts`). Marcel and Mauro already have real, approved `Person` records; Marta does not. Do not invent her bio, title, or use a stand-in photo. |
| Final Home / `/quem-somos` copy sign-off | Current copy is real (client-authored/approved through the ABAV rounds) and ready for review, but has not received a final "this is locked" sign-off — especially once Marta's content above lands. |
| Historical trajectory brand set approval | 14 real, sourced logos (Iveco, TRW, Foton, Librelato, Becomex, FPT, MA8, SVD, TE Connectivity, Toyota, Grupo Malabar, UOL, Grupo ZF, ACAV) are wired into the marquee with `publicationApproved: false`. Needs explicit client approval before this is treated as final for public launch — not an engineering gap. |

### Optional / future enrichment

Every item below degrades gracefully today (the UI simply omits the field/section) and is not a blocker under any completion standard used for this checkpoint.

| Item | Current state |
| --- | --- |
| Organization `summary` / `sector` | `null` for all 5 current Organizations in production. Real, factual copy can be added anytime through Admin; no fabrication. |
| Organization relationship start dates | Populated for FOTON (`2018-10-15`); `null` for ACAV, Grupo SVD, Grupo ZF, Librelato. Add only real, evidenced dates. |
| Additional Cases | Exactly 1 real Case exists in production (FOTON). A ZF Case was specifically requested by the client during the ABAV round and has not been published — worth tracking as a named ask, but not a technical blocker; any other additional Case is pure content expansion. |
| Assobens historical logo | Requested alongside Toyota/Iveco in the ABAV round; no asset has ever existed in this repository. Toyota's equivalent gap was resolved once a real asset arrived — Assobens is the same shape of gap, still open. Client asset needed; not a blocker. |
| Backstage documentary media | `mockBackstageMoments` is empty by design; the module simply doesn't render. Needs real MM work-in-progress material (with rights) if the client wants it added back to Home or elsewhere. |
| Press/outlet proof | `mockMediaMentions` is empty by design; not currently part of the Home composition. Add only real, approved outlet evidence. |
| Substantive Eventos content | Zero published Events in production. `/eventos` is a fully real, working route with an honest empty state — this is a content gap, not an engineering one, and the route is intentionally out of primary navigation for now (§3). |
| Tourism/hospitality positioning | Narrative chapter exists on Home referencing Marcel's travel-journalism background (client-confirmed fact, no invented projects). A real tourism client/project would strengthen it further; not required. |

Legal/privacy content is tracked under §4 (public-launch-only), not here, since it's tied to the final domain/launch decision rather than editorial content.

---

## 2. Verified production content

Verified directly against `mm-editorial-production` (D1 ID `2b7740a3-4e23-478c-bedb-e59b66ee186e`) on 19/09/2026. Recorded here specifically so future audits don't rediscover these as open questions.

| Content type | Count |
| --- | --- |
| Blog articles (published) | 5 |
| Releases (published) | 23 |
| Organizations (published) | 5 — ACAV, FOTON, Grupo SVD, Grupo ZF, Librelato |
| Organization highlights ("Destaques do trabalho") | ACAV: 4 (4 w/ thumbnail, 4 w/ URL) · FOTON: 5 (5/5) · Grupo SVD: 2 (2/2) · Grupo ZF: 6 (6/6) · Librelato: 4 (4/4) |
| Cases (published) | 1 — "FOTON — Comunicação para uma operação em expansão" (`foton-comunicacao-operacao-brasil`) |
| Home Case curation | 1 entry — the FOTON case, position 1 |
| Events (published) | 0 (route real and working; genuinely empty) |
| Media assets (R2) | 55 files, 87,708,421 bytes total |
| Historical/presentation brand marquee entries | 14 (code-level, `src/cms/mock/historical-brands.ts`) |

All 5 Organizations additionally have: a published page, a native uploaded logo asset, exactly 3 body blocks, and `mmRelationship.status = "current"`.

---

## 3. Intentional current product decisions

Deliberate states — do not treat any of these as bugs or as unfinished work:

- **Eventos is temporarily absent from primary navigation.** The `/eventos` route is real, fully built, and correctly renders a real (not placeholder) empty state with zero published Events; it stays `noindex` until content exists. The primary-nav slot currently shows "Serviços" instead, per an explicit, tested, later product decision (`src/config/site.ts`'s `primaryNavigation` comment; `tests/eventos-navigation.test.ts`). Do not force Eventos back into the nav without new explicit client direction.
- **Quem Somos narrative chapters 01–05 are preserved in code but hidden** (`SHOW_NARRATIVE_CHAPTERS = false` in `src/routes/quem-somos.tsx`). The current visible flow is intro → people → closing CTA. This is a content/product decision, not unfinished engineering.
- **LogoMarquee always animates**, including under `prefers-reduced-motion: reduce` — an explicit, deliberate override (CSS-only, no JS detection bypass) for this specific component. The rest of the site's reduced-motion behavior is untouched.
- **MetricCounters always animate on viewport entry**, including under reduced motion — same deliberate-override pattern as LogoMarquee.
- **Organization highlights are native-thumbnail + external-link only** — never an embed, player, or scraped preview. No automatic Reel thumbnail scraping exists or is planned; missing thumbnails must come from Marcel.
- **The current build is presentation-mode by design**: `VITE_PRESENTATION_MODE=true`, `VITE_PRESENTATION_ORIGIN=https://mm-editorial.zadigdebem.workers.dev`. The live response correctly carries `noindex, nofollow, noarchive`. This is correct for the current stage, not a defect (see §4 for when this changes).
- **Home composition** (Hero → 01 história → 02 clientes atuais/frentes de comunicação/números → 03 Quem Somos teaser → marcas na trajetória → 04 novos capítulos → 05 contato) is the current, client-approved structure. The communication-fronts strip has final 5+5 desktop layout polish. Home/Header contact both use the canonical WhatsApp CTA (`+55 11 99369-3707`, `https://wa.me/5511993693707`); Footer contact is Instagram-only alongside the honest e-mail fallback.

---

## 4. Public-launch-only checklist

None of the following blocks the current presentation/client-review version. They matter only when moving from this build to the final, publicly indexed site.

1. **Final/custom domain + DNS cutover.** Production currently serves from `mm-editorial.zadigdebem.workers.dev`, not a custom domain. (The legacy WordPress site's current status at `mmeditorial.com.br` is operational information owned by the project, not derivable from this repository — confirm before assuming it is still live.)
2. **Remove presentation isolation for the final build**: turn off `VITE_PRESENTATION_MODE`, drop the `noindex, nofollow, noarchive` meta tag, and point canonical/OG/JSON-LD at the final public origin instead of the `workers.dev` URL. The underlying mechanism (`src/seo/indexability.ts` and related) is already implemented and correct — this is a deploy-time flag change, not new engineering.
3. **Legal/privacy page(s).** `siteConfig.legalLinks` is still empty. Decide whether Privacy/Terms pages are required before public launch, and populate only with real legal content.
4. **Final production QA pass** on the final domain: all public routes, `/sitemap.xml`, `robots.txt`, canonical/OG tags, 404 handling, mobile, Admin auth, media delivery, and a publish/withdraw smoke test.
5. **Rollback plan.** Define what reverting a bad cutover means operationally (e.g. re-pointing DNS back to the legacy site) before cutover — don't assume rollback infrastructure that hasn't been built.
6. **Legacy WordPress reconciliation.** Real content already exists natively in the new CMS (23 Releases, 5 Blog articles, 1 Case) rather than as a bulk WordPress import.
   - **COMPLETE:** the application infrastructure for legacy URL aliases and one-hop `301` resolution (SEO Slice 4) — every content domain's canonical-URL table supports registering a non-primary legacy alias (`is_primary = 0`) alongside its real primary path, resolving in one hop to whatever is currently primary, and redirecting only while the target content is genuinely public. No schema migration was needed. See `docs/SEO_MIGRATION.md`.
   - **STILL PENDING:** the actual historical WordPress content migration itself, the real legacy-pathname inventory/mapping (the ~1,292-entry export described in `docs/SEO_MIGRATION.md` has not been performed), and assigning aliases for any imported item whose canonical path differs from its legacy pathname. Confirm with the project owner whether this reconciliation is still wanted, given real content already exists natively.

---

## 5. Do not reopen

Settled areas — treat as closed unless a real bug or a new, explicit client requirement appears:

- Production infrastructure provisioning. The Worker (`mm-editorial`), D1 (`mm-editorial-production`), and R2 (`mm-editorial-production-media`) already exist and are operational — do not describe any of these as "not yet provisioned."
- Blog and Releases inventory — both are genuinely populated (5 and 23 published entries respectively); do not describe either as sparse, thin, or awaiting an initial batch.
- Release historical-date backfill/remediation — already completed manually. Do not reopen.
- Organization logos — all 5 current Organizations have real native uploaded logos.
- Organization highlights ("Destaques do trabalho") — all 5 current Organizations have populated, thumbnail-and-link-backed highlights.
- The FOTON Case — this is real, published production content, not a fixture or dev-only record.
- Home Case curation — populated (the FOTON case, position 1); the curation mechanism itself has been settled since the original Cases slice.
- Historical/presentation brand marquee additions (Toyota, Grupo Malabar, UOL, Grupo ZF, ACAV, and the earlier Iveco reintroduction) — all complete; the marquee has 14 entries.
- Marcel's and Mauro's bios/portraits — both complete, real, and approved.
- Eventos navigation — currently, deliberately out of the primary nav slot (swapped for "Serviços"); the `/eventos` route itself, its engineering, and its content-awareness are all complete and untouched. Don't treat the nav-slot swap as a bug, and don't force it back without new client direction.
- Persistent Article/Organization/Case/Event CMS architecture: drafts/revisions/publish/withdraw/republish, Trash/Restore/Permanent Delete, native media (D1+R2), the Admin CMS foundation, presentation/staging SEO isolation, the dynamic sitemap, Portuguese 404/error states, and the WhatsApp CTA — all long-settled engineering, unaffected by this reconciliation.
- Reduced-motion animation decisions for LogoMarquee and MetricCounters — both are deliberate always-animate overrides, not accessibility bugs.
