import type { CaseStudy, EventEntry, Person, Post, Release } from "../types";

export { mockClients } from "./clients";
export { mockHomeProofModules } from "./home-proof";
export { presentationPosts } from "./presentation-posts";
export { mockBackstageMoments } from "./backstage";
export { mockSiteMetrics } from "./metrics";
export { mockMediaMentions } from "./media-mentions";
export { mockHistoricalBrands } from "./historical-brands";

/**
 * CONTEÚDO DE EXEMPLO (DESENVOLVIMENTO).
 * Nada aqui está aprovado para publicação: todos os itens têm
 * `publicationApproved: false` e `isSampleContent: true`, portanto NÃO
 * aparecem em produção. Substituir pelo conteúdo real da cliente / CMS.
 */

export const mockCases: CaseStudy[] = [
  {
    id: "case-exemplo-1",
    slug: "exemplo-estrutura-de-case",
    title: "Exemplo de estrutura de case",
    status: "draft",
    publicationApproved: false,
    isSampleContent: true,
    summary:
      "Rascunho de estrutura para demonstrar o template de case. Conteúdo real pendente de entrega.",
    layoutVariant: "editorial",
    // featuredOnHome ligado aqui era um artefato de desenvolvimento, não
    // uma curadoria editorial real: fazia este case de exemplo vazar
    // para o Fluxo Editorial da Home (capítulo 08) em qualquer ambiente
    // com SHOW_SAMPLE_CONTENT ativo. Nada aqui muda status/aprovação —
    // só a curadoria de destaque na Home.
    featuredOnHome: false,
    homeOrder: 2,
    homeVariant: "wide",
    body: [
      {
        type: "paragraph",
        text: "Este bloco existe apenas para demonstrar a renderização de conteúdo rico. O conteúdo real dos cases será fornecido pela MM Editorial.",
      },
      { type: "heading", level: 2, text: "Contexto" },
      {
        type: "paragraph",
        text: "Espaço reservado para o contexto do projeto, escrito pela equipe editorial.",
      },
    ],
  },
  {
    id: "case-exemplo-2",
    slug: "exemplo-case-com-resultados",
    title: "Exemplo de case com resultados",
    status: "draft",
    publicationApproved: false,
    isSampleContent: true,
    clientId: "cli-iveco",
    year: 2025,
    summary:
      "Rascunho para demonstrar a divulgação de resultados em listagem. Conteúdo real pendente de entrega.",
    layoutVariant: "editorial",
    metrics: [
      { label: "Menções na imprensa", value: "+42" },
      { label: "Alcance estimado", value: "1,2M" },
    ],
    results: [
      {
        type: "paragraph",
        text: "Espaço reservado para o resultado consolidado do case. Conteúdo real pendente de entrega pela equipe editorial.",
      },
    ],
    body: [
      {
        type: "paragraph",
        text: "Este bloco existe apenas para demonstrar a renderização de conteúdo rico. O conteúdo real dos cases será fornecido pela MM Editorial.",
      },
    ],
  },
  {
    id: "case-exemplo-3",
    slug: "exemplo-case-sem-resultados",
    title: "Exemplo de case sem resultados",
    status: "draft",
    publicationApproved: false,
    isSampleContent: true,
    clientId: "cli-zf",
    year: 2025,
    summary:
      "Rascunho para demonstrar a listagem sem divulgação de resultados. Conteúdo real pendente de entrega.",
    layoutVariant: "editorial",
    body: [
      {
        type: "paragraph",
        text: "Este bloco existe apenas para demonstrar a renderização de conteúdo rico. O conteúdo real dos cases será fornecido pela MM Editorial.",
      },
    ],
  },
];

export const mockReleases: Release[] = [
  {
    id: "release-exemplo-1",
    slug: "exemplo-estrutura-de-release",
    title: "Exemplo de estrutura de release",
    status: "draft",
    publicationApproved: false,
    isSampleContent: true,
    publishedAt: "2026-01-15",
    summary: "Rascunho para demonstrar o template de release. Texto real pendente de migração.",
    body: {
      version: 1,
      blocks: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Espaço reservado para o corpo da release. Publicação real será feita pela equipe através do CMS.",
            },
          ],
        },
      ],
    },
  },
];

