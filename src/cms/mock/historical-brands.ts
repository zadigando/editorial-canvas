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
  // GALERIA DE CLIENTES ATENDIDOS — Mauro explicitly wants the trajectory
  // proof to communicate the real VOLUME of companies/brands MM Editorial
  // has worked with, not just the small current-client roster (see
  // routes/index.tsx's Home Cases chapter for the earlier, separate
  // decision that made the same point about Cases). These 25 entries are
  // exact embedded image assets extracted from a client-provided MM
  // Editorial presentation's own "Galeria de clientes atendidos" slide —
  // copied/renamed only into `public/logos/`, never redrawn, recolored,
  // upscaled or otherwise altered (see public/logos/README.txt and
  // manifest.csv for the full presentation_source provenance of every
  // file). Dimensions below are the files' real, measured pixel
  // dimensions (`file <asset>`), never guessed.
  //
  // Brand names are deliberately conservative — exactly what the asset/
  // client material establishes, never expanded into a guessed legal
  // name or inferred corporate relationship (e.g. "ALL" stays "ALL",
  // "CBC" stays "CBC", "WABCO" stays "WABCO").
  //
  // None of these 25 names collide with an existing entry above or with
  // any currently persisted Organization (ACAV, FOTON, Grupo ZF,
  // Librelato, Grupo SVD) — the existing exact-name deduplication in
  // routes/index.tsx (`currentBrandNames.has(...)`) still protects
  // against a future collision automatically, with no change needed here.
  //
  // BMComm / Real Alliance: the source presentation embeds both brands
  // together in a single image (`bmcomm-real-alliance.jpeg`) — treated as
  // ONE marquee item with a combined display name, never split/cropped
  // into two fabricated logo files.
  {
    id: "brand-autodata",
    name: "Autodata",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 15,
    logo: { src: "/logos/autodata.png", alt: "Autodata", width: 127, height: 25 },
  },
  {
    id: "brand-volkswagen",
    name: "Volkswagen",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 16,
    logo: { src: "/logos/volkswagen.png", alt: "Volkswagen", width: 56, height: 56 },
  },
  {
    id: "brand-noma",
    name: "Noma",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 17,
    logo: { src: "/logos/noma.png", alt: "Noma", width: 109, height: 31 },
  },
  {
    id: "brand-mercedes-benz",
    name: "Mercedes-Benz",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 18,
    logo: { src: "/logos/mercedes-benz.png", alt: "Mercedes-Benz", width: 108, height: 72 },
  },
  {
    id: "brand-scania",
    name: "Scania",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 19,
    logo: { src: "/logos/scania.png", alt: "Scania", width: 97, height: 55 },
  },
  {
    id: "brand-america",
    name: "America",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 20,
    logo: { src: "/logos/america.png", alt: "America", width: 260, height: 78 },
  },
  {
    id: "brand-ibero",
    name: "Ibero",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 21,
    logo: { src: "/logos/ibero.png", alt: "Ibero", width: 271, height: 62 },
  },
  {
    id: "brand-corghi-brasil",
    name: "Corghi Brasil",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 22,
    logo: { src: "/logos/corghi-brasil.png", alt: "Corghi Brasil", width: 134, height: 81 },
  },
  {
    id: "brand-cbc",
    name: "CBC",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 23,
    logo: { src: "/logos/cbc.png", alt: "CBC", width: 190, height: 166 },
  },
  // Assobens: previously pending without a real asset (see the IVECO note
  // above at the top of this file) — this presentation extraction
  // finally supplies one, so it enters as a real historical brand now.
  {
    id: "brand-assobens",
    name: "Assobens",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 24,
    logo: { src: "/logos/assobens.jpeg", alt: "Assobens", width: 214, height: 93 },
  },
  {
    id: "brand-caravana-siga-bem",
    name: "Caravana Siga Bem",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 25,
    logo: {
      src: "/logos/caravana-siga-bem.png",
      alt: "Caravana Siga Bem",
      width: 197,
      height: 104,
    },
  },
  {
    id: "brand-medicina-nacional",
    name: "Medicina Nacional",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 26,
    logo: {
      src: "/logos/medicina-nacional.png",
      alt: "Medicina Nacional",
      width: 257,
      height: 131,
    },
  },
  {
    id: "brand-wabco",
    name: "WABCO",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 27,
    logo: { src: "/logos/wabco.png", alt: "WABCO", width: 113, height: 38 },
  },
  {
    id: "brand-grupo-cometa",
    name: "Grupo Cometa",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 28,
    logo: { src: "/logos/grupo-cometa.png", alt: "Grupo Cometa", width: 103, height: 37 },
  },
  {
    id: "brand-brazil-road-expo-2012",
    name: "Brazil Road Expo 2012",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 29,
    logo: {
      src: "/logos/brazil-road-expo-2012.png",
      alt: "Brazil Road Expo 2012",
      width: 92,
      height: 42,
    },
  },
  {
    id: "brand-dotta-atelie",
    name: "Dotta Ateliê",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 30,
    logo: { src: "/logos/dotta-atelie.png", alt: "Dotta Ateliê", width: 63, height: 42 },
  },
  {
    id: "brand-petra-engenharia",
    name: "Petra Engenharia",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 31,
    logo: { src: "/logos/petra-engenharia.png", alt: "Petra Engenharia", width: 104, height: 34 },
  },
  {
    id: "brand-rodomodal",
    name: "Rodomodal",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 32,
    logo: { src: "/logos/rodomodal.png", alt: "Rodomodal", width: 112, height: 25 },
  },
  {
    id: "brand-clarion-events",
    name: "Clarion Events",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 33,
    logo: { src: "/logos/clarion-events.png", alt: "Clarion Events", width: 223, height: 138 },
  },
  {
    id: "brand-fontaine-international-brasil",
    name: "Fontaine International do Brasil",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 34,
    logo: {
      src: "/logos/fontaine-international-brasil.png",
      alt: "Fontaine International do Brasil",
      width: 205,
      height: 131,
    },
  },
  // Combined source image — see the "BMComm / Real Alliance" note above
  // this batch's comment block: ONE marquee item, never split into two.
  {
    id: "brand-bmcomm-real-alliance",
    name: "BMComm / Real Alliance",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 35,
    logo: {
      src: "/logos/bmcomm-real-alliance.jpeg",
      alt: "BMComm / Real Alliance",
      width: 635,
      height: 195,
    },
  },
  {
    id: "brand-lustres-projeto",
    name: "Lustres Projeto",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 36,
    logo: { src: "/logos/lustres-projeto.png", alt: "Lustres Projeto", width: 329, height: 56 },
  },
  {
    id: "brand-all",
    name: "ALL",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 37,
    logo: { src: "/logos/all.png", alt: "ALL", width: 214, height: 214 },
  },
  {
    id: "brand-brasil-fretes",
    name: "Brasil Fretes",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 38,
    logo: { src: "/logos/brasil-fretes.png", alt: "Brasil Fretes", width: 274, height: 120 },
  },
  {
    id: "brand-sociedade-brasileira-dermatologia",
    name: "Sociedade Brasileira de Dermatologia",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 39,
    logo: {
      src: "/logos/sociedade-brasileira-dermatologia.png",
      alt: "Sociedade Brasileira de Dermatologia",
      width: 152,
      height: 158,
    },
  },
  // Hotel Don Raúl / Horizonte Turismo — real client-provided assets added
  // to `public/logos/`, never redrawn/recolored. Dimensions are the files'
  // real, measured pixel dimensions (`file <asset>`), never guessed. Same
  // isPresentationContent/publicationApproved semantics as the rest of this
  // trajectory batch; not current clients, no Organization records touched.
  {
    id: "brand-hotel-don-raul",
    name: "Hotel Don Raúl",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 40,
    logo: { src: "/logos/FAV-HDonRaul.png", alt: "Hotel Don Raúl", width: 512, height: 512 },
  },
  {
    id: "brand-horizonte-turismo",
    name: "Horizonte Turismo",
    status: "published",
    publicationApproved: false,
    isPresentationContent: true,
    order: 41,
    logo: {
      src: "/logos/horizonte-turismo.png",
      alt: "Horizonte Turismo",
      width: 736,
      height: 164,
    },
  },
];
