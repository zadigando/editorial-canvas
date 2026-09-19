import type { HistoricalBrand } from "../types";

/**
 * MARCAS HISTÓRICAS — prova de trajetória, não vitrine de clientes
 * atuais. Cada logo abaixo é um arquivo real, recortado da faixa de
 * marcas do site antigo da MM (mmeditorial.com.br) e copiado para
 * `public/logos/historical/` — nada hotlinkado, nada inventado.
 *
 * IVECO — decisão anterior SUPERADA: a versão anterior deste arquivo
 * excluía a Iveco por decisão explícita da cliente. No fechamento ABAV,
 * Marcel pediu explicitamente a inclusão da Iveco (junto de Toyota e
 * Assobens) próxima ao início do grupo histórico. A Iveco reaproveita o
 * asset já existente em `public/logos/cl_iveco_01.jpg` (recortado no
 * site antigo, nunca redesenhado); `order: 0` a coloca antes de ZF/TRW/
 * etc. Toyota — pendente na época por falta de asset — finalmente entra
 * abaixo, junto de Grupo Malabar e UOL, assim que os três arquivos
 * reais chegaram ao repositório (commit "NEW LOGOS"); Assobens
 * permanece sem asset — ver PENDING_CONTENT.md.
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
 *
 * AUDITORIA DA COMMIT "ADD: Logos" (0b725a63) — arquivos brutos em
 * `public/logos/*.{png,jpg}`, inspecionados visualmente um a um, nunca só
 * pelo nome do arquivo:
 * - Becomex-01-e1593097721657.png, cl_trw_01.jpg, zf_logo_ok.png,
 *   logo_librelato.png, FOTON-Monochrome-Logo-vertical.png: a mesma marca
 *   já presente abaixo (Becomex/TRW/ZF/Librelato/Foton), em versão
 *   alternativa — os PNGs já normalizados aqui (fundo transparente) são
 *   iguais ou superiores em qualidade; nenhum foi substituído.
 * - cl_iveco_01.jpg: IVECO, claramente identificável — usada diretamente
 *   abaixo (ver nota acima); nunca redesenhada/recortada de novo.
 * - cl_ftp_01.jpg, cl_ma8_01.jpg, svd.png, download-e1593097564973.png:
 *   quatro marcas novas, claramente identificáveis (não por suposição a
 *   partir do nome do arquivo) — FPT (Powertrain Technologies), MA8
 *   (Management Consulting Group), Grupo SVD e TE Connectivity —
 *   recortadas para `public/logos/historical/{fpt,ma8,svd,
 *   te-connectivity}.png` preservando a arte original (nenhum redesenho/
 *   recoloração; MA8 e TE Connectivity mantêm o próprio fundo colorido
 *   da marca, que faz parte da peça de origem, não uma escolha da MM).
 */
export const mockHistoricalBrands: HistoricalBrand[] = [
  {
    id: "brand-iveco",
    name: "Iveco",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 0,
    logo: { src: "/logos/cl_iveco_01.jpg", alt: "Iveco", width: 200, height: 150 },
  },
  // ZF — SUPERADA, mesmo padrão da nota IVECO acima: existia aqui como
  // marca histórica ("ZF", brand-zf) desde antes de ZF se tornar cliente
  // real. Hoje ZF é uma das 5 Organizations atuais persistidas — ver
  // PENDING_CONTENT.md §"/clientes": "5 current Organizations (ACAV, FOTON,
  // Grupo ZF, Librelato, Grupo SVD)". A DEDUPLICAÇÃO em routes/index.tsx
  // (currentBrandNames.has(brand.name.toLowerCase())) compara por nome
  // EXATO — "grupo zf" (nome oficial persistido do cliente) nunca bate
  // contra "zf" (nome deste registro histórico), então os dois apareciam
  // lado a lado no mesmo trilho como duas logos ZF distintas. A causa raiz
  // é essa divergência de nome entre duas fontes de dados independentes
  // (Organization real em D1 vs. este mock estático) — nunca um bug de
  // renderização. Corrigido na camada mais estreita possível: removendo
  // esta entrada agora redundante (não um algoritmo de deduplicação fuzzy,
  // que poderia fundir indevidamente marcas distintas com nomes parecidos)
  // — nunca tocando o nome real da Organization "Grupo ZF" persistida,
  // que é conteúdo de cliente fora do escopo desta tarefa.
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
  {
    id: "brand-fpt",
    name: "FPT",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 6,
    logo: {
      src: "/logos/historical/fpt.png",
      alt: "FPT Powertrain Technologies",
      width: 193,
      height: 66,
    },
  },
  {
    id: "brand-ma8",
    name: "MA8",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 7,
    logo: {
      src: "/logos/historical/ma8.png",
      alt: "MA8 Management Consulting Group",
      width: 200,
      height: 56,
    },
  },
  {
    id: "brand-svd",
    name: "SVD",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 8,
    logo: { src: "/logos/historical/svd.png", alt: "Grupo SVD", width: 171, height: 77 },
  },
  {
    id: "brand-te-connectivity",
    name: "TE Connectivity",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 9,
    logo: {
      src: "/logos/historical/te-connectivity.png",
      alt: "TE Connectivity",
      width: 206,
      height: 111,
    },
  },
  // Toyota/Grupo Malabar/UOL — reais, adicionados a `public/logos/` em
  // commits separados ("NEW LOGOS"), nunca recortados/redesenhados aqui.
  // Toyota finalmente sai do estado "sem asset" documentado em
  // PENDING_CONTENT.md §3.1 (pedido desde o fechamento ABAV, junto de
  // Iveco). Usados diretamente da raiz de `public/logos/` (mesmo padrão
  // de `cl_iveco_01.jpg` para a Iveco) — não movidos para
  // `public/logos/historical/`, para não reescrever o caminho de um
  // arquivo que não foi tocado por esta tarefa.
  {
    id: "brand-toyota",
    name: "Toyota",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 10,
    logo: { src: "/logos/toyota.png", alt: "Toyota", width: 286, height: 235 },
  },
  // Nome do arquivo (`foton-malabar.webp`) reflete a peça de origem: a
  // marca da Grupo Malabar em conjunto com a Foton (revenda/parceria),
  // não um logo da própria Foton — Foton já tem sua própria entrada
  // (`brand-foton`) acima, então nenhuma duplicata é criada.
  //
  // Visibility follow-up (Marcel): a peça original é arte branca sobre
  // transparência (pensada para um fundo escuro) — invisível como
  // fornecida sobre o fundo claro do marquee. `invertLogo: true` aplica
  // só a esta entrada o tratamento de renderização que resolve isso (ver
  // LogoItem em LogoMarquee.tsx) — o arquivo em si nunca foi editado/
  // recortado/recolorido.
  {
    id: "brand-grupo-malabar",
    name: "Grupo Malabar",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 11,
    logo: { src: "/logos/foton-malabar.webp", alt: "Grupo Malabar", width: 4647, height: 789 },
    invertLogo: true,
  },
  {
    id: "brand-uol",
    name: "UOL",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 12,
    logo: { src: "/logos/UOL_logo.png", alt: "UOL", width: 627, height: 232 },
  },
  // Grupo ZF volta ao trilho (Marcel, pedido explícito) — desta vez
  // nomeada exatamente "Grupo ZF", o MESMO nome da Organization real/
  // atual persistida (ver a nota "SUPERADA" acima: a entrada antiga,
  // "ZF" — nome divergente —, escapava da deduplicação por nome exato em
  // routes/index.tsx e produzia duas logos ZF lado a lado; foi removida
  // por isso). Nomear esta entrada IGUAL ao nome real da Organization
  // garante que, se/quando "Grupo ZF" ganhar uma logo nativa própria, a
  // deduplicação já existente (`currentBrandNames.has(...)`) remove esta
  // entrada histórica automaticamente — sem repetir o mesmo bug. Asset:
  // `zf_logo_ok.png`, já existente no repositório desde a commit "ADD:
  // Logos" (nunca recortado/redesenhado aqui).
  {
    id: "brand-grupo-zf",
    name: "Grupo ZF",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 13,
    logo: { src: "/logos/zf_logo_ok.png", alt: "Grupo ZF", width: 200, height: 150 },
  },
  // ACAV — cliente atual real (ver PENDING_CONTENT.md §"/clientes": "5
  // current Organizations (ACAV, FOTON, Grupo ZF, Librelato, Grupo
  // SVD)"), sem logo nativa carregada na Organization persistida ainda.
  // Asset real fornecido por Marcel, adicionado a `public/logos/acav.png`
  // — nunca recortado/redesenhado. Nomeada exatamente "ACAV" (nome real
  // da Organization), mesma lógica de segurança de deduplicação futura
  // aplicada acima ao Grupo ZF.
  {
    id: "brand-acav",
    name: "ACAV",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 14,
    logo: { src: "/logos/acav.png", alt: "ACAV", width: 200, height: 100 },
  },
];
