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
 *
 * Rodada de conteúdo (novos membros): Mirela Luiz, Sérgio Dias e Marco
 * Antônio Soares somam-se a Mauro e Marcel — mesma disciplina (biografia
 * exata da cliente, só `fullBio`, retrato real com dimensões reais lidas
 * do arquivo, nunca inventadas).
 *
 * Rodada "Quem Somos — Marta/Gabriela" (follow-up após a expansão do
 * trilho de logos): Marta de Souza (fundadora) e Gabriela Cassane (Gestão
 * de Redes Sociais) entram como Person reais aprovadas, mesma disciplina —
 * biografia exata da cliente, nunca resumida/reescrita. Gabriela usa o
 * retrato real fornecido pela cliente (`gabriela-cassane.jpg`), com
 * dimensões reais lidas do arquivo (854×1280). Marta inicialmente ficou
 * sem `portrait` (retrato ainda não aprovado); retrato real da cliente
 * chegou em rodada seguinte (`marta-de-souza.jpg`), dimensões reais lidas
 * do arquivo (314×354).
 *
 * Ordem pública final pedida por Marcel: Marta, Mauro, Marcel, Gabriela,
 * Mirela, Sérgio, Marco Antônio — inteiramente resolvida por `order` (a
 * posição de cada objeto neste array não importa para a ordem exibida; ver
 * `getPeople()` em providers/local.ts, que sempre ordena por `order`).
 * Marco continua por último ("deixa o Marco por último, por favor"),
 * agora `order: 7`.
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
    order: 3,
    publicationApproved: true,
    enabled: true,
  },
  {
    id: "person-mauro-cassane",
    name: "Mauro Cassane",
    role: "Sócio",
    fullBio:
      "Mauro Cassane é jornalista graduado pela Fundação Cásper Líbero com pós-graduação em Comunicação Corporativa. Iniciou sua carreira em 1984 na Rádio Jovem Pan, atuou como repórter na Revista O Carreteiro e trabalhou por 13 anos como Assessor de Imprensa da Scania, responsável pela comunicação da empresa em toda América do Sul. Foi editor de publicações customizadas na AutoData e gerente de Comunicação da Toyota do Brasil. Desde 2004, está à frente da MM Editorial, onde aplica sua ampla experiência no setor automotivo e na comunicação estratégica para produzir conteúdos especializados de alto impacto, liderando projetos editoriais e corporativos de referência.",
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
  {
    id: "person-mirela-luiz",
    name: "Mirela Luiz",
    role: "Assessora de Imprensa",
    fullBio:
      "Jornalista com 24 anos de experiência em reportagem, edição, redação e produção de conteúdo. Começou a carreira no jornalismo automotivo e passou por veículos como ISTOÉ, Revista CARAS e Merc News, uma das publicações mais tradicionais do ABC Paulista, além de atuar por 14 anos como editora da Revista Negócios Pet. Sua trajetória reúne experiência em economia, negócios, comportamento, mercados especializados e comunicação corporativa, com atuação multiplataforma. Atualmente, integra a MM Editorial como assessora de imprensa da ZF.",
    portrait: {
      src: "/fotos-quem-somos/mirela-luiz.jpg",
      alt: "Retrato de Mirela Luiz.",
      width: 285,
      height: 366,
    },
    order: 5,
    publicationApproved: true,
    enabled: true,
  },
  {
    id: "person-sergio-dias",
    name: "Sérgio Dias",
    role: "Assessor de Imprensa",
    fullBio:
      "Profissional de comunicação com mais de duas décadas de experiência, com trabalhos nos setores automotivo, industrial e de tecnologia. Paralelamente, é editor-chefe do Jornal Alpha Autos e colunista de importantes sites pelo Brasil, mantendo atuação direta no jornalismo e na cobertura da indústria automobilística. Foi finalista do Prêmio 100+Admirados Jornalistas Brasileiros em 2025, Top Four entre os +Admirados Jornalistas da Imprensa Automotiva em 2023 e integra, desde 2020, o Top 25 da premiação. Também foi Jornalista Destaque no Prêmio Especialistas Automotivo 2018.",
    portrait: {
      src: "/fotos-quem-somos/sergio-dias.jpg",
      alt: "Retrato de Sérgio Dias.",
      width: 1145,
      height: 1374,
    },
    order: 6,
    publicationApproved: true,
    enabled: true,
  },
  {
    id: "person-marco-antonio-soares",
    name: "Marco Antônio Soares",
    role: "Produtor de audiovisual",
    fullBio:
      "Profissional com mais de 20 anos de trajetória e ampla experiência na produção de vídeos e fotografias para diferentes segmentos de mercado. Em parceria com a MM Editorial, atua na criação de vídeos corporativos, conteúdos institucionais e materiais para redes sociais, combinando conhecimento técnico, criatividade e experiência em produção audiovisual. Utiliza equipamentos profissionais de última geração, incluindo câmeras fotográficas de alta performance, drones e sistemas de captação de vídeo em 4K, garantindo qualidade, agilidade e versatilidade para diferentes projetos e necessidades de comunicação.",
    portrait: {
      src: "/fotos-quem-somos/marco-antonio.jpg",
      alt: "Retrato de Marco Antônio Soares.",
      width: 1179,
      height: 1443,
    },
    // Marcel explicitly requested: "deixa o Marco por último, por favor" —
    // enforced here via `order`, never by JSX position (getPeople() always
    // sorts by `order`; see providers/local.ts). Still last after the
    // Marta/Gabriela round — order 5 -> 7.
    order: 7,
    publicationApproved: true,
    enabled: true,
  },
  {
    id: "person-marta-de-souza",
    name: "Marta de Souza",
    role: "Jornalista, empresária e fundadora",
    fullBio:
      "Marta de Souza é jornalista, empresária e fundadora da MM Editorial, agência de comunicação corporativa que há mais de 30 anos desenvolve estratégias para empresas nacionais e multinacionais.\n\nCom sólida trajetória em assessoria de imprensa, posicionamento de marcas, produção de conteúdo, eventos e media training, construiu forte atuação nos setores automotivo, de mobilidade, transportes e indústria, liderando projetos de comunicação para marcas e executivos de destaque. Em seu histórico, destaque para clientes como Iveco, FPT, ZF, Foton, Volkswagen do Brasil, Medicina Nacional, SBD, entre outras.\n\nÀ frente da MM Editorial, Marta combina experiência, relacionamento com a imprensa e visão estratégica para transformar temas corporativos em histórias relevantes, aproximando empresas, jornalistas, formadores de opinião e diferentes públicos.",
    portrait: {
      src: "/fotos-quem-somos/marta-de-souza.jpg",
      alt: "Retrato de Marta de Souza.",
      width: 314,
      height: 354,
    },
    order: 1,
    publicationApproved: true,
    enabled: true,
  },
  {
    id: "person-gabriela-cassane",
    name: "Gabriela Cassane",
    role: "Gestão de Redes Sociais",
    fullBio:
      "Gabriela Cassane é comunicadora, produtora de conteúdo, estrategista de redes sociais, criadora da GC Social Media e parceira direta da MM Editorial. Apaixonada por criatividade e storytelling, acredita que boas ideias nascem de um olhar curioso para o mundo, das histórias que vivemos e das conexões que fazemos pelo caminho. Seu lema? Criatividade se cria.",
    portrait: {
      src: "/fotos-quem-somos/gabriela-cassane.jpg",
      alt: "Retrato de Gabriela Cassane.",
      width: 854,
      height: 1280,
    },
    order: 4,
    publicationApproved: true,
    enabled: true,
  },
];
