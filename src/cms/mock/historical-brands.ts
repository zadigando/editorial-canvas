import type { HistoricalBrand } from "../types";

/**
 * MARCAS HISTÓRICAS — prova de trajetória, não vitrine de clientes
 * atuais. Cada logo abaixo é um arquivo real, recortado da faixa de
 * marcas do site antigo da MM (mmeditorial.com.br) e copiado para
 * `public/logos/historical/` — nada hotlinkado, nada inventado. A
 * Iveco é histórica também, mas fica de fora por decisão explícita da
 * cliente: não deve ser destacada na Home evoluída.
 *
 * `isPresentationContent: true` (não `isSampleContent`) é a escolha
 * deliberada aqui: isto é material real, já sourced e normalizado do
 * site antigo — não uma amostra fabricada de desenvolvimento. O portão
 * `isPresentationContent` (ver SHOW_PRESENTATION_CONTENT em
 * cms/providers/local.ts) torna o trilho visível em desenvolvimento E em
 * builds explicitamente gerados com VITE_PRESENTATION_MODE=true (revisão
 * da cliente), e ausente por completo em produção final até aprovação
 * explícita — sem precisar (nem afrouxar) o portão de amostra que o
 * resto do CMS usa para fixtures inventadas.
 */
export const mockHistoricalBrands: HistoricalBrand[] = [
  {
    id: "brand-zf",
    name: "ZF",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 1,
    logo: { src: "/logos/historical/zf.png", alt: "ZF", width: 99, height: 99 },
  },
  {
    id: "brand-trw",
    name: "TRW",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 2,
    logo: { src: "/logos/historical/trw.png", alt: "TRW", width: 136, height: 56 },
  },
  {
    id: "brand-foton",
    name: "Foton",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 3,
    logo: { src: "/logos/historical/foton.png", alt: "Foton", width: 375, height: 320 },
  },
  {
    id: "brand-librelato",
    name: "Librelato",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 4,
    logo: { src: "/logos/historical/librelato.png", alt: "Librelato", width: 174, height: 100 },
  },
  {
    id: "brand-becomex",
    name: "Becomex",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 5,
    logo: { src: "/logos/historical/becomex.png", alt: "Becomex", width: 222, height: 46 },
  },
];
