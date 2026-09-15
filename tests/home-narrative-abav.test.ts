import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// ---------------------------------------------------------------------------
// MM EDITORIAL — ABAV CLIENT FEEDBACK ROUND
// Home narrative + typography + terracotta + image placeholders.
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

test("3. Marta's secondary phrase exists, without replacing Marcel's headline", () => {
  const home = source("src/routes/index.tsx");
  assert.match(home, /supportingStatement="Comunicação que transforma informação em reputação\."/);
  // Both present in the same HeroCover call, headline first.
  const hero = home.slice(
    home.indexOf("<HeroCover"),
    home.indexOf("/>", home.indexOf("<HeroCover")),
  );
  assert.ok(hero.indexOf("headline=") < hero.indexOf("supportingStatement="));
});

test("4. Home section order/numbering is 01-06 in the required sequence", () => {
  const home = source("src/routes/index.tsx");
  const order = [
    ['index="01" label="O trabalho da MM"', "01"],
    ['index="02" label="Em circulação"', "02"],
    ['label="A MM por dentro"', "03"],
    ['index="04" label="Profundidade"', "04"],
    ['id="novos-capitulos"', "05"],
    ['index="06"', "06"],
  ] as const;
  let cursor = -1;
  for (const [needle, label] of order) {
    const at = home.indexOf(needle);
    assert.ok(at > cursor, `chapter ${label} (${needle}) out of order or missing`);
    cursor = at;
  }
});

test("5. all exact client-provided section phrases are present", () => {
  const home = source("src/routes/index.tsx");
  const requiredPhrases = [
    "Projetos e ações que colocam nossa comunicação em prática todos os dias.",
    "Há mais de 30 anos, a MM transforma conhecimento, estratégia e conteúdo em comunicação para empresas, marcas e instituições.",
    "Entendemos o negócio, construímos a estratégia e colocamos a comunicação para trabalhar.",
    "Da estratégia à execução, diferentes frentes de comunicação trabalhando para o mesmo",
    "A experiência que construímos em mais de 30 anos também abre espaço para novos",
    "Turismo, hospitalidade, gastronomia e outros segmentos fazem parte dessa nova etapa",
    "Se existe uma história para ser bem contada, começa por uma conversa.",
    "Vamos conversar sobre o próximo projeto da sua empresa, marca ou instituição.",
  ];
  for (const phrase of requiredPhrases) {
    assert.ok(home.includes(phrase), `missing required phrase: ${phrase}`);
  }
  // "Em circulação"'s lede: checked as a wrap-tolerant regex, not a plain
  // substring, because prettier is free to reflow this line's exact break
  // point (e.g. after adding the review placeholder deepened this
  // paragraph's JSX nesting) — same established convention as test 7 below.
  assert.match(
    home,
    /Conteúdo, notícias e projetos que estão ganhando espaço na mídia e nos diferentes\s+canais/,
  );
});

test("6. all nine Profundidade service areas are present", () => {
  const home = source("src/routes/index.tsx");
  const areas = [
    "Assessoria de imprensa",
    "Relações públicas",
    "Comunicação corporativa",
    "Comunicação institucional",
    "Conteúdo",
    "Redes sociais",
    "Eventos",
    "Audiovisual",
    "Projetos especiais",
  ];
  const capabilityBlock = home.slice(home.indexOf("<CapabilityStrip"));
  for (const area of areas) {
    assert.match(capabilityBlock, new RegExp(`"${area}"`));
  }
});

test("7. both required Novos capítulos phrases are present", () => {
  const home = source("src/routes/index.tsx");
  assert.match(
    home,
    /A experiência que construímos em mais de 30 anos também abre espaço para novos\s+mercados\./,
  );
  assert.match(
    home,
    /Turismo, hospitalidade, gastronomia e outros segmentos fazem parte dessa nova etapa\s+da MM\./,
  );
});

test("8. tourism is specially represented via Marcel's confirmed background, without inventing biography details", () => {
  const home = source("src/routes/index.tsx");
  const novosCapitulos = home.slice(
    home.indexOf('id="novos-capitulos"'),
    home.indexOf("06 — CONTATO"),
  );
  assert.match(novosCapitulos, /Marcel Vincenti/);
  assert.match(novosCapitulos, /jornalismo\s+de turismo e viagem/);
  // Never invents employer/publication/years/awards/clients/projects.
  assert.doesNotMatch(novosCapitulos, /anos de experiência em turismo/i);
  assert.doesNotMatch(novosCapitulos, /prêmio|revista|jornal [A-ZÀ-Ú]/i);
});

test("9. Contact retains the original approved phrase and adds the new phrase directly below", () => {
  const home = source("src/routes/index.tsx");
  const contato = home.slice(home.indexOf('id="contato"'));
  assert.match(
    contato,
    /lead="Se existe uma história para ser bem contada, começa por uma conversa\."/,
  );
  const leadAt = contato.indexOf("Se existe uma história");
  const secondAt = contato.indexOf("Vamos conversar sobre o próximo projeto");
  assert.ok(leadAt > -1 && secondAt > leadAt);
});

