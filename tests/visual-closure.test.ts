import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  METRIC_PREVIEW_CATEGORIES,
  METRIC_PREVIEW_PENDING_LABEL,
  shouldShowMetricsPreview,
} from "../src/components/editorial/metrics-preview.ts";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// ---------------------------------------------------------------------------
// "MM em números" preview — real behavior, not source strings: these are
// plain exported functions/constants (deliberately kept outside the .tsx
// component — see metrics-preview.ts's own comment — so this test runner,
// which never transforms JSX, can import and exercise them directly).
// ---------------------------------------------------------------------------

test("metrics preview never wins when real metrics exist, regardless of environment", () => {
  assert.equal(shouldShowMetricsPreview(0, true), true);
  assert.equal(shouldShowMetricsPreview(0, false), false);
  assert.equal(shouldShowMetricsPreview(1, true), false);
  assert.equal(shouldShowMetricsPreview(3, false), false);
});

test("metrics preview categories carry no numeric value and omit the Events vertical", () => {
  assert.ok(METRIC_PREVIEW_CATEGORIES.length > 0);
  for (const category of METRIC_PREVIEW_CATEGORIES) {
    assert.doesNotMatch(category, /\d/);
  }
  assert.ok(!METRIC_PREVIEW_CATEGORIES.some((c) => /evento/i.test(c)));
  assert.deepEqual(METRIC_PREVIEW_CATEGORIES, [
    "Anos de experiência",
    "Clientes atendidos",
    "Histórias publicadas",
    "Setores atendidos",
  ]);
});

test("metrics preview's pending label is never a fake zero or empty value", () => {
  assert.equal(METRIC_PREVIEW_PENDING_LABEL, "Dado em validação");
  assert.doesNotMatch(METRIC_PREVIEW_PENDING_LABEL, /^0+$/);
  assert.ok(METRIC_PREVIEW_PENDING_LABEL.length > 0);
});

// ---------------------------------------------------------------------------
// Institutional punctuation/copy — em dash removed from visible Home/
// quem-somos/Footer marketing copy, meaning preserved, Redação/Agência and
// the rest of the locked Hero untouched. Source-string checks are the
// established technique in this codebase for "does this exact copy appear
// in this exact route" (see tests/presentation-integrity.test.ts) — there
// is no component-rendering harness to assert on rendered DOM text instead.
// ---------------------------------------------------------------------------

test("Hero lede carries the ABAV closure round's exact client-supplied text", () => {
  const home = source("src/routes/index.tsx");
  // Home polish microfix removed the em dash from this exact sentence
  // ("...visão de futuro — e com os sócios..." -> "...visão de futuro, e
  // com os sócios...") — a single, explicitly scoped punctuation fix, not
  // a site-wide audit. See tests/home-polish-microfix.test.ts.
  assert.match(
    home,
    /lede="Uma agência completa, com DNA jornalístico, inteligência estratégica e visão de futuro, e com os sócios envolvidos de perto em cada projeto\."/,
  );
  assert.doesNotMatch(
    home,
    /visão de futuro — e com os sócios envolvidos de perto em cada projeto/,
  );
  assert.doesNotMatch(home, /comunicação — DNA jornalístico/);
  assert.doesNotMatch(
    home,
    /Uma agência completa de comunicação, DNA jornalístico, inteligência de comunicação e visão de marca/,
  );
});

// ---------------------------------------------------------------------------
// ABAV client-feedback round — the old Redação/Agência Hero conceit and its
// specific two-word sweep/inversion physics are gone; see HeroCover.tsx's
// own comment for the full rationale. Replaced by a literal, exact
// implementation of Marcel's and Marta's opening statements.
// ---------------------------------------------------------------------------

test("HeroCover no longer offers the retired primary/bridge/secondary word-crossing API", () => {
  const component = source("src/components/editorial/HeroCover.tsx");
  assert.doesNotMatch(component, /primary:\s*string/);
  assert.doesNotMatch(component, /secondary:\s*string/);
  assert.doesNotMatch(component, /bridge\??:\s*string/);
  assert.match(component, /headline: string/);
  assert.match(component, /supportingStatement\?: string/);
});

test("Home opens with Marcel's principal headline and the ABAV closure round's supportingStatement, not the old Redação/Agência framing", () => {
  const home = source("src/routes/index.tsx");
  assert.match(home, /headline="Comunicação que gera visibilidade, reputação e negócios\."/);
  assert.match(
    home,
    /supportingStatement="Transformamos informação, conteúdo e relacionamento em grandes resultados para marcas, empresas e instituições\."/,
  );
  assert.doesNotMatch(home, /primary="Redação"/);
  assert.doesNotMatch(home, /secondary="Agência"/);
  assert.doesNotMatch(home, /Redação antes de Agência/);
});

test("CapabilityStrip's Home lead no longer duplicates the Profundidade chapter's required client phrase verbatim", () => {
  const home = source("src/routes/index.tsx");
  assert.doesNotMatch(
    home,
    /lead="O que a MM faz, da estratégia de marca à execução no dia a dia\."/,
  );
  assert.doesNotMatch(home, /O que a MM faz — da estratégia/);
});

