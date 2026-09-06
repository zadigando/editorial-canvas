import type { Post } from "../types";

/**
 * CONTEÚDO REAL DE APRESENTAÇÃO — não confundir com conteúdo de exemplo.
 *
 * As três matérias abaixo são artigos reais, já publicados publicamente
 * no site legado da MM Editorial (mmeditorial.com.br). Título, data,
 * cliente/categoria, imagem e resumo vêm do artigo real — nada aqui é
 * inventado ou fabricado.
 *
 * Ainda não passaram pelo fluxo de aprovação/migração da nova redação
 * (por isso `publicationApproved: false`, honestamente) e não são
 * conteúdo de exemplo de desenvolvimento (por isso `isSampleContent:
 * false`). `isPresentationContent: true` é o único motivo pelo qual
 * aparecem — um caminho de visibilidade próprio (ver
 * providers/local.ts), separado do interruptor de amostras, usado para
 * demonstrar como o Fluxo Editorial se comporta com material real antes
 * da migração formal. Fora de desenvolvimento ficam ocultos, como
 * qualquer outro conteúdo ainda não aprovado pela nova redação.
 *
 * Página de matéria completa ainda não existe nesta publicação — por
 * isso o corpo abaixo é só uma nota de origem, e a Home nunca linka
 * para estes itens (ver EditorialStream.tsx).
 */
export const presentationPosts: Post[] = [
  {
    id: "post-presentation-zf-sdcv",
    slug: "zf-demonstra-como-veiculos-comerciais-definidos-por-software-ja-geram-valor-para-os-clientes",
    title:
      "ZF demonstra como veículos comerciais definidos por software já geram valor para os clientes",
    status: "published",
    publicationApproved: false,
    isSampleContent: false,
    isPresentationContent: true,
    publishedAt: "2026-09-02",
    category: "ZF",
    summary:
      "Veículos comerciais definidos por software já geram valor mensurável para os clientes da ZF — mais disponibilidade, eficiência e segurança em operação.",
    cover: {
      src: "/2026-09-02_1_Imagem-principal-Veiculo-Comercial-Definido-por-Software-SdCV.jpg",
      alt: "Veículo comercial da ZF em rodovia, com sobreposição gráfica representando tecnologia definida por software",
      width: 748,
      height: 499,
    },
    featuredOnHome: true,
    homeOrder: 1,
    body: {
      version: 1,
      blocks: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Matéria publicada originalmente em mmeditorial.com.br. Página de artigo completa ainda não migrada para esta publicação.",
            },
          ],
        },
      ],
    },
  },
  {
    id: "post-presentation-zf-premio-ab-2026",
    slug: "zf-e-finalista-do-premio-automotive-business-2026",
    title: "ZF é finalista do Prêmio Automotive Business 2026",
    status: "published",
    publicationApproved: false,
    isSampleContent: false,
    isPresentationContent: true,
    publishedAt: "2026-09-02",
    category: "ZF",
    summary:
      "A ZF é finalista do Prêmio Automotive Business 2026 nas categorias Empresa do Ano e Liderança, pelo segundo ano consecutivo.",
    cover: {
      src: "/DIVULGACAO-800x600.jpg",
      alt: "Executivo da ZF em ambiente corporativo",
      width: 800,
      height: 600,
    },
    featuredOnHome: true,
    homeOrder: 2,
    body: {
      version: 1,
      blocks: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Matéria publicada originalmente em mmeditorial.com.br. Página de artigo completa ainda não migrada para esta publicação.",
            },
          ],
        },
      ],
    },
  },
  {
    id: "post-presentation-foton-rede",
    slug: "foton-amplia-rede-em-quase-130-e-chega-a-77-concessionarias-no-brasil",
    title: "Foton amplia rede em quase 130% e chega a 77 concessionárias no Brasil",
    status: "published",
    publicationApproved: false,
    isSampleContent: false,
    isPresentationContent: true,
    publishedAt: "2026-09-01",
    category: "Foton",
    summary:
      "A rede é abastecida pelo centro de distribuição da Foton em Itajaí (SC), com mais de 165 mil itens para o mercado de reposição.",
    cover: {
      src: "/Caminhoes-Foton-Aumark-S-315-800x600.jpeg",
      alt: "Fila de caminhões Foton Aumark em pátio de concessionária",
      width: 800,
      height: 600,
    },
    featuredOnHome: true,
    homeOrder: 3,
    body: {
      version: 1,
      blocks: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Matéria publicada originalmente em mmeditorial.com.br. Página de artigo completa ainda não migrada para esta publicação.",
            },
          ],
        },
      ],
    },
  },
];
