PENDING_CONTENT.md — MM Editorial

Snapshot: 11/09/2026
Repository: zadigando/editorial-canvas
Branch: claude/mm-post-marta-evolution
Checkpoint reviewed: afe0b51ffb733b4cdadb5603e06ea70049eb4e7c

This file tracks remaining content, approval and product decisions needed to finish the site. It is no longer a checklist for the original mock/prototype architecture.

How to read status labels

Ready — implemented and backed by real project data or approved configuration.

Ready — content sparse — the product/route is complete, but more real published content is still desirable before final launch.

Pending content — implementation exists, but real copy, data or media is still missing.

Pending approval — real material exists, but should not be treated as final/public until MM approves it.

Pending product/engineering — a product decision or implementation is still required.

Optional — improvement that does not block launch.

Legacy fixture — old mock/sample content that remains in the repository for development/history but is not the source of truth for the public site.

Never fabricate client information, people, metrics, results, outlets, dates, case outcomes or media assets to close a pending item.

0. Current platform/source-of-truth status

The original PENDING_CONTENT.md became stale because the site is no longer powered primarily by src/cms/mock/*.

Persistent content already implemented

Area

Status

Current source of truth

Articles / Releases / Blog

Ready

D1 persistent Articles, drafts/revisions, publication lifecycle and public projection

Organizations / Clientes

Ready

D1 persistent Organizations with public publication head

Cases

Ready

D1 persistent Cases with public publication head

Article ↔ Case relationships

Ready

Persistent Article revision relationship data

Native media

Ready

R2 + D1 media evidence / review flow

Admin CMS

Ready

/admin, protected server operations, preview, publish, withdraw and republish flows

Home current clients

Ready

Persistent public Organizations filtered by MM relationship = current

Home Cases selection

Ready

Explicit persistent curation in home_case_curation; published Case ≠ selected Case

Home “Em circulação”

Ready

Latest published persistent Articles only

Public client pages

Ready

/clientes and /clientes/:slug

Public Case pages

Ready

/cases and /cases/:slug

Public Release pages

Ready

/releases and /releases/:slug

Public Blog pages

Ready

/blog and /blog/:slug

Local/presentation content that still exists outside the persistent CMS

The following modules still use local content sources and therefore remain real content work:

people/team;

historical-brand trajectory strip;

media/outlet proof strip;

backstage moments;

site metrics.

Legacy mockCases, mockReleases, mockPosts, mockEvents and the old mock client roster still exist in src/cms/mock/, but they must not be used to assess launch readiness of the persistent public routes.

1. Brand & visual identity

Item

Status

Current state / pending action

Brand palette

Ready

Orange/black/neutral visual system already implemented.

Typography

Ready

Playfair Display + Inter system implemented.

Official MM logo

Ready

public/logo-mm.png integrated in Header/Footer.

Compact logo asset

Ready

Derived public/logo-mm-symbol.png available where needed.

Favicon

Ready

Real favicon integrated.

Global social share image

Ready

Global OG/Twitter image integrated.

Source vector logo

Optional

No real need for launch with current raster assets; request SVG/AI/EPS only if future production use requires it.

2. Business information, contact and site metadata

Item

Status

Current state / pending action

Legal company name

Ready

Araújo e Cassane Editores Associados Ltda. – ME.

CNPJ

Ready

Present in siteConfig.

Official e-mail

Ready

marta@mmeditorial.com.br.

Header conversion CTA

Ready

“Fale com a MM” uses the configured official e-mail directly.

Address

Ready

Rua Jabiaçú, 30 - Vila Prudente, São Paulo/SP, 03275-060.

Facebook

Ready

Configured in siteConfig.socials.

X / Twitter

Ready

Configured in siteConfig.socials.

Instagram

Ready

Configured in siteConfig.socials.

Canonical site URL

Ready in code / operational cutover separate

https://mmeditorial.com.br is configured as the canonical site URL. Final DNS/production cutover verification belongs to deployment QA, not content authoring.

Privacy / legal links

Pending decision

siteConfig.legalLinks is still empty. Decide whether Privacy/Terms pages are required for the final public configuration and analytics/tracking stack.

3. Homepage

The Home is structurally close to final. Remaining work is predominantly real proof/content, not layout architecture.

3.1 Hero and core positioning

Item

Status

Current state / pending action

Hero visual system

Ready

Current Hero is approved direction; do not redesign.

“Redação antes de Agência” positioning

Ready for final client sign-off

Current public copy reflects journalistic DNA + full-service communication agency positioning.

Hero lede

Ready for final client sign-off

Current sentence includes communication agency, journalistic DNA, communication intelligence, brand vision and partner proximity.

Institutional video/poster

Optional

Hero intentionally works without video using the current art treatment. Real media can be added later if supplied.

3.2 “O que fazemos”

Item

Status

Current state / pending action

Strategy / reputation / corporate communication

Ready

Present in current capability strip.

Press / PR / Media Training

Ready

Present in current capability strip.

Content / digital / audiovisual

Ready

Present in current capability strip.

Events / brand projects

Ready

Present in current capability strip.

Internal communication / communication culture

Pending content

Client direction includes communication culture/internal communication, but the current public positioning does not yet evidence this clearly enough. Decide final copy/placement.

Tourism specialization

Pending content / positioning

Tourism is an important commercial front in the client brief but is not yet materially represented on the public Home. Needs factual positioning and placement without creating a public “Novos Mercados” tab.

3.3 “Em circulação”

Item

Status

Current state / pending action

Persistent Article feed

Ready

Home renders up to the latest 3 published Articles, with no presentation-fixture autofill.

Initial real editorial inventory

Ready — content sparse

Populate/migrate enough real Releases/Blog entries that this section does not feel empty or QA-driven.

Press outlet proof strip

Pending content

mockMediaMentions is empty. Need approved outlet names/logos/evidence before “Histórias da MM circulam por aqui” can appear honestly.

3.4 “Quem somos” / people preview

Item

Status

Current state / pending action

Structural component

Ready

Home already supports real people and portraits.

Real people records

Pending content

mockPeople is still empty.

Marta profile

Pending content

Need approved role, short bio and portrait.

Marcel profile

Pending content

Need approved role, short bio and portrait. His journalism/tourism experience should be represented factually.

Additional team members

Pending decision/content

Add only people MM wants publicly exposed; do not infer the full internal team.

Standardized portraits

Pending assets

Need final images with consistent treatment/crop.

3.5 Current clients

Known project population currently includes the five current Organizations confirmed by Marta:

ACAV

FOTON

Grupo ZF

Librelato

Grupo SVD

Item

Status

Current state / pending action

Persistent current-client model

Ready

Current relationship is modeled independently from historical trajectory.

Five current Organizations

Ready

Already represented in the persistent Organizations workflow.

Client list/detail routes

Ready

/clientes and client detail pages are real public routes.

Organization logos

Pending content / enrichment

Public model supports native logo media. Upload/review logos for Organizations that should show a real logo instead of the initial-letter fallback.

Sectors

Pending content / enrichment

Fill only where verified.

Summaries

Pending content / enrichment

Add short factual descriptions where useful.

Relationship period/start date

Optional / evidence required

Model supports it, but do not invent dates.

Historical Organizations archive

Optional

Public route supports historical/unclassified groups; add only if MM wants a larger relationship archive.

3.6 “Marcas na trajetória da MM”

Current presentation-only trajectory strip contains:

ZF

TRW

Foton

Librelato

Becomex

FPT

MA8

Grupo SVD

TE Connectivity

IVECO remains deliberately excluded from this Home strip.

Item

Status

Current state / pending action

Logo assets and visual normalization

Ready

Nine real sourced logos are normalized and wired.

Trajectory meaning

Ready

This strip is historical proof, not a current-client roster.

Final production approval

Pending approval

Items are still isPresentationContent: true / not publication-approved. MM should explicitly approve the trajectory set before final production exposure.

Iveco exclusion

Ready / locked

Keep excluded unless the client explicitly reverses that decision.

3.7 “Cases selecionados”

Item

Status

Current state / pending action

Persistent Home curation

Ready

Explicit ordered 0–3 selection stored separately from Case publication state.

Admin curation controls

Ready

/admin/cases includes the Home curation panel.

Autofill behavior

Ready

No automatic “first published Cases” fallback.

Final commercial selection

Pending content decision

Choose the final 1–3 published Cases once the real Case inventory is ready.

FOTON

Ready / published real Case

Real FOTON Case exists in the persistent Case system.

ZF

Pending content — high priority

Client specifically requested ZF as a Case. This is the clearest missing Case before commercial closure.

3.8 Backstage

Item

Status

Current state / pending action

Backstage component

Ready

Component exists and hides when no approved material exists.

Real backstage media

Pending content

mockBackstageMoments is empty. Need real MM work: recordings, interviews, events, trips, press conferences, content production, meetings, etc.

Captions/context

Pending content

Each asset needs enough context to feel documentary, not stock/decorative.

Rights/permission

Pending approval

Confirm public-use rights where client/event/people visibility makes this necessary.

3.9 “MM em números”

The current presentation preview intentionally uses labels only:

Anos de experiência

Clientes atendidos

Histórias publicadas

Setores atendidos

Item

Status

Current state / pending action

Visual component

Ready

Real metrics and presentation preview already have the intended visual weight.

Metric values

Pending content — high priority

mockSiteMetrics is empty. Need real verified values.

Evidence/methodology

Pending content

Record how each number was calculated so the site does not publish unverifiable claims.

Final category set

Pending approval

Keep/change the four categories only after real available data is known.

3.10 Contact closure

Item

Status

Current state / pending action

Contact section

Ready

Real e-mail, address and social channels are configured.

Header CTA

Ready

Direct mail conversion.

Form/CRM/WhatsApp/Calendly

Not required

Do not add unless the client explicitly asks for another conversion channel.

4. /quem-somos

Item

Status

Current state / pending action

Route and layout

Ready

Real institutional page exists.

Origin / editorial-DNA narrative

Ready for final review

Current page explains journalistic origin and communication method.

Partner-proximity narrative

Ready

Uses “acompanhados de perto pelos sócios” positioning without claiming all work is executed directly by them.

Real portraits

Pending content

Presentation placeholders remain because no people dataset is populated.

Marta bio

Pending content

Need approved factual text.

Marcel bio

Pending content — high priority

Needs approved factual text and should evidence his journalism/tourism background.

Tourism specialization story

Pending content

Decide how the “agência consolidada + especialização em turismo” idea enters this page without narrowing MM to a single sector.

Final client sign-off

Pending approval

Review the page once real people/media are inserted.

5. /clientes

Item

Status

Current state / pending action

Public list

Ready

Loads published persistent Organizations.

Public detail pages

Ready

Organization detail route exists.

Current/historical/unclassified grouping

Ready

Public renderer supports relationship status.

Five current clients

Ready

ACAV, FOTON, Grupo ZF, Librelato and Grupo SVD are the confirmed current roster.

Logos

Pending enrichment

Populate the native logo field where approved assets exist.

Sector/summary content

Pending enrichment

Add factual public-facing summaries and sectors where useful.

Historical client archive

Optional

Only expand if it helps commercial proof; do not confuse trajectory brands with current-client claims.

6. /cases

Item

Status

Current state / pending action

Case CMS/domain

Ready

Persistent drafts, revisions, publication lifecycle and media review implemented.

Public Case list

Ready

Real persistent route.

Public Case detail

Ready

Real persistent route with EditorialDocument rendering and native media.

Organization relationship

Ready

Cases can identify the operation client and link to its public Organization.

FOTON Case

Ready

First real Case is already present/published.

ZF Case

Pending content — required by current brief

Needs factual case copy and approved assets; do not invent results.

Additional real Cases

Optional / desirable

More Cases strengthen the commercial site but are not required to prove the platform.

Cover images

Pending enrichment

Add where real approved imagery exists.

Results/metrics per Case

Pending content if available

Publish only when genuinely evidenced; a Case may remain valid without fabricated performance numbers.

Final Home Case curation

Pending decision after ZF

Select/order the final 1–3 commercial Cases in Admin.

7. /releases

Item

Status

Current state / pending action

Release CMS/publication flow

Ready

Uses persistent Article infrastructure.

Public list

Ready

/releases.

Public detail

Ready

/releases/:slug.

Real published inventory

Ready — content sparse

Migrate/select enough real MM/client releases to make the archive useful.

Legacy WordPress review/import

Pending content operation

Choose which historical releases are worth migrating; do not migrate everything blindly.

Native cover/body media

Optional / content-dependent

Supported by the system; add where rights/alt text are verified.

8. /blog

Item

Status

Current state / pending action

Blog CMS/publication flow

Ready

Uses persistent Article infrastructure (kind = editorial).

Public list

Ready

/blog.

Public detail

Ready

/blog/:slug.

Initial real editorial inventory

Pending content

Publish a credible initial set or decide intentionally to launch with a smaller archive.

Editorial cadence/ownership

Pending client/internal decision

Decide who will keep Blog alive after launch; avoid a permanently empty/stale navigation destination.

9. /eventos

This is the largest remaining public-route gap.

Item

Status

Current state / pending action

Public route shell

Pending product/engineering

/eventos is still ChapterInProgress.

Indexability

Pending product/engineering

Current route is intentionally PUBLIC_NOINDEX.

Real event content

Pending content

No final public event dataset is wired.

Persistent Event CMS

Not implemented

Unlike Articles, Organizations and Cases, Events do not yet have a persistent D1 publication model.

Final product decision

Launch decision required

Choose one: build the actual Eventos experience needed by MM, or remove/hide Eventos from public navigation until it is ready. Do not leave a visible “chapter em edição” in the final launch.

A full Event CMS should only be built if MM genuinely needs recurring self-service event publishing. Do not create another persistence subsystem just because the old mock type exists.

10. Tourism vertical

Client direction treats tourism as a meaningful commercial opportunity, especially through Marcel’s background, while explicitly rejecting a generic public “Novos Mercados” tab.

Item

Status

Current state / pending action

Public tourism positioning

Pending content — high priority

Not materially represented today.

Marcel tourism experience

Pending content/evidence

Need approved wording for the known journalism/tourism experience.

Tourism service proposition

Pending content

Explain what MM can do for tourism clients using the same communication-agency capabilities; do not invent sector-specific results.

Tourism proof/cases

Pending evidence

Add only if factual projects/assets can be confirmed.

Placement

Pending product/content decision

Likely Home and/or /quem-somos; no separate “Novos Mercados” tab unless client direction changes.

11. Proof modules still waiting on real client material

These are implemented surfaces, not missing engineering:

Module

Status

What is needed

People

Pending content

Names, roles, bios, portraits

Press/media mentions

Pending content

Approved outlets, logos and evidence

Backstage

Pending content

Real photos/video + context

Metrics

Pending content

Verified values + methodology

Historical-brand strip

Pending approval

Final client approval of nine-brand trajectory set

Organization visual enrichment

Pending content

Logos, sectors, summaries

Case visual enrichment

Pending content

Covers/body media when available

These modules do not need to be moved into D1 before launch merely for architectural purity. Persistent admin support for them can be a later product decision if MM needs to maintain them frequently.

12. Content approval and claims discipline

Before final production sign-off:

do not claim “30+ anos” unless a precise basis/date is approved;

do not invent Marcel projects, tourism cases or results;

do not claim all work is directly executed by the partners;

use the approved idea that projects/clients are acompanhados de perto pelos sócios;

do not turn historical trajectory logos into a current-client claim;

do not reintroduce Iveco into the Home trajectory strip without explicit approval;

do not publish Case metrics, media reach, number of outlets, event attendance or other numeric proof unless sourced;

do not fabricate testimonials, awards, campaigns, outlet logos or dates;

keep FOTON/ZF/ACAV/Librelato/Grupo SVD current-client claims separate from the broader historical trajectory.

13. What is no longer actually pending

The following items from the old PENDING_CONTENT.md are obsolete and must not be treated as unfinished work:

choosing a CMS provider;

relying on the local mock provider as the production CMS;

building /clientes;

building /cases;

building Case detail pages;

building /releases;

building Release detail pages;

building /blog;

building Blog detail pages;

implementing persistent Articles;

implementing persistent Organizations;

implementing persistent Cases;

implementing draft/revision/publication lifecycle;

implementing native media persistence;

implementing preview;

implementing public publication reads;

implementing Article ↔ Case relationships;

implementing persistent Home Case selection;

filling official contact information;

adding social links;

creating the Header conversion CTA;

building the basic Home commercial proof architecture.

Summary

Highest-priority remaining work

ZF Case — client explicitly asked for it.

Real people content — Marta + Marcel profiles, portraits, approved bios.

Tourism positioning — especially Marcel’s real background and the “agência consolidada + especialização” story.

MM em números — replace presentation labels with verified values.

Backstage assets — real documentary material from MM work.

Media/outlet proof — approved outlet logos/evidence if this strip is to appear.

Initial Release/Blog inventory — enough persistent real content for the public archive and Home stream.

Eventos decision — implement properly or remove/hide before final launch.

Organization/Case visual enrichment — logos, covers, summaries, sectors.

Final client approval — historical trajectory set and final Home/Quem Somos copy.

True launch blockers

Technical/product:

/eventos cannot remain a visible “chapter em edição” in the final public launch.

Final production/cutover QA still has to verify the intended deployment/domain state.

Commercial completeness:

ZF Case.

Real people/portraits.

Tourism positioning.

Enough real editorial/publication content that Home, Releases and Blog do not feel like QA shells.

Final decision on metrics/backstage/media proof; these can technically disappear when empty, but they are part of the intended commercial proof and should be resolved deliberately.

Requires client/MM input

Marta bio, role wording and portrait.

Marcel bio, role wording, portrait and verified tourism background.

Any other public team members.

ZF Case facts/assets.

Verified metrics and calculation basis.

Backstage media and publication permission.

Approved media/outlet evidence.

Final approval of historical trajectory brands.

Tourism positioning/facts.

Privacy/legal-document decision if needed.

Final copy sign-off.

Can be completed internally once material is available

Populate/update Organizations in Admin.

Build/publish ZF and other Cases.

Select/order Home Cases.

Migrate/publish selected Releases and Blog posts.

Add approved native media.

Wire approved people/backstage/metrics/media content.

Finish or remove /eventos according to the product decision.

Run final responsive, SEO, accessibility, publication-lifecycle and production QA.

Overall state

The remaining work is now primarily content population, evidence, approval and one unresolved route (/eventos), not a missing CMS foundation.

The platform for Articles, Organizations, Cases, media, publication, public routes and Home commercial proof is already materially implemented.