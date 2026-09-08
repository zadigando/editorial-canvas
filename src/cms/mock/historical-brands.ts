import type { HistoricalBrand } from "../types";

/**
 * MARCAS HISTÓRICAS — prova de trajetória, não vitrine de clientes
 * atuais. Cada logo abaixo é um arquivo real, recortado da faixa de
 * marcas do site antigo da MM (mmeditorial.com.br) e copiado para
 * `public/logos/historical/` — nada hotlinkado, nada inventado. A
 * Iveco é histórica também, mas fica de fora por decisão explícita da
 * cliente: não deve ser destacada na Home evoluída.
 *
 * `publicationApproved: false` / `isSampleContent: true` seguem o mesmo
 * portão do resto do CMS — o trilho correspondente (LogoMarquee) fica
 * ausente por completo em produção até aprovação explícita, e visível
 * em desenvolvimento para validação visual.
 */
export const mockHistoricalBrands: HistoricalBrand[] = [
  {
    id: "brand-zf",
    name: "ZF",
    status: "published",
    publicationApproved: false,
    isSampleContent: true,
    order: 1,
    logo: { src: "/logos/historical/zf.png", alt: "ZF", width: 99, height: 99 },
  },
  {
    id: "brand-trw",
    name: "TRW",
    status: "published",
    publicationApproved: false,
    isSampleContent: true,
    order: 2,
    logo: { src: "/logos/historical/trw.png", alt: "TRW", width: 136, height: 56 },
  },
  {
    id: "brand-foton",
    name: "Foton",
    status: "published",
    publicationApproved: false,
    isSampleContent: true,
    order: 3,
    logo: { src: "/logos/historical/foton.png", alt: "Foton", width: 375, height: 320 },
  },
  {
    id: "brand-librelato",
    name: "Librelato",
    status: "published",
    publicationApproved: false,
    isSampleContent: true,
    order: 4,
    logo: { src: "/logos/historical/librelato.png", alt: "Librelato", width: 174, height: 100 },
  },
  {
    id: "brand-becomex",
    name: "Becomex",
    status: "published",
    publicationApproved: false,
    isSampleContent: true,
    order: 5,
    logo: { src: "/logos/historical/becomex.png", alt: "Becomex", width: 222, height: 46 },
  },
];
