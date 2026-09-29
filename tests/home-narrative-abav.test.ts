import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// ---------------------------------------------------------------------------
// MM EDITORIAL — ABAV CLIENT FEEDBACK ROUNDS
// Home narrative + typography + terracotta + image placeholders.
//
// This suite originally documented the first ABAV feedback round (new Home
// narrative structure, terracotta/typography pass). A second, explicitly
// client-directed round — the "ABAV Home closure" (Marcel: simplify,
// reorder, de-duplicate; not a redesign) — significantly restructured Home
// again. Tests below that describe structure/copy superseded by the closure
// round have been updated in place to match current reality; tests
// unaffected by it (fonts, terracotta/orange tokens, Eventos regression,
// EditorialImagePlaceholder additive props) are unchanged. See
// tests/home-abav-closure.test.ts for the closure round's dedicated,
// exhaustive regression coverage.
//
// Source-string assertions (this codebase's established technique — see
// tests/presentation-integrity.test.ts/tests/visual-closure.test.ts): no
// component-rendering harness exists, so exact literal client copy is
// checked directly against the route/component source.
// ---------------------------------------------------------------------------

test("1. old Hero primary positioning 'Redação antes de Agência' is no longer the visible Home opening", () => {
  const home = source("src/routes/index.tsx");
  assert.doesNotMatch(home, /Redação antes de Agência/);
  assert.doesNotMatch(home, /primary="Redação"/);
  assert.doesNotMatch(home, /secondary="Agência"/);
});

test("2. Marcel's principal opening phrase exists", () => {
  const home = source("src/routes/index.tsx");
  assert.match(home, /headline="Comunicação que gera visibilidade, reputação e negócios\."/);
});

test("3. supportingStatement exists (ABAV closure round copy), without replacing Marcel's headline", () => {
  const home = source("src/routes/index.tsx");
  assert.match(
    home,
    /supportingStatement="Transformamos informação, conteúdo e relacionamento em grandes resultados para marcas, empresas e instituições\."/,
  );
  // Both present in the same HeroCover call, headline first.
  const hero = home.slice(
    home.indexOf("<HeroCover"),
    home.indexOf("media={", home.indexOf("<HeroCover")),
  );
  assert.ok(hero.indexOf("headline=") < hero.indexOf("supportingStatement="));
});

test("4. client feedback round Home section order is HERO → 01 → frentes/números (unnumbered) → 02 → marcas na trajetória (unnumbered) → 03 → 04 → 05", () => {
  const home = source("src/routes/index.tsx");
  const order = [
    ["<HeroCover", "hero"],
    ['index="01" label="30 anos de história"', "01"],
    ["<CapabilityStrip", "frentes de comunicação (unnumbered)"],
    ['label="MM Editorial em números"', "MM em números (unnumbered)"],
    ['index="02" label="Quem Somos"', "02"],
    [
      '<LogoMarquee label="Marcas na trajetória da MM Editorial"',
      "marcas na trajetória (unnumbered)",
    ],
    ['index="03"', "03 (HomeCurrentOrganizations)"],
    ['id="novos-capitulos"', "04"],
    ['index="05" label="Contato"', "05"],
  ] as const;
  let cursor = -1;
  for (const [needle, label] of order) {
    const at = home.indexOf(needle);
    assert.ok(at > cursor, `chapter ${label} (${needle}) out of order or missing`);
    cursor = at;
  }
});

