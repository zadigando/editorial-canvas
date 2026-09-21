import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// ---------------------------------------------------------------------------
// MM EDITORIAL — NEW TEAM MEMBERS + HOME CHAPTER 04 COPY + QUEM SOMOS
// ALIGNMENT
//
// Covers the client-content round that: (1) added Mirela Luiz, Sérgio Dias
// and Marco Antônio Soares to the People dataset with Marco Antônio ordered
// last per Marcel's explicit request; (2) replaced Home Chapter 04's copy
// with four new verbatim paragraphs plus a "Saiba mais em Quem Somos" CTA;
// (3) centered the /quem-somos opening intro and "Pessoas" header while
// keeping biography body copy left-aligned.
// ---------------------------------------------------------------------------

test("Chapter 04 (novos-capitulos) contains all four client-provided paragraphs verbatim", () => {
  const home = source("src/routes/index.tsx");
  const chapter = home.slice(home.indexOf('id="novos-capitulos"'), home.indexOf('id="contato"'));

  assert.match(
    chapter,
    /A experiência construída em mais de 30 anos também abre espaço para novos\s+mercados\s+e\s+possibilidades\s+de\s+atuação\./,
  );
  assert.match(
    chapter,
    /Turismo, hospitalidade, gastronomia e outros segmentos fazem parte dessa nova etapa\s+da MM Editorial, ampliando nosso campo de atuação sem abrir mão da credibilidade e\s+do conhecimento acumulados ao longo de nossa história\./,
  );
  assert.match(
    chapter,
    /Essa expansão encontra um diferencial na trajetória de Marcel Vincenti, jornalista\s+premiado especializado em turismo e viagens, com 18 anos de experiência na cobertura\s+do setor para grandes veículos de comunicação\./,
  );
  assert.match(
    chapter,
    /Sua vivência como jornalista de viagens e conhecimento do mercado ampliam a\s+capacidade da MM de transformar histórias, destinos, marcas e experiências em\s+conteúdo relevante, relacionamento com a imprensa e oportunidades de visibilidade e\s+reputação\./,
  );
});

test("Chapter 04 CTA reads as a link to /quem-somos, styled with the existing thread-hover-row treatment (never a filled button)", () => {
  const home = source("src/routes/index.tsx");
  const chapter = home.slice(home.indexOf('id="novos-capitulos"'), home.indexOf('id="contato"'));

  assert.match(chapter, /href="\/quem-somos"/);
  assert.match(chapter, /Saiba mais em Quem Somos/);
  assert.match(chapter, /className="thread-hover-row[^"]*"/);
  assert.doesNotMatch(chapter, /className="[^"]*\bbtn\b[^"]*"/i);
  assert.doesNotMatch(chapter, /className="[^"]*\brounded\b[^"]*"/);
});

test("Chapter 04 preserves section position, terracotta background, image, numbering and grid structure", () => {
  const home = source("src/routes/index.tsx");
  const chapter = home.slice(home.indexOf('id="novos-capitulos"'), home.indexOf('id="contato"'));

  assert.match(chapter, /bg-terracotta/);
  assert.match(chapter, /\b04\b/);
  assert.match(chapter, /Novos capítulos/);
  assert.match(chapter, /src="\/fotos\/novos-capitulos\.jpg"/);
  assert.match(chapter, /editorial-grid/);
});

test("mockPeople contains five real, approved people in Mauro, Marcel, Mirela, Sérgio, Marco Antônio order, with Marco Antônio last via Person.order", () => {
  const mock = source("src/cms/mock/index.ts");

  const ids = ["person-mauro-cassane", "person-marcel-vincenti"];
  for (const id of ids) {
    assert.match(mock, new RegExp(`id:\\s*"${id}"`));
  }

  assert.match(mock, /id:\s*"person-mirela-luiz"/);
  assert.match(mock, /id:\s*"person-sergio-dias"/);
  assert.match(mock, /id:\s*"person-marco-antonio-soares"/);

  const orderOf = (id: string) => {
    const block = mock.slice(mock.indexOf(`id: "${id}"`));
    const match = block.match(/order:\s*(\d+)/);
    assert.ok(match, `expected an order field for ${id}`);
    return Number(match![1]);
  };

  const mauro = orderOf("person-mauro-cassane");
  const marcel = orderOf("person-marcel-vincenti");
  const mirela = orderOf("person-mirela-luiz");
  const sergio = orderOf("person-sergio-dias");
  const marco = orderOf("person-marco-antonio-soares");

  assert.ok(mauro < marcel);
  assert.ok(marcel < mirela);
  assert.ok(mirela < sergio);
  assert.ok(sergio < marco, "Marco Antônio must sort last per Marcel's explicit request");
});

