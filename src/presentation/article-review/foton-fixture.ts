import type { ArticleReviewFixture } from "./compose.ts";

/**
 * Transitional, development-only review fixture — NOT a CMS record or approval.
 * One explicit extraction from Slice 06's bounded probe. Raw HTML stays in ignored
 * staging. Binding is fixed evidence, never recomputed to accept an edited body.
 * Display context/cover are reused from cms/mock/presentation-posts.ts without
 * coupling this adapter to the active CMS or interpreting WordPress categories.
 */
export const fotonReviewFixture = {
  article: {
    revision: {
      identity: {
        contentId: "wp:2fab2a8926f7c9faf50c02772b87d70a21cf671e32a631dc0de5d6483e2821cc:post:16905",
        revisionId: "probe-v1:6fba86add70d79935e3a41722b4bc0dbd3296ce0295fff9f6121ad3b31ebf1e9",
      },
      provenance: {
        system: "wordpress",
        sourceSite: "https://mmeditorial.com.br/",
        sourceType: "post",
        sourceId: 16905,
        originalUrl:
          "https://mmeditorial.com.br/foton-amplia-rede-em-quase-130-e-chega-a-77-concessionarias-no-brasil/",
        originalPublishedAt: "2026-09-01T19:04:00Z",
        originalModifiedAt: "2026-09-01T19:04:02Z",
        extractedAt: "2026-09-04T01:03:12.960Z",
      },
      availability: "active",
    },
    summary:
      "Rede é abastecida pelo centro de distribuição da Foton em Itajaí (SC), com mais de 165 mil itens para o mercado de reposição Concessionárias comercializam de picapes e vans elétricas a caminhões semipesados Fabricante chegou a inaugurar uma concessionária por semana neste ano A Foton…",
    publicUrl: {
      canonicalPath: "/foton-amplia-rede-em-quase-130-e-chega-a-77-concessionarias-no-brasil/",
      slug: "foton-amplia-rede-em-quase-130-e-chega-a-77-concessionarias-no-brasil",
    },
    type: "article",
    kind: "release",
    title: "Foton amplia rede em quase 130% e chega a 77 concessionárias no Brasil",
    organizationRefs: [],
    caseIds: [],
    eventIds: [],
    taxonomyRefs: [],
  },
  body: {
    identity: {
      contentId: "wp:2fab2a8926f7c9faf50c02772b87d70a21cf671e32a631dc0de5d6483e2821cc:post:16905",
      revisionId: "probe-v1:6fba86add70d79935e3a41722b4bc0dbd3296ce0295fff9f6121ad3b31ebf1e9",
    },
    document: {
      version: 1,
      blocks: [
        {
          type: "unordered-list",
          items: [
            [
              {
                type: "strong",
                children: [
                  {
                    type: "text",
                    text: "Rede é abastecida pelo centro de distribuição da Foton em Itajaí (SC), com mais de 165 mil itens para o mercado de reposição",
                  },
                ],
              },
              {
                type: "line-break",
              },
              {
                type: "line-break",
              },
            ],
            [
              {
                type: "strong",
                children: [
                  {
                    type: "text",
                    text: "Concessionárias comercializam de picapes e vans elétricas a caminhões semipesados",
                  },
                ],
              },
              {
                type: "line-break",
              },
              {
                type: "line-break",
              },
            ],
            [
              {
                type: "strong",
                children: [
                  {
                    type: "text",
                    text: "Fabricante chegou a inaugurar uma concessionária por semana neste ano",
                  },
                  {
                    type: "line-break",
                  },
                  {
                    type: "line-break",
                  },
                ],
              },
            ],
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "A Foton acaba de atingir 77 concessionárias em todo o Brasil. Deste total, 68 unidades já estão em operação, enquanto as demais encontram-se em fase de implantação e abertura. Em pouco mais de dois anos, a fabricante registrou uma expansão de aproximadamente 130% em sua rede de distribuição, consolidando uma das mais aceleradas curvas de crescimento do setor de veículos comerciais no País.",
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Em meados de 2024, a Foton contava com 34 concessionárias em território nacional. Desde então, a empresa colocou em prática um robusto plano de expansão, levando sua rede para todas as regiões brasileiras. Atualmente, a marca está presente em quase todos os Estados do País, atendendo tanto às principais capitais quanto importantes cidades do interior que concentram atividades de transporte, logística, agronegócio e distribuição, como Ribeirão Preto (SP), Uberlândia (MG), Chapecó (SC), Rio Verde (GO), Rondonópolis (MT) e Marabá (PA).",
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "“Após realizar um minucioso planejamento de expansão e estabelecer parcerias com grupos empresariais consolidados e de reconhecida atuação no setor automotivo, a Foton acelerou o crescimento de sua rede em 2026. No primeiro semestre deste ano, chegamos a inaugurar uma concessionária por semana, ampliando nossa cobertura nacional e reforçando nossa capacidade de atender com excelência clientes em todas as regiões do Brasil”, diz Mauricio Santana, Diretor Nacional de Vendas e Pós-Vendas da Foton.",
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Segundo o executivo, cada nova concessionária foi planejada para atender aos padrões globais da marca, oferecendo estrutura de vendas, pós-venda, assistência técnica, peças e serviços.",
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Toda a rede, por sua vez, é abastecida pelo Centro de Distribuição (CD) de Peças da Foton localizado em Itajaí (SC), que mantém mais de 165 mil itens disponíveis para o mercado de reposição. O CD assegura elevado índice de disponibilidade de peças, rapidez no abastecimento das concessionárias e maior agilidade nos serviços de manutenção, fatores essenciais para reduzir o tempo de parada dos veículos e aumentar a produtividade dos clientes.",
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "O objetivo da Foton é atingir, até o final de 2027, um total de 100 concessionárias em todo território nacional.",
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "strong",
              children: [
                {
                  type: "text",
                  text: "Pós-venda de excelência e portfólio completo",
                },
              ],
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "As concessionárias comercializam todo o portfólio da Foton no Brasil, formado pelos modelos leves Aumark S 315, Aumark S 715 e Aumark S 916, pelo caminhão médio Aumark S 1217, pelos semipesados Auman D 1722, Auman D 1830 e Auman D 2632, além da Tunland, primeira picape a diesel híbrida do País.",
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Também estão presentes, nas revendas, os recém-lançados veículos comerciais elétricos da Foton no Brasil: o mini truck eWonder, as vans eView Connect, eView Grand e eToano Pro, além da linha de caminhões elétricos eAumark, disponível nas versões de 6, 9 e 12 toneladas de PBT.",
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "“Nos últimos dois anos, a Foton estabeleceu uma estratégia muito clara para sua operação no Brasil: investir fortemente na expansão da rede de concessionárias, capacitar continuamente as equipes de vendas e pós-venda, consolidar nosso Centro de Distribuição de Peças e construir uma estrutura capaz de oferecer aos clientes um atendimento de excelência em qualquer região do País. Mais do que crescer em número de concessionárias, queremos criar uma rede sólida, preparada e alinhada aos padrões globais da Foton, hoje a maior fabricante de veículos comerciais do mundo”, afirma Mauricio Santana.",
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Segundo o executivo, “todo esse crescimento foi construído sobre uma base muito consistente. Selecionamos parceiros com experiência, investimos na qualificação das equipes e estruturamos uma operação capaz de oferecer aos clientes segurança desde a compra até o pós-venda. Hoje contamos com uma rede estrategicamente distribuída pelo Brasil e um dos portfólios de veículos comerciais mais completos e com melhor custo-benefício do mercado, o que nos permite atender desde pequenos empreendedores até grandes frotistas”.",
            },
          ],
        },
      ],
    },
    trace: {
      sourceKey: "https://mmeditorial.com.br/|post|16905",
      sourceRevision: "3feae0b1256f66327f531e5684eb4797b2f16593092df61b02b9d61414bb9549",
      normalizationVersion: "mm-body-v1",
      inputFingerprint: "720b4f9d99b58ec2a53ab172ca21dd4c41a8a02cb9b5353e3d8d4e78d6b1f5fa",
    },
    normalizationStatus: "complete",
  },
  binding: {
    version: 1,
    identity: {
      contentId: "wp:2fab2a8926f7c9faf50c02772b87d70a21cf671e32a631dc0de5d6483e2821cc:post:16905",
      revisionId: "probe-v1:6fba86add70d79935e3a41722b4bc0dbd3296ce0295fff9f6121ad3b31ebf1e9",
    },
    metadataFingerprint: "55f539106b0e8dc18f66ce4ed7bccf3e2440d3154e5ca156e9e660321f405b04",
    bodyFingerprint: "802cdd39d834ba4e659c02ce9970f03e9aedbd085456853b757f4b743a19f507",
    traceFingerprint: "ae49df5e4697770e8303e18594c2118c72f19c78c14dfa1b52f0573bab0fde6b",
    normalizationStatus: "complete",
  },
  review: {
    assemblyId:
      "article-assembly-v1:3076cf6cff293f6d4026877a39173bc6fa979d385b9105a9614c9f9c618af9de",
    media: [],
    checks: [
      {
        category: "editorial",
        state: "review-required",
        code: "LEGACY_MAPPING_REVIEW_REQUIRED",
        path: "staging.taxonomy",
        message: "Legacy categories/organizations remain unmapped; no approval inferred",
      },
      {
        category: "media",
        state: "review-required",
        code: "FEATURED_MEDIA_REVIEW_REQUIRED",
        path: "staging.featured_media",
        message: "Featured media association/rights/delivery remain outside the body assembly",
      },
    ],
  },
  purpose: "development-review",
  display: {
    organizationLabel: "Foton",
    cover: {
      src: "/Caminhoes-Foton-Aumark-S-315-800x600.jpeg",
      alt: "Fila de caminhões Foton Aumark em pátio de concessionária",
      width: 800,
      height: 600,
    },
    basis:
      "Existing presentation-posts.ts Foton context, cover and alt; not final rights/relationship approval.",
  },
} satisfies ArticleReviewFixture;