export const mockEvents: EventEntry[] = [
  {
    id: "evento-exemplo-1",
    slug: "exemplo-estrutura-de-evento",
    title: "Exemplo de estrutura de evento",
    status: "draft",
    publicationApproved: false,
    isSampleContent: true,
    startDate: "2026-05-10",
    body: {
      version: 1,
      blocks: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Espaço reservado para a descrição do evento.",
            },
          ],
        },
      ],
    },
  },
];

export const mockPosts: Post[] = [
  {
    id: "post-exemplo-1",
    slug: "exemplo-estrutura-de-artigo",
    title: "Exemplo de estrutura de artigo",
    status: "draft",
    publicationApproved: false,
    isSampleContent: true,
    publishedAt: "2026-02-02",
    summary: "Rascunho para demonstrar o template de artigo do blog.",
    body: {
      version: 1,
      blocks: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Espaço reservado para o texto do artigo institucional.",
            },
          ],
        },
      ],
    },
  },
];

/**
 * Equipe: conteúdo real fornecido e aprovado pela cliente (rodada "Quem
 * somos + MM Editorial em números"). Biografias preservadas exatamente como
 * fornecidas, sem resumo/reescrita — apenas `fullBio` é usado (fonte única
 * por pessoa; nenhum texto duplicado em `shortBio`). Retratos reais em
 * `public/fotos-quem-somos/`, reaproveitados como já existiam no
 * repositório, nunca renomeados/recomprimidos.
 */
export const mockPeople: Person[] = [
  {
    id: "person-marcel-vincenti",
    name: "Marcel Vincenti",
    role: "Gerente de Conteúdo",
    fullBio:
      "Jornalista e profissional de comunicação com 24 anos de experiência, Marcel Vincenti é Gerente de Conteúdo da MM Editorial. Ao longo da carreira, atuou em empresas e projetos de comunicação ligados a grandes marcas e multinacionais, como Toyota e Iveco, unindo visão estratégica, experiência editorial e conhecimento de diferentes mercados. Durante 18 anos, dedicou-se também ao jornalismo de turismo, produzindo reportagens para grandes veículos de comunicação, como o UOL. Seu trabalho foi reconhecido com dois Prêmios Europa de Comunicação, em 2010 e 2023, além de ter sido eleito, em 2021 e 2022, um dos três melhores jornalistas de Turismo e Hotelaria do Brasil pelo Prêmio Especialistas.",
    portrait: {
      src: "/fotos-quem-somos/marcel-vicentini.jpg",
      alt: "Retrato de Marcel Vincenti, homem de cabelo curto e barba castanhos, vestindo camisa azul-marinho, fotografado em ambiente interno com luz natural.",
      width: 400,
      height: 400,
    },
    order: 1,
    publicationApproved: true,
    enabled: true,
  },
  {
    id: "person-mauro-cassane",
    name: "Mauro Cassane",
    role: "Sócio",
    fullBio:
      "Mauro Cassane é jornalista graduado pela Fundação Cásper Líbero com pós-graduação em Comunicação Corporativa. Iniciou sua carreira em 1984 na Rádio Jovem Pan, atuou como repórter na Revista O Carreteiro e trabalhou por 13 anos como Assessor de Imprensa da Scania, responsável pela comunicação em empresa em toda América do Sul. Foi editor de publicações customizadas na AutoData e gerente de Comunicação da Toyota do Brasil. Desde 2004, está à frente da MM Editorial, onde aplica sua ampla experiência no setor automotivo e na comunicação estratégica para produzir conteúdos especializados de alto impacto, liderando projetos editoriais e corporativos de referência.",
    portrait: {
      src: "/fotos-quem-somos/mauro-cassane.jpg",
      alt: "Retrato de Mauro Cassane, homem calvo com barba grisalha, vestindo camisa xadrez preta e branca, fotografado com fundo escuro.",
      width: 853,
      height: 1280,
    },
    order: 2,
    publicationApproved: true,
    enabled: true,
  },
];