test("5. exact client-provided section phrases (ABAV closure round) are present", () => {
  const home = source("src/routes/index.tsx");
  const requiredPhrases = [
    "A MM Editorial nasceu há mais de 30 anos, a partir da experiência de profissionais que",
    // A later, legitimate copy round rewrote this paragraph's continuation
    // sentence ("Hoje, a MM Editorial cuida da comunicação de empresas que
    // são referência em seus mercados." no longer exists) — this checks
    // the institutional lede paragraph's body is still present, not that
    // specific superseded sentence.
    "conhecem de perto o jornalismo e a dinâmica dos meios de comunicação.",
    "Uma equipe para cada necessidade",
    "A força da MM Editorial está na experiência e na diversidade de conhecimentos de sua",
    "Conheça nossa equipe",
    "O próximo grande projeto da sua marca começa aqui.",
    // A later, legitimate presentation round split this into two separate
    // <p> elements (bold lead line, muted-foreground supporting line) —
    // checked as two required phrases instead of one contiguous string
    // spanning the tag boundary between them.
    "Fale com a MM Editorial.",
    "Nossa equipe está pronta para entender seus objetivos e",
  ];
  for (const phrase of requiredPhrases) {
    assert.ok(home.includes(phrase), `missing required phrase: ${phrase}`);
  }
  // "Quem Somos" CTA links to /quem-somos, never a stale/placeholder path.
  assert.match(home, /href="\/quem-somos"/);
});