test("Footer institutional copy is the positioning statement provided for the polish round", () => {
  // Polish round (Marcel): the Footer's positioning copy was explicitly
  // replaced — this now documents the current, intentional text rather
  // than the superseded "raiz jornalística" line.
  const footer = source("src/components/layout/Footer.tsx");
  assert.match(footer, /Comunicação que gera visibilidade, reputação e negócios\./);
  assert.doesNotMatch(footer, /raiz jornalística/);
});

test("historical/trajectory marquee label never reads as a current-client showcase", () => {
  const home = source("src/routes/index.tsx");
  // Home has two LogoMarquee calls (media mentions + trajectory brands) —
  // match the specific literal label text, not just any <LogoMarquee>.
  assert.match(home, /label="Marcas na trajetória da MM Editorial"/);
  assert.doesNotMatch(home, /Marcas que fizeram parte da história da MM/);
});

// ---------------------------------------------------------------------------
// Presentation/dev-only visual closure elements — gate wiring and absence
// from the final-production branch.
// ---------------------------------------------------------------------------

test("Home gates metrics-preview visibility on the dev/presentation/staging criterion (image placeholders are gone — see tests/home-abav-microfix.test.ts)", () => {
  const home = source("src/routes/index.tsx");
  assert.match(
    home,
    /const showPresentationPreview =\s*\n\s*import\.meta\.env\.DEV \|\|\s*\n\s*import\.meta\.env\.VITE_PRESENTATION_MODE === "true" \|\|\s*\n\s*import\.meta\.env\.VITE_STAGING_MODE === "true";/,
  );
  // ABAV Home microfix: the Hero and Novos capítulos placeholders that used
  // to be gated by showPresentationPreview were replaced by real
  // client-supplied photographs, visible unconditionally — no
  // EditorialImagePlaceholder call site remains on Home at all.
  assert.doesNotMatch(home, /EditorialImagePlaceholder/);
  // Metrics: real metrics branch always wins; the preview branch is gated
  // directly on showPresentationPreview (a plain, build-time-foldable
  // boolean) rather than through the imported shouldShowMetricsPreview
  // call — an opaque cross-module call defeats production dead-code
  // elimination, which this exact wiring is what makes disappear from a
  // real `npm run build` output (verified against .output/public, not
  // assumed — see the comment at this call site in index.tsx itself).
  assert.match(home, /siteMetrics\.length > 0 \? \(\s*\n\s*<MetricsStrip/);
  assert.match(home, /\) : showPresentationPreview \? \(\s*\n/);
  assert.doesNotMatch(home, /\? shouldShowMetricsPreview\(/);
});

test("quem-somos's review-visuals gate includes staging (not just dev/presentation), stays a body-scoped constant, and gates both placeholder families", () => {
  const page = source("src/routes/quem-somos.tsx");
  // One shared boolean gates BOTH placeholder families on this page: the
  // five narrative FramedImage placeholders (sections 01-05) and the
  // three named people placeholders below "Quem está por trás da MM".
  // VITE_STAGING_MODE is an existing, already-used env convention (see
  // buildPageMeta's own `staging` call just above in this same file), not
  // a newly invented variable. Kept inside the component body (not module
  // scope), same dead-code-elimination reasoning index.tsx's identically
  // shaped constant documents.
  assert.match(
    page,
    /const showReviewVisuals =\s*\n\s*import\.meta\.env\.DEV \|\|\s*\n\s*import\.meta\.env\.VITE_PRESENTATION_MODE === "true" \|\|\s*\n\s*import\.meta\.env\.VITE_STAGING_MODE === "true";/,
  );
  assert.match(page, /showReviewVisuals \? "aside" : "wide"/);
  assert.doesNotMatch(page, /showReviewPlaceholders/);
});

test("quem-somos renders exactly three named review-placeholder people, only when there are no real people AND showReviewVisuals is on", () => {
  const page = source("src/routes/quem-somos.tsx");
  const placeholders = page.slice(page.indexOf("const REVIEW_PEOPLE_PLACEHOLDERS"));
  // Exactly the three people named by the task, no surnames/titles invented.
  assert.match(placeholders, /name: "Marta"/);
  assert.match(placeholders, /name: "Mauro"/);
  assert.match(placeholders, /name: "Marcel Vincenti"/);
  assert.equal(placeholders.match(/name: "/g)?.length, 3);
  // Function/area explicitly pending — never an invented role.
  assert.match(page, /Área em confirmação/);
  assert.doesNotMatch(page, /Sócia|Sócio|Diretor|Diretora|CEO|Founder/);
  // Portrait imagery is explicitly labeled as a review placeholder, reusing
  // the same FramedImage/EditorialImagePlaceholder device as the narrative
  // images — never a fabricated photo.
  assert.match(page, /label="Retrato em curadoria"/);
  // Inside the people section, real people always win; the placeholder
  // grid is the only alternative (the outer section-level gate below
  // already guarantees showReviewVisuals is true whenever this branch is
  // reached with zero real people — see the next test).
  assert.match(
    page,
    /people\.length > 0 \? \(\s*<div className="mt-12 md:mt-16">\s*<PeopleGrid people=\{people\} \/>\s*<\/div>\s*\) : \(\s*<div className="mt-12 md:mt-16">\s*<PeoplePlaceholderGrid \/>\s*<\/div>\s*\)/,
  );
});

test("quem-somos omits the entire 'Quem está por trás da MM' people section (heading included) when there are no real people and review visuals are off", () => {
  const page = source("src/routes/quem-somos.tsx");
  // The section-level gate is `people.length > 0 || showReviewVisuals` —
  // reached as `false` only in final production with zero real people,
  // and in that exact case nothing renders: no heading, no empty
  // vertical space, not just an empty placeholder grid.
  assert.match(
    page,
    /\{people\.length > 0 \|\| showReviewVisuals \? \(\s*<section aria-labelledby="quem-por-tras-title"/,
  );
  const peopleSectionGate = page.slice(
    page.indexOf("{people.length > 0 || showReviewVisuals ? ("),
    page.indexOf('<section className="bg-brand py-20'),
  );
  // The gated block's own closing must be `) : null}`, not a fallback
  // that still renders a heading or container.
  assert.match(peopleSectionGate, /\) : null\}/);
});

test("quem-somos's real people grid still renders regardless of showReviewVisuals when real people exist", () => {
  const page = source("src/routes/quem-somos.tsx");
  // The section-level gate is an OR: real people alone (with review
  // visuals off) must still satisfy it and render PeopleGrid.
  assert.match(page, /\{people\.length > 0 \|\| showReviewVisuals \? \(/);
  assert.doesNotMatch(page, /people\.length > 0 && showReviewVisuals/);
});

test("quem-somos keeps the narrative documentary-image placeholders (sections 01-05) entirely separate from the people-portrait placeholders", () => {
  const page = source("src/routes/quem-somos.tsx");
  // Five distinct narrative image labels, one per chapter, from the task's
  // own suggested list — never the people placeholder's "Retrato em
  // curadoria" label, and never a fabricated caption/date/location: the
  // shared `note` is always the same pending-status text.
  for (const label of [
    "Arquivo / origem",
    "Bastidores editoriais",
    "Trabalho em equipe",
    "Repertório / campo",
    "Trajetória",
  ]) {
    assert.match(page, new RegExp(`label="${label.replace(/[/]/g, "\\/")}"`));
  }
  assert.equal((page.match(/note="Imagem em curadoria"/g) ?? []).length, 5);
  assert.doesNotMatch(page, /label="Retrato em curadoria"[\s\S]{0,40}note=/);
  // Different intended aspect ratios are actually used, not one repeating
  // tile size for every chapter.
  assert.match(page, /aspect="portrait"/);
  assert.match(page, /aspect="landscape"/);
  assert.match(page, /aspect="square"/);
});

test('all five narrative chapters fall back to text-only width="wide" with no aside when showReviewVisuals is off, never an empty aside composition', () => {
  const page = source("src/routes/quem-somos.tsx");
  // Every chapter's width is the same conditional expression — none of
  // them hardcode "aside" unconditionally anymore.
  assert.equal((page.match(/width=\{showReviewVisuals \? "aside" : "wide"\}/g) ?? []).length, 5);
  assert.doesNotMatch(page, /width="aside"/);
  // Every chapter's aside is itself conditioned on showReviewVisuals, with
  // an explicit `undefined` fallback (never a truthy empty composition)
  // when review visuals are off.
  assert.equal(
    (page.match(/showReviewVisuals \? \(\s*\n\s*(?:\/\/[^\n]*\n\s*)*<FramedImage/g) ?? []).length,
    5,
  );
  assert.equal((page.match(/\) : undefined\s*\n\s*\}/g) ?? []).length, 5);
});

test("quem-somos alternates the documentary image's side per chapter via NarrativeSection's asideSide, never on mobile/tablet", () => {
  const page = source("src/routes/quem-somos.tsx");
  // 02 and 04 explicitly invert to image-left; 01/03/05 keep the default
  // (image-right, no asideSide prop needed since "end" is the default).
  const chapter02 = page.slice(page.indexOf('label="Como pensamos'), page.indexOf('index="03"'));
  const chapter04 = page.slice(
    page.indexOf('label="Repertório que atravessa setores"'),
    page.indexOf('index="05"'),
  );
  assert.match(chapter02, /asideSide="start"/);
  assert.match(chapter04, /asideSide="start"/);
  const chapter01 = page.slice(
    page.indexOf('label="Origem"'),
    page.indexOf('label="Como pensamos'),
  );
  const chapter03 = page.slice(
    page.indexOf('label="Como trabalhamos"'),
    page.indexOf('index="04"'),
  );
  assert.doesNotMatch(chapter01, /asideSide/);
  assert.doesNotMatch(chapter03, /asideSide/);
});

test("NarrativeSection's asideSide reorders the aside from lg upward only, defaults to unchanged behavior, and the marker itself never receives an explicit order", () => {
  const component = source("src/components/editorial/NarrativeSection.tsx");
  assert.match(component, /asideSide = "end"/);
  assert.match(component, /asideSide === "start" && "lg:order-first"/);
  // Real, confirmed-in-browser behavior (see NarrativeSection's own
  // asideSide doc comment): below `lg`, DOM order always wins — marker →
  // body → aside, regardless of asideSide. At `lg` with asideSide="start",
  // the aside becomes the grid's first visual item (`order-first`, i.e.
  // a very negative order) while the marker keeps its default `order: 0`
  // — so the marker is no longer visually first in that case; the visual
  // order becomes aside → marker → body, not marker-stays-first. The
  // marker column itself never receives an order/reorder utility (it has
  // none to lose) — only the *aside*'s order is ever touched by this prop.
  const markerBlock = component.slice(
    component.indexOf('<div className="col-span-4 md:col-span-2 lg:col-span-2">'),
    component.indexOf("<Reveal className={cn(bodyWidth[width]"),
  );
  assert.doesNotMatch(markerBlock, /\border\b/);
});

test("quem-somos's real people grid (after the narrative) renders portrait-first, degrades gracefully without a portrait, and reuses getPeople's data untouched", () => {
  const page = source("src/routes/quem-somos.tsx");
  const peopleGrid = page.slice(
    page.indexOf("function PeopleGrid"),
    page.indexOf("function PeoplePlaceholderGrid") > -1
      ? page.indexOf("const REVIEW_PEOPLE_PLACEHOLDERS")
      : undefined,
  );
  // Portrait rendering itself is extracted into PersonPortrait (the compact
  // "álbum de figurinhas" square + offset orange plate), called from
  // PeopleGrid with the exact portrait object off the Person prop — never a
  // second data source.
  // Graceful fallback lives in the ternary itself — no portrait, no image,
  // no broken/placeholder src, just the false branch (null).
  // Content round (Mirela/Sérgio/Marco Antônio): PersonPortrait now also
  // accepts an optional per-person objectPosition crop override (reused,
  // unchanged mechanism — see PORTRAIT_OBJECT_POSITION), so the call site
  // is no longer a single-line ternary; assert on the still-true shape
  // instead of the old exact-line regex.
  assert.match(peopleGrid, /person\.portrait \? \(\s*<PersonPortrait/);
  assert.match(peopleGrid, /portrait=\{person\.portrait\}/);
  assert.match(peopleGrid, /\) : null/);
  assert.match(peopleGrid, /function PersonPortrait\(/);
  const personPortrait = peopleGrid.slice(peopleGrid.indexOf("function PersonPortrait"));
  assert.match(personPortrait, /src=\{portrait\.src\}/);
  assert.match(personPortrait, /alt=\{portrait\.alt\}/);
  // Portrait comes before name/role in this dedicated section — the
  // reversed order the task asked for (image first, name, then area).
  assert.match(
    peopleGrid,
    /person\.portrait \? \([\s\S]*?<PersonPortrait[\s\S]*?<h3[\s\S]*?\{person\.name\}[\s\S]*?\{person\.role\}/,
  );
  // No second data source: same getPeople()-derived people prop, no new
  // fetch/import of person data anywhere in this function.
  assert.doesNotMatch(peopleGrid, /getPeople\(/);
});

test("quem-somos's final CTA reuses the canonical headerConversionCta WhatsApp config (label and destination) rather than hardcoding a new one", () => {
  const page = source("src/routes/quem-somos.tsx");
  const cta = page.slice(page.indexOf('<section className="bg-brand py-20'));
  // Final polish (Marcel): destination switched from the Home in-page
  // anchor (contactCta/#contato) to the canonical WhatsApp source already
  // used by the Header CTA — never a second hardcoded contact value.
  assert.match(cta, /href=\{headerConversionCta\.href\}/);
  assert.match(cta, /\{headerConversionCta\.label\}/);
  assert.doesNotMatch(cta, /contactCta/);
  assert.match(cta, /target="_blank"/);
  assert.match(cta, /rel="noopener noreferrer"/);
  // The suggested headline is real copy (not config-sourced), fine to be
  // literal — but the label/destination must never be duplicated/hardcoded.
  // Contact follow-up (Marcel): headline now matches the Home Contact
  // section's own commercial message, with its supporting sentence
  // rendered as a real visible body paragraph between headline and CTA.
  assert.match(cta, /O próximo grande projeto da sua marca começa aqui\./);
  assert.match(
    cta,
    /Nossa equipe está pronta para entender seus objetivos e trabalhar para\s*\n?\s*alcançá-los\./,
  );
  assert.doesNotMatch(cta, /mailto:/);
  assert.doesNotMatch(cta, /"Fale com a MM"/);
  // Large solid orange field, not a small inline link — the whole section
  // is the CTA's visual field, reusing the same bg-brand/on-accent pair
  // MetricsStrip/CapabilityStrip already validated for contrast.
  assert.match(cta, /bg-brand py-20 md:py-28/);
  assert.match(cta, /text-\[color:var\(--brand-on-accent\)\]/);
});

test("quem-somos's <main> no longer carries obsolete bottom padding now that the orange CTA is the final section", () => {
  const page = source("src/routes/quem-somos.tsx");
  // Top padding is preserved; the old pb-24/md:pb-32 bottom padding (which
  // used to separate the tiny text-link CTA from the footer) is gone —
  // the full-bleed orange CTA section now closes the page directly
  // against the footer, with no obsolete white gap.
  assert.match(page, /<main className="pt-16 md:pt-20">/);
  assert.doesNotMatch(page, /pb-24/);
  assert.doesNotMatch(page, /md:pb-32/);
});

test("Home's proximity statement renders as two separate emphasis lines, not one <br/>-joined paragraph", () => {
  const component = source("src/components/editorial/PeopleHistoryMovement.tsx");
  // The old single-paragraph, <br/>-joined rendering must be gone...
  assert.doesNotMatch(component, /\{proximityLines\[0\]\}\s*<br\s*\/>\s*\{proximityLines\[1\]\}/);
  // ...replaced by iterating both lines into their own emphasized block.
  assert.match(component, /proximityLines\.map/);
});

test("Home's team placeholder sits beside the proximity statement on desktop, not in a full-width row below it", () => {
  const component = source("src/components/editorial/PeopleHistoryMovement.tsx");
  // Statement and placeholder live in the same editorial-grid as sibling
  // columns (not the statement's grid followed by a separate full-width
  // grid further down the markup) — the placeholder's column starts
  // partway across the 12-column grid at lg, leaving room beside it for
  // the statement rather than stacking under it.
  assert.match(component, /lg:col-start-8/);
  assert.doesNotMatch(component, /lg:col-span-5"\s*>\s*\{placeholder\}/);
});

test("Home's presentation placeholder begins alongside the opening institutional statement, not only the later proximity block", () => {
  const component = source("src/components/editorial/PeopleHistoryMovement.tsx");
  // Visual QA found the placeholder starting too low: originStatement and
  // proximityLines used to live in two separate `.shell` blocks, with the
  // placeholder only entering beside the second. Proving they're now in
  // the same shell (no new "shell" boundary between the opening statement
  // and the placeholder reference) is direct evidence the image begins
  // with the chapter's opening, not a late-arriving addition beside
  // proximity alone.
  const openingToPlaceholder = component.slice(
    component.indexOf("{originStatement}"),
    component.indexOf("{placeholder}"),
  );
  assert.doesNotMatch(openingToPlaceholder, /className="shell"/);
  // The placeholder branch is keyed on showPlaceholder (people-empty AND a
  // placeholder was actually supplied) — the real-people path is untouched
  // and keeps rendering PeopleRail full-width, independently of this.
  assert.match(
    component,
    /const showPlaceholder = people\.length === 0 && Boolean\(placeholder\);/,
  );
});

test("EditorialImagePlaceholder never ships a crude wireframe label and keeps decoration out of the a11y tree", () => {
  const component = source("src/components/editorial/EditorialImagePlaceholder.tsx");
  assert.doesNotMatch(component, /AQUI VAI UMA IMAGEM/i);
  assert.doesNotMatch(component, /placeholder\.(jpg|png|svg)/i);
  // Decorative rule/corners are aria-hidden; the label/note are plain,
  // unhidden text nodes — the accessible name, not a duplicate of it.
  // Matches the JSX attribute on a <span>, not this file's own prose
  // explaining the choice (which also says "aria-hidden" in passing).
  assert.equal(component.match(/<span\s[^>]*aria-hidden/g)?.length, 5);
  // Post-ABAV review microfix: the label's accent color is tone-aware for
  // the decorative rule/corners only (brand/orange vs. terracotta — see the
  // component's own `tone` prop); the real, readable label text always
  // uses the AA-safe --brand-accent, on both tones, because terracotta text
  // on bg-muted falls below AA contrast (documented in styles.css). This
  // must never regress back to `text-terracotta` on the label itself.
  assert.match(component, /<p className="meta text-brand-accent">\{label\}<\/p>/);
  assert.doesNotMatch(component, /text-terracotta/);
  assert.match(component, /tone = "brand"/);
});

test("no new component hardcodes a fresh brand-orange hex value outside the existing token", () => {
  for (const path of [
    "src/components/editorial/EditorialImagePlaceholder.tsx",
    "src/components/editorial/MetricsPreview.tsx",
    "src/components/editorial/CapabilityStrip.tsx",
  ]) {
    assert.doesNotMatch(source(path), /#ff8300/i);
  }
});

// ---------------------------------------------------------------------------
// CapabilityStrip — orange field treatment (supersedes the prior light-field
// design; see the component's own comment for the full rationale).
// ---------------------------------------------------------------------------

test("CapabilityStrip is a solid orange field using only existing brand tokens, with on-accent text for contrast", () => {
  const component = source("src/components/editorial/CapabilityStrip.tsx");
  assert.match(component, /bg-brand/);
  // All visible text over the orange field uses the fixed, theme-stable
  // on-accent token (~8.5:1 contrast against #ff8300, validated in the
  // component's own comment) — never `text-foreground`/`text-brand-accent`,
  // which either flip with theme or aren't contrast-safe against a vivid,
  // theme-independent orange field.
  assert.equal(
    (component.match(/text-\[color:var\(--brand-on-accent\)\]/g) ?? []).length >= 2,
    true,
  );
  assert.doesNotMatch(component, /text-foreground/);
  // The old light-field framing (a black rule around a light section) was
  // deliberately dropped, not carried over blindly — the color field
  // itself is now the section break, same principle as MetricsStrip.
  assert.doesNotMatch(component, /border-y-2 border-foreground/);
  // Hover/focus state was revisited for an orange base too: the old
  // "orange chip on a light field" doesn't work once the field itself is
  // already orange, so it inverts to a solid on-accent chip with orange
  // text instead of another orange fill.
  assert.match(component, /hover:bg-\[color:var\(--brand-on-accent\)\] hover:text-brand/);
});

// ---------------------------------------------------------------------------
// EditorialStream — capped at 3 stories, no four-story/two-pair mode left.
// ---------------------------------------------------------------------------

test("EditorialStream never renders more than 3 stories and drops the old four-story mode entirely", () => {
  const component = source("src/components/editorial/EditorialStream.tsx");
  assert.match(component, /items\.slice\(0, 3\)/);
  assert.doesNotMatch(component, /items\.slice\(0, 4\)/);
  assert.doesNotMatch(component, /\bduas duplas\b/);
});

test("EditorialStream keeps distinct 1/2/3-story layouts: trio columns, balanced pair, restrained single", () => {
  const component = source("src/components/editorial/EditorialStream.tsx");
  assert.match(component, /isTrio \? "lg:grid-cols-3"/);
  // Two stories: a balanced pair (stories.length === 2), not the old
  // "more than one" condition that used to also fire for the removed
  // four-story case.
  assert.match(component, /stories\.length === 2 && "md:grid-cols-2"/);
  assert.doesNotMatch(component, /stories\.length > 1 &&/);
  // A single story is restrained (constrained width), not an
  // unnecessarily gigantic full-grid billboard.
  assert.match(component, /const isSingle = stories\.length === 1;/);
  assert.match(component, /isSingle \? "max-w-2xl" : ""/);
});

// ---------------------------------------------------------------------------
// "Home Commercial Closure" — metrics preview/strip typography, Header
// conversion CTA, the stuck-underline fix, and the trajectory logo audit.
// ---------------------------------------------------------------------------

test("MetricsPreview's pending value and category labels use stronger, display-scale typography matching the final MetricsStrip hierarchy", () => {
  const preview = source("src/components/editorial/MetricsPreview.tsx");
  const strip = source("src/components/editorial/MetricsStrip.tsx");
  // Only the actual JSX, not the doc comments explaining the old-vs-new
  // sizes (which legitimately mention the old class in prose).
  const previewJsx = preview.slice(preview.indexOf("export function MetricsPreview"));
  const stripJsx = strip.slice(strip.indexOf("export function MetricsStrip"));
  // Section label: text-[0.6875rem] -> text-xs, in both files.
  assert.doesNotMatch(previewJsx, /text-\[0\.6875rem\]/);
  assert.doesNotMatch(stripJsx, /text-\[0\.6875rem\]/);
  assert.match(previewJsx, /font-meta text-xs uppercase tracking-\[0\.14em\]/);
  assert.match(stripJsx, /font-meta text-xs uppercase tracking-\[0\.14em\]/);
  // Pending value reads at display scale, not a tiny text-sm caption —
  // and deliberately NOT MetricCounter's own even-larger clamp (sized for
  // 1-4 digit numbers, not an 18-character phrase).
  assert.match(previewJsx, /display-md text-\[color:var\(--brand-on-accent\)\]/);
  // Category/metric labels: one real step up (text-sm), same tracking, in
  // both files — preview and real component represent the same hierarchy.
  assert.match(previewJsx, /mt-3 font-meta text-sm uppercase tracking-\[0\.08em\]/);
  assert.match(stripJsx, /mt-3 font-meta text-sm uppercase tracking-\[0\.08em\]/);
  // The numeric value's desktop/ceiling scale is untouched (6vw/4.5rem —
  // it was already the strongest element); only its mobile floor was
  // trimmed later (2.5rem -> 1.875rem) so the widest value ("+ de
  // 10.000") still fits one line on a narrow phone without wrapping.
  assert.match(stripJsx, /text-\[clamp\(1\.875rem,6vw,4\.5rem\)\] font-bold/);
});

test("Header conversion CTA opens the official configured WhatsApp, not an in-page anchor, on desktop and mobile", () => {
  const site = source("src/config/site.ts");
  const header = source("src/components/layout/Header.tsx");
  // Contact follow-up (Marcel): destination switched from email to the
  // official WhatsApp — single source, still the same `contacts` array
  // ContactLinks already reads, never a second hardcoded wa.me/number
  // string anywhere.
  assert.match(
    site,
    /headerConversionCta = \{\s*\n\s*label: "Fale com a MM Editorial",\s*\n\s*href: siteConfig\.contacts\.find/,
  );
  assert.match(site, /contact\.label === "WhatsApp"/);
  assert.doesNotMatch(header, /wa\.me/);
  assert.equal(
    (source("src/config/site.ts").match(/https:\/\/wa\.me\/5511993693707/g) ?? []).length,
    1,
  );
  // Header imports and uses headerConversionCta (both desktop and mobile
  // drawer), and no longer routes its own CTA through contactCta (the
  // in-page anchor — /quem-somos keeps using that one, untouched).
  assert.match(header, /headerConversionCta/);
  // Two CTA instances (desktop + mobile drawer), each referencing
  // headerConversionCta.href twice: once in its own-hide guard, once as
  // the actual href attribute.
  assert.equal((header.match(/headerConversionCta\.href/g) ?? []).length, 4);
  assert.equal((header.match(/href=\{headerConversionCta\.href\}/g) ?? []).length, 2);
  assert.doesNotMatch(header, /to=\{contactCta\.to\}/);
  // External destination now — both instances open in a new tab with the
  // safe rel attribute. A third external link (the header Instagram icon,
  // a later follow-up round) shares the same safe-external-link discipline
  // — see the dedicated Instagram test below.
  assert.equal((header.match(/target="_blank"/g) ?? []).length, 3);
  assert.equal((header.match(/rel="noopener noreferrer"/g) ?? []).length, 3);
  // Home Contact section itself is untouched — still id="contato" wired
  // from index.tsx (not part of this file, spot-checked in the Home test
  // above), this just proves Header stopped depending on contactCta.
});

test("Header: Instagram icon link — client request, reuses the official siteConfig.socials URL, visible on every breakpoint, with a real accessible name beyond the icon alone", () => {
  const header = source("src/components/layout/Header.tsx");
  const site = source("src/config/site.ts");
  // Same official URL already used by Home's contact-chapter SocialLinks —
  // never a second/invented Instagram URL.
  assert.match(
    site,
    /\{ label: "Instagram", href: "https:\/\/www\.instagram\.com\/mmeditorial\/" \}/,
  );
  assert.match(header, /siteConfig\.socials\.find\(\(social\) => social\.label === "Instagram"\)/);
  // Icon-only, same lucide-react Instagram glyph SocialLinks already uses —
  // no new dependency, no inline SVG.
  assert.match(header, /import \{ Instagram, Menu \} from "lucide-react";/);
  assert.match(header, /<Instagram aria-hidden className="size-5" \/>/);
  // Accessible name never depends on the icon alone (client/accessibility
  // criterion): a real textual aria-label names the network by name.
  assert.match(header, /aria-label="Instagram da MM Editorial \(abre em nova aba\)"/);
  // Absent entirely if not configured — same discipline as ContactLinks —
  // and never gated behind a `lg:`/`md:` breakpoint class, so it works on
  // both desktop and mobile identically.
  assert.match(header, /\{instagram \? \(/);
  const linkStart = header.indexOf("{instagram ? (");
  const link = header.slice(linkStart, header.indexOf(") : null}", linkStart));
  assert.doesNotMatch(link, /\blg:hidden\b|\bmd:hidden\b|\bhidden lg:|\bhidden md:/);
  assert.match(link, /target="_blank"/);
  assert.match(link, /rel="noopener noreferrer"/);
});

test("Header CTA's stuck-underline bug is fixed with a scoped variant, never a global thread-hover-row change", () => {
  const header = source("src/components/layout/Header.tsx");
  const style = source("src/styles.css");
  // Header's desktop CTA uses the new scoped class...
  assert.match(header, /thread-hover-row-cta/);
  // ...and no longer the global one (which every other consumer keeps).
  assert.doesNotMatch(header, /className="group thread-hover-row hidden/);

  // The global utility is untouched: still :focus-within, still backing
  // every one of its other 5 real consumers.
  const globalUtility = style.slice(
    style.indexOf("@utility thread-hover-row {"),
    style.indexOf("@utility thread-hover-row {") + 400,
  );
  assert.match(globalUtility, /:focus-within::after/);
  for (const path of [
    "src/components/editorial/EditorialStream.tsx",
    "src/components/editorial/HomeCommercialProof.tsx",
    "src/public-editorial/ArticlePage.tsx",
    "src/public-cases/CasePage.tsx",
    "src/public-organizations/OrganizationPage.tsx",
  ]) {
    assert.match(source(path), /className="thread-hover-row /);
  }

  // The new scoped variant swaps :focus-within for :focus-visible — a
  // mouse click's resulting focus never matches :focus-visible, so the
  // underline can't get stuck after a click; Tab focus still triggers it.
  const ctaUtility = style.slice(
    style.indexOf("@utility thread-hover-row-cta {"),
    style.indexOf("@utility thread-hover-row-cta {") + 400,
  );
  assert.match(ctaUtility, /:focus-visible::after/);
  assert.doesNotMatch(ctaUtility, /:focus-within/);

  // The global keyboard-focus outline rule (unrelated mechanism) is
  // untouched by any of this.
  assert.match(style, /:focus-visible \{\s*\n\s*outline: 2px solid var\(--brand-ink\);/);
});

test("Trajectory logo audit: existing eight brands remain, and Iveco is reintroduced per the ABAV Home closure round (supersedes the prior exclusion)", () => {
  const full = source("src/cms/mock/historical-brands.ts");
  // Only the actual array entries, not the audit-trail doc comment above
  // it (which legitimately names excluded/duplicate assets and quotes
  // `isPresentationContent: true` in prose).
  const data = full.slice(full.indexOf("export const mockHistoricalBrands"));
  for (const name of ["TRW", "Foton", "Librelato", "Becomex"]) {
    assert.match(data, new RegExp(`name: "${name}"`));
  }
  // ZF Home polish round: "ZF" (this historical entry) and "Grupo ZF" (the
  // real current-client Organization, see routes/index.tsx's dedup) are
  // the same brand under diverging names, so this entry appeared as a
  // duplicate logo in the trajectory marquee. Fixed at the narrowest
  // layer — this now-redundant historical entry is removed, not a fuzzy
  // dedup algorithm — so no array entry named exactly "ZF" remains.
  assert.doesNotMatch(data, /id: "brand-zf"/);
  assert.doesNotMatch(data, /name: "ZF"/);
  assert.match(full, /SUPERADA/);
  for (const [name, alt] of [
    ["FPT", "FPT Powertrain Technologies"],
    ["MA8", "MA8 Management Consulting Group"],
    ["SVD", "Grupo SVD"],
    ["TE Connectivity", "TE Connectivity"],
  ]) {
    assert.match(data, new RegExp(`name: "${name}"`));
    assert.match(data, new RegExp(`alt: "${alt}"`));
  }
  // ABAV Home closure round: Marcel explicitly requested Iveco back into
  // the trajectory strip — this supersedes the prior "Iveco stays
  // excluded" decision (see PENDING_CONTENT.md §9). It reuses the existing
  // `cl_iveco_01.jpg` asset unchanged, never a redrawn/recropped version.
  assert.match(data, /name: "Iveco"/i);
  assert.match(data, /logos\/cl_iveco_01\.jpg/);
  // Toyota/Grupo Malabar/UOL landed later, once their real assets arrived
  // in the repo ("NEW LOGOS" commit) — 9 -> 12 entries. Grupo ZF/ACAV
  // landed after that (Marcel-supplied assets) — 12 -> 14. Client decision
  // (Mauro): 25 brands from the "Galeria de clientes atendidos"
  // presentation slide were added — 14 -> 39 (see the dedicated trajectory
  // expansion test below for full coverage of that batch). Hotel Don Raúl
  // and Horizonte Turismo (real client-provided assets) landed after that
  // — 39 -> 41.
  assert.equal((data.match(/id: "brand-/g) ?? []).length, 41);
  for (const name of ["Toyota", "Grupo Malabar", "UOL", "Grupo ZF", "ACAV"]) {
    assert.match(data, new RegExp(`name: "${name}"`));
  }
  // Every entry keeps the same presentation-only gate as before — neither
  // Iveco's reintroduction nor any of the later-added brands loosened
  // isSampleContent/publicationApproved.
  assert.equal((data.match(/isPresentationContent: true/g) ?? []).length, 41);
  assert.doesNotMatch(data, /isSampleContent: true/);
  assert.doesNotMatch(data, /publicationApproved: true/);
});

test("Hotel Don Raúl and Horizonte Turismo: real client-provided brands added to the trajectory marquee with correct real assets/dimensions, no special emphasis", () => {
  const full = source("src/cms/mock/historical-brands.ts");
  const data = full.slice(full.indexOf("export const mockHistoricalBrands"));

  assert.equal((data.match(/id: "brand-hotel-don-raul"/g) ?? []).length, 1);
  assert.equal((data.match(/name: "Hotel Don Raúl"/g) ?? []).length, 1);
  assert.match(data, /src: "\/logos\/FAV-HDonRaul\.png"/);
  const donRaulEntry = data.slice(data.indexOf('id: "brand-hotel-don-raul"'));
  assert.match(donRaulEntry.slice(0, donRaulEntry.indexOf("},")), /width: 512,\s*height: 512/);

  assert.equal((data.match(/id: "brand-horizonte-turismo"/g) ?? []).length, 1);
  assert.equal((data.match(/name: "Horizonte Turismo"/g) ?? []).length, 1);
  assert.match(data, /src: "\/logos\/horizonte-turismo\.png"/);
  const horizonteEntry = data.slice(data.indexOf('id: "brand-horizonte-turismo"'));
  assert.match(horizonteEntry.slice(0, horizonteEntry.indexOf("},")), /width: 736,\s*height: 164/);

  // Same trajectory-batch semantics as every other entry — not a current
  // client, no special emphasize treatment, no link.
  for (const id of ["brand-hotel-don-raul", "brand-horizonte-turismo"]) {
    const entry = data.slice(data.indexOf(`id: "${id}"`));
    const block = entry.slice(0, entry.indexOf("},") + 2);
    assert.match(block, /status: "published"/);
    assert.match(block, /publicationApproved: false/);
    assert.match(block, /isPresentationContent: true/);
    assert.doesNotMatch(block, /emphasize/);
    assert.doesNotMatch(block, /link:/);
  }
});

test("Newly normalized logo source files exist and are distinct from the excluded/ambiguous raw assets", () => {
  for (const path of [
    "public/logos/historical/fpt.png",
    "public/logos/historical/ma8.png",
    "public/logos/historical/svd.png",
    "public/logos/historical/te-connectivity.png",
  ]) {
    assert.doesNotThrow(() => readFileSync(new URL(`../${path}`, import.meta.url)));
  }
  // The raw committed source files remain untouched (never deleted) —
  // both the ones normalized above, the one directly reused as-is (Iveco,
  // per the ABAV Home closure round — see the audit test above), and the
  // plain duplicates of already-present brands that were never wired in.
  for (const path of [
    "public/logos/cl_ftp_01.jpg",
    "public/logos/cl_ma8_01.jpg",
    "public/logos/svd.png",
    "public/logos/download-e1593097564973.png",
    "public/logos/cl_iveco_01.jpg",
    "public/logos/Becomex-01-e1593097721657.png",
    "public/logos/FOTON-Monochrome-Logo-vertical.png",
    "public/logos/cl_trw_01.jpg",
    "public/logos/logo_librelato.png",
    "public/logos/zf_logo_ok.png",
  ]) {
    assert.doesNotThrow(() => readFileSync(new URL(`../${path}`, import.meta.url)));
  }
});