test("new Person bios (Mirela, Sérgio, Marco Antônio) are present verbatim and approved for publication", () => {
  const mock = source("src/cms/mock/index.ts");

  assert.match(
    mock,
    /Jornalista com 24 anos de experiência em reportagem, edição, redação e produção de conteúdo\. Começou a carreira no jornalismo automotivo e passou por veículos como ISTOÉ, Revista CARAS e Merc News, uma das publicações mais tradicionais do ABC Paulista, além de atuar por 14 anos como editora da Revista Negócios Pet\. Sua trajetória reúne experiência em economia, negócios, comportamento, mercados especializados e comunicação corporativa, com atuação multiplataforma\. Atualmente, integra a MM Editorial como assessora de imprensa da ZF\./,
  );
  assert.match(
    mock,
    /Profissional de comunicação com mais de duas décadas de experiência, com trabalhos nos setores automotivo, industrial e de tecnologia\. Paralelamente, é editor-chefe do Jornal Alpha Autos e colunista de importantes sites pelo Brasil, mantendo atuação direta no jornalismo e na cobertura da indústria automobilística\. Foi finalista do Prêmio 100\+Admirados Jornalistas Brasileiros em 2025, Top Four entre os \+Admirados Jornalistas da Imprensa Automotiva em 2023 e integra, desde 2020, o Top 25 da premiação\. Também foi Jornalista Destaque no Prêmio Especialistas Automotivo 2018\./,
  );
  assert.match(
    mock,
    /Profissional com mais de 20 anos de trajetória e ampla experiência na produção de vídeos e fotografias para diferentes segmentos de mercado\. Em parceria com a MM Editorial, atua na criação de vídeos corporativos, conteúdos institucionais e materiais para redes sociais, combinando conhecimento técnico, criatividade e experiência em produção audiovisual\. Utiliza equipamentos profissionais de última geração, incluindo câmeras fotográficas de alta performance, drones e sistemas de captação de vídeo em 4K, garantindo qualidade, agilidade e versatilidade para diferentes projetos e necessidades de comunicação\./,
  );

  for (const id of ["person-mirela-luiz", "person-sergio-dias", "person-marco-antonio-soares"]) {
    const block = mock.slice(mock.indexOf(`id: "${id}"`), mock.indexOf(`id: "${id}"`) + 1400);
    assert.match(block, /publicationApproved:\s*true/);
    assert.match(block, /enabled:\s*true/);
    assert.doesNotMatch(block, /shortBio/);
  }
});

test("new portraits use real dimensions and safe, factual alt text — never invented physical descriptions", () => {
  const mock = source("src/cms/mock/index.ts");

  const mirela = mock.slice(
    mock.indexOf('id: "person-mirela-luiz"'),
    mock.indexOf('id: "person-sergio-dias"'),
  );
  assert.match(mirela, /alt:\s*"Retrato de Mirela Luiz\."/);
  assert.match(mirela, /width:\s*285/);
  assert.match(mirela, /height:\s*366/);

  const sergio = mock.slice(
    mock.indexOf('id: "person-sergio-dias"'),
    mock.indexOf('id: "person-marco-antonio-soares"'),
  );
  assert.match(sergio, /alt:\s*"Retrato de Sérgio Dias\."/);
  assert.match(sergio, /width:\s*1145/);
  assert.match(sergio, /height:\s*1374/);

  const marco = mock.slice(mock.indexOf('id: "person-marco-antonio-soares"'));
  assert.match(marco, /alt:\s*"Retrato de Marco Antônio Soares\."/);
  assert.match(marco, /width:\s*1179/);
  assert.match(marco, /height:\s*1443/);
});

test("quem-somos opening intro is centered and constrained, keeping the exact h1/lead copy and type scales", () => {
  const page = source("src/routes/quem-somos.tsx");
  const intro = page.slice(page.indexOf("<h1"), page.indexOf("<h1") + 900);

  assert.match(page, /mx-auto max-w-3xl text-center/);
  assert.match(intro, /Quem somos/);
  assert.match(
    intro,
    /Uma agência completa com DNA jornalístico, inteligência estratégica e visão de futuro,\s*\n?\s*com sócios envolvidos de perto em cada projeto\./,
  );
  assert.match(intro, /display-xl/);
  assert.match(intro, /\blede\b/);
});

test("quem-somos 'Pessoas' section header is centered as a group without centering the biography body copy", () => {
  const page = source("src/routes/quem-somos.tsx");
  const headerAt = page.indexOf("Quem está por trás da MM Editorial");
  const header = page.slice(Math.max(0, headerAt - 300), headerAt + 100);

  assert.match(header, /mx-auto text-center/);
  assert.match(page, /Pessoas/);

  const peopleGrid = page.slice(
    page.indexOf("function PeopleGrid"),
    page.indexOf("function PersonPortrait"),
  );
  assert.match(peopleGrid, /text-center text-\[1\.5rem\]">\{person\.name\}/);
  assert.match(peopleGrid, /text-center text-brand-accent">\{person\.role\}/);
  assert.match(peopleGrid, /className="body-text mt-4 text-left text-muted-foreground"/);
});

test("Marco Antônio Soares sorts last through getPeople()'s order-based sort, never via JSX reordering", () => {
  const provider = source("src/cms/providers/local.ts");
  assert.match(
    provider,
    /\.sort\(\(a,\s*b\)\s*=>\s*\(a\.order\s*\?\?\s*999\)\s*-\s*\(b\.order\s*\?\?\s*999\)\)/,
  );

  const page = source("src/routes/quem-somos.tsx");
  assert.doesNotMatch(page, /\.reverse\(\)/);
  assert.doesNotMatch(page, /\.sort\(/);
});