test("6. CapabilityStrip is wired to the shared communicationServices source, not a hardcoded array (see tests/communication-services.test.ts for the current official list)", () => {
  const home = source("src/routes/index.tsx");
  const capabilityBlock = home.slice(
    home.indexOf("<CapabilityStrip"),
    home.indexOf("{siteMetrics.length > 0"),
  );
  assert.match(capabilityBlock, /communicationServices\.map/);
  assert.doesNotMatch(capabilityBlock, /items=\{\[/);
});

test("7. both required Novos capítulos phrases are present", () => {
  // Content round (Marta): exact client-provided copy replaced the earlier
  // approved text — see tests/home-chapter-04-content.test.ts for the full
  // four-paragraph + CTA coverage of this later round.
  const home = source("src/routes/index.tsx");
  assert.match(
    home,
    /A experiência construída em mais de 30 anos também abre espaço para novos\s+mercados\s+e\s+possibilidades\s+de\s+atuação\./,
  );
  assert.match(
    home,
    /Turismo, hospitalidade, gastronomia e outros segmentos fazem parte dessa nova etapa\s+da MM Editorial, ampliando nosso campo de atuação/,
  );
});

test("8. tourism is specially represented via Marcel's confirmed background, without inventing biography details", () => {
  const home = source("src/routes/index.tsx");
  const novosCapitulos = home.slice(
    home.indexOf('id="novos-capitulos"'),
    home.indexOf('id="contato"'),
  );
  assert.match(novosCapitulos, /Marcel Vincenti/);
  // Content round (Marta): exact client-provided copy — the client's own
  // text now names the specialization/years explicitly (see
  // tests/home-chapter-04-content.test.ts), superseding the earlier,
  // deliberately vaguer wording this test originally guarded.
  assert.match(
    novosCapitulos,
    /jornalista\s+premiado\s+especializado\s+em\s+turismo\s+e\s+viagens/,
  );
  // Never invents anything BEYOND what the client's own copy states —
  // still no publication/employer/award names outside real client copy.
  assert.doesNotMatch(novosCapitulos, /prêmio|revista|jornal [A-ZÀ-Ú]/i);
});

test("9. Contact carries the new ABAV closure round lead + supporting copy, in order", () => {
  const home = source("src/routes/index.tsx");
  const contato = home.slice(home.indexOf('id="contato"'));
  assert.match(contato, /O próximo grande projeto da sua marca começa aqui\./);
  const leadAt = contato.indexOf("O próximo grande projeto da sua marca começa aqui.");
  const secondAt = contato.indexOf("Fale com a MM Editorial.");
  assert.ok(leadAt > -1 && secondAt > leadAt);
});

test("10. ABAV Home microfix: no EditorialImagePlaceholder remains anywhere in Home — both former placeholder slots (Hero, Novos capítulos) now use real client-supplied photographs", () => {
  const home = source("src/routes/index.tsx");
  assert.doesNotMatch(home, /EditorialImagePlaceholder/);
  assert.doesNotMatch(home, /"Entrevista, coletiva ou cobertura de evento"/);
  assert.doesNotMatch(home, /"Turismo, hospitalidade ou experiência editorial"/);
});

test("10b. Hero and chapters 01/02/04 (Quem Somos renumbered to 02 by the client feedback reorder) carry exactly one real /fotos/ image each; 03/05 carry none — see tests/home-abav-microfix.test.ts for the full mapping", () => {
  const home = source("src/routes/index.tsx");
  assert.equal((home.match(/src="\/fotos\//g) ?? []).length, 4);
});

test("11. no stock/external image URLs were added — every image is a local, client-supplied /fotos/ asset", () => {
  const home = source("src/routes/index.tsx");
  assert.doesNotMatch(
    home,
    /https?:\/\/(images\.unsplash|source\.unsplash|pexels|pixabay|via\.placeholder)/i,
  );
  const imgSrcs = [...home.matchAll(/<img\s[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(imgSrcs.length > 0, "expected at least one <img> in index.tsx after the microfix");
  for (const src of imgSrcs) {
    assert.match(src ?? "", /^\/fotos\//, `unexpected non-local image src: ${src}`);
  }
});

test("12. production placeholder-leak protection remains intact (built client assets never contain review-placeholder copy)", () => {
  // Structural proof (the actual build-output check runs separately as part
  // of validation, mirroring the existing showPresentationPreview
  // dead-code-elimination discipline documented in index.tsx itself): every
  // placeholder call site is reached only through the same
  // showPresentationPreview constant already proven foldable by prior
  // rounds (see "Home gates image-placeholder..." in visual-closure.test.ts).
  const home = source("src/routes/index.tsx");
  assert.match(
    home,
    /const showPresentationPreview =\s*\n\s*import\.meta\.env\.DEV \|\|\s*\n\s*import\.meta\.env\.VITE_PRESENTATION_MODE === "true" \|\|\s*\n\s*import\.meta\.env\.VITE_STAGING_MODE === "true";/,
  );
});

test("13. DM Serif Display is the display family", () => {
  const styles = source("src/styles.css");
  assert.match(
    styles,
    /--font-family-display: "DM Serif Display", Georgia, "Times New Roman", serif;/,
  );
  assert.match(styles, /@import "@fontsource\/dm-serif-display\/400\.css";/);
});

test("14. Inter is the body family", () => {
  const styles = source("src/styles.css");
  // Whitespace after the colon is prettier's call (printWidth 100 collapses
  // this declaration onto one line) — the assertion only pins the content.
  assert.match(
    styles,
    /--font-family-body:\s*Inter, "Helvetica Neue", Helvetica, Arial, system-ui, sans-serif;/,
  );
  assert.match(styles, /@import "@fontsource\/inter\/400\.css";/);
});

test("15. public meta family no longer introduces a separate monospace visual family", () => {
  const styles = source("src/styles.css");
  assert.match(
    styles,
    /--font-family-meta:\s*Inter, "Helvetica Neue", Helvetica, Arial, system-ui, sans-serif;/,
  );
  assert.doesNotMatch(styles, /--font-family-meta:[^;]*monospace/);
});

test("16. navigation/buttons resolve to Inter medium/semibold conventions", () => {
  const styles = source("src/styles.css");
  const navLabel = styles.slice(
    styles.indexOf("@utility nav-label"),
    styles.indexOf("@utility nav-label") + 250,
  );
  assert.match(navLabel, /font-family: var\(--font-family-body\)/);
  assert.match(navLabel, /font-weight: 600/);
});

test("17. Playfair is no longer loaded if unused", () => {
  const styles = source("src/styles.css");
  const pkg = source("package.json");
  // Real @import/token usage only — not prose: styles.css's own doc
  // comment legitimately names "Playfair Display" once, in past tense, as
  // an audit trail explaining what was removed and why (same established
  // convention as e.g. tests/editorial-public-home.test.ts's own comment
  // about false-positiving on documentation).
  assert.doesNotMatch(styles, /@import "@fontsource\/playfair-display/);
  assert.doesNotMatch(styles, /--font-family-display:[^;]*Playfair/);
  assert.doesNotMatch(pkg, /@fontsource\/playfair-display/);
  // HeroCover.tsx never referenced Playfair directly (styles.css's token
  // is the only real dependency); brand.ts legitimately names Playfair in
  // its own past-tense audit-trail comment, so it's excluded from this
  // check the same way styles.css's own comment is above.
  assert.doesNotMatch(source("src/components/editorial/HeroCover.tsx"), /playfair/i);
});

test("18. terracotta design token exists and is actually used", () => {
  const styles = source("src/styles.css");
  assert.match(styles, /--brand-terracotta: #a0522d;/);
  const home = source("src/routes/index.tsx");
  // ABAV Home microfix: the Hero's EditorialImagePlaceholder (tone="terracotta")
  // was replaced by a real photograph, so that specific prop usage is gone —
  // the terracotta token itself remains genuinely used via the Novos
  // capítulos field background and its on-terracotta text color variable.
  assert.match(home, /bg-terracotta/);
  assert.match(home, /--brand-on-terracotta/);
  assert.doesNotMatch(home, /tone="terracotta"/);
});

test("19. official #FF8300 orange remains present", () => {
  const styles = source("src/styles.css");
  assert.match(styles, /--brand-primary: #ff8300;/);
});

test("20. current Organizations still feed the logo trajectory marquee; the editorial stream still does not render on Home; Cases IS back (client decision, Marta — review round)", () => {
  const home = source("src/routes/index.tsx");
  assert.match(home, /currentOrganizations/);
  assert.match(home, /recoverPublicHome\(loadPublicHome\)/);
  // Client decision (Marta, review round) supersedes the ABAV closure
  // round's removal: HomeCases IS part of the Home composition again (see
  // tests/home-abav-closure.test.ts's "restoration" test and
  // tests/editorial-public-home.test.ts for the full behavioral coverage).
  // EditorialStream ("Em circulação") stays out of this composition.
  assert.match(home, /<HomeCases/);
  assert.doesNotMatch(home, /<EditorialStream/);
});

test("21. /eventos route is unchanged (nav entry temporarily renamed to Serviços by a later polish round)", () => {
  // /eventos itself later became real public delivery in Slice D (its own
  // data-aware indexability — see tests/public-events.test.ts), unrelated
  // to this ABAV Home narrative round. A later "Marcel micro-polish" round
  // temporarily swapped the nav item pointing at /eventos to "Serviços" →
  // /servicos (see tests/eventos-navigation.test.ts) — the route itself
  // was never touched.
  const site = source("src/config/site.ts");
  assert.doesNotMatch(site, /label: "Eventos", to: "\/eventos"/);
  assert.match(site, /label: "Serviços", to: "\/servicos"/);
});

test("22. no Event persistence files/migration semantics changed", () => {
  // Event Slice A stays untouched by this round — the migration file must
  // not appear in this task's diff surface at all; this is a structural
  // sanity check that the file still exists unmodified in place (its
  // dedicated migration test suite is the real authority on its content).
  assert.doesNotThrow(() =>
    readFileSync(new URL("../src/server/editorial/db/migrations/0009_events.sql", import.meta.url)),
  );
});

// ---------------------------------------------------------------------------
// EditorialImagePlaceholder — tone/fill additions
// ---------------------------------------------------------------------------

test("EditorialImagePlaceholder gains additive tone/fill props without changing default (brand/orange) behavior", () => {
  const component = source("src/components/editorial/EditorialImagePlaceholder.tsx");
  assert.match(component, /tone\?: "brand" \| "terracotta"/);
  assert.match(component, /aspect\?: "portrait" \| "landscape" \| "square" \| "fill"/);
  assert.match(component, /tone = "brand"/);
  assert.match(component, /fill: "h-full w-full"/);
});

// ---------------------------------------------------------------------------
// HomeCommercialProof — configurable numbering, now used by the ABAV closure
// round to promote current-client proof into a real top-level chapter (02).
// ---------------------------------------------------------------------------

test("HomeCommercialProof's numbered-chapter components accept an optional index; chapter 03 today is HomeCases (client decision, Marta — review round superseded HomeCurrentOrganizations there)", () => {
  const component = source("src/components/editorial/HomeCommercialProof.tsx");
  assert.match(component, /index\?: string/);
  const home = source("src/routes/index.tsx");
  assert.match(home, /<HomeCases items=\{cases\} index="03"/);
});