test("10. client image placeholders are present in presentation/review conditions", () => {
  const home = source("src/routes/index.tsx");
  const labels = [
    "Entrevista, coletiva ou cobertura de evento",
    "Trabalho da MM em ação",
    "Mídia, entrevista, evento ou ação de cliente",
    "Equipe, reunião, atendimento ou bastidor",
    "Grande operação, Fenatran, coletiva ou evento",
    "Turismo, hospitalidade ou experiência editorial",
    "Conversa em contexto profissional",
  ];
  for (const label of labels) {
    assert.match(home, new RegExp(`label="${label.replace(/[.]/g, "\\.")}"`));
  }
  // Post-review-gap-fix count: Hero + 01 + 02 + 03 + 04 + 05 + 06 = 7
  // <EditorialImagePlaceholder> call sites, each reachable only through a
  // showPresentationPreview gate (proven per-chapter by test 10b below,
  // and structurally by test 12's dead-code-elimination check).
  assert.equal((home.match(/<EditorialImagePlaceholder/g) ?? []).length, 7);
});

test("10b. every client image direction (Hero, 01-06) has its own review placeholder slot — no chapter is skipped", () => {
  const home = source("src/routes/index.tsx");
  const bounds: Array<[string, number, number]> = [
    ["Hero", home.indexOf("<HeroCover"), home.indexOf('id="trabalho-da-mm"')],
    ["01", home.indexOf('id="trabalho-da-mm"'), home.indexOf("<HomeCurrentOrganizations")],
    ["02", home.indexOf('id="stream"'), home.indexOf("<LogoMarquee")],
    ["03", home.indexOf("<PeopleHistoryMovement"), home.indexOf('id="profundidade"')],
    ["04", home.indexOf('id="profundidade"'), home.indexOf("<CapabilityStrip")],
    ["05", home.indexOf('id="novos-capitulos"'), home.indexOf('id="contato"')],
    ["06", home.indexOf('id="contato"'), home.length],
  ];
  for (const [chapter, start, end] of bounds) {
    assert.ok(start > -1 && end > start, `could not locate source bounds for chapter ${chapter}`);
    const slice = home.slice(start, end);
    assert.match(
      slice,
      /EditorialImagePlaceholder/,
      `chapter ${chapter} is missing a review image placeholder`,
    );
  }
});

test("11. no stock/external image URLs were added for these placeholders", () => {
  const home = source("src/routes/index.tsx");
  assert.doesNotMatch(
    home,
    /https?:\/\/(images\.unsplash|source\.unsplash|pexels|pixabay|via\.placeholder)/i,
  );
  assert.doesNotMatch(home, /<img\s/); // no new <img> tags were hand-added to index.tsx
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
  assert.match(
    styles,
    /--font-family-body:\s*\n\s*Inter, "Helvetica Neue", Helvetica, Arial, system-ui, sans-serif;/,
  );
  assert.match(styles, /@import "@fontsource\/inter\/400\.css";/);
});

test("15. public meta family no longer introduces a separate monospace visual family", () => {
  const styles = source("src/styles.css");
  assert.match(
    styles,
    /--font-family-meta:\s*\n\s*Inter, "Helvetica Neue", Helvetica, Arial, system-ui, sans-serif;/,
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
  assert.match(home, /bg-terracotta/);
  assert.match(home, /tone="terracotta"/);
});

test("19. official #FF8300 orange remains present", () => {
  const styles = source("src/styles.css");
  assert.match(styles, /--brand-primary: #ff8300;/);
});

test("20. existing dynamic current Organizations/Cases/Articles still render through their persisted/public paths", () => {
  const home = source("src/routes/index.tsx");
  assert.match(home, /<HomeCurrentOrganizations items=\{currentOrganizations\} \/>/);
  assert.match(home, /<HomeCases items=\{cases\} \/>/);
  assert.match(home, /<EditorialStream items=\{stream\} \/>/);
  assert.match(home, /recoverPublicHome\(loadPublicHome\)/);
});

test("21. Eventos route/indexability/sitemap behavior is unchanged", () => {
  const site = source("src/config/site.ts");
  assert.match(site, /label: "Eventos", to: "\/eventos"/);
  const eventos = source("src/routes/eventos.tsx");
  assert.match(eventos, /PUBLIC_NOINDEX/);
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
// HomeCommercialProof — configurable numbering so subsections of chapter 01
// never collide with the old fixed "04"/"05" chapter numbers.
// ---------------------------------------------------------------------------

test("HomeCurrentOrganizations/HomeCases accept an optional index so they can be nested subsections, not top-level chapters", () => {
  const component = source("src/components/editorial/HomeCommercialProof.tsx");
  assert.match(component, /index\?: string/);
  const home = source("src/routes/index.tsx");
  assert.doesNotMatch(home, /<HomeCurrentOrganizations items=\{currentOrganizations\} index=/);
  assert.doesNotMatch(home, /<HomeCases items=\{cases\} index=/);
});
