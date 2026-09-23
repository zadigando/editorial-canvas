/**
 * MM EDITORIAL — ORGANIZATIONS BULK MIGRATION, PHASE 2A — FROZEN MANIFEST.
 *
 * The one and only write set this importer may ever act on: exactly 21
 * CREATE rows plus exactly one UPDATE_EXISTING rule (FPT Industrial's
 * sector). Every value below is owner-approved and copied verbatim — do not
 * "improve" copy, normalize sectors, invent relationship dates, or add rows.
 * Any edit here changes the canonical manifest SHA-256, which the deployed
 * temporary Worker (ORGANIZATION_IMPORT_MANIFEST_SHA) and the operator's
 * explicit `--confirm` both pin — so an edit can never silently reach
 * production.
 *
 * Pure module: no D1/R2/Cloudflare/filesystem surface. Imported identically
 * by the local client (client-cli.ts) and the temporary Worker (worker.ts),
 * so both sides compute the same SHA independently from the same source.
 */
import { contentFingerprint } from "../../src/content/fingerprint.ts";
import { nativeMediaId } from "../../src/server/editorial/media/identity.ts";

export const MANIFEST_SCHEMA_VERSION = 1;
export const MANIFEST_PHASE = "organizations-bulk-migration/phase-2a";

export type ManifestLogoMimeType = "image/png" | "image/jpeg";

export type CreateRow = {
  sourceBrandId: string;
  name: string;
  slug: string;
  sector: string;
  summary: string;
  logo: {
    /** Repository-relative path of the exact approved asset. */
    sourcePath: string;
    mimeType: ManifestLogoMimeType;
    width: number;
    height: number;
    byteSize: number;
    /** SHA-256 of the exact approved bytes (lowercase hex). */
    sha256: string;
    alt: string;
  };
};

/** Deep-frozen: no request, test or caller can mutate approved values. */
const row = (value: CreateRow): CreateRow =>
  Object.freeze({ ...value, logo: Object.freeze({ ...value.logo }) });

/** Deterministic manifest order == apply order. */
export const CREATE_ROWS: readonly CreateRow[] = Object.freeze([
  row({
    sourceBrandId: "brand-becomex",
    name: "Becomex",
    slug: "becomex",
    sector: "Consultoria e Tecnologia",
    summary:
      "Empresa brasileira de consultoria e tecnologia para processos fiscais, tributários, aduaneiros e de comércio exterior.",
    logo: {
      sourcePath: "public/logos/historical/becomex.png",
      mimeType: "image/png",
      width: 222,
      height: 46,
      byteSize: 7077,
      sha256: "20a31a335c1dd740d5a0ca997dfca9a980500fb2e60d569b2e31e312c3bd6b36",
      alt: "Becomex",
    },
  }),
  row({
    sourceBrandId: "brand-ma8",
    name: "MA8 Consulting",
    slug: "ma8-consulting",
    sector: "Consultoria",
    summary:
      "Consultoria estratégica especializada em gestão, governança, inteligência de mercado e desenvolvimento de redes de concessionárias.",
    logo: {
      sourcePath: "public/logos/historical/ma8.png",
      mimeType: "image/png",
      width: 200,
      height: 56,
      byteSize: 14515,
      sha256: "8cf4980c24ca8512789efabd7f068f36cee29fde6ad6321e4cb6807ff9a41c09",
      alt: "MA8 Consulting",
    },
  }),
  row({
    sourceBrandId: "brand-te-connectivity",
    name: "TE Connectivity",
    slug: "te-connectivity",
    sector: "Tecnologia Industrial",
    summary:
      "Empresa global de tecnologia industrial que desenvolve conectores, sensores e soluções de conectividade para diferentes setores.",
    logo: {
      sourcePath: "public/logos/historical/te-connectivity.png",
      mimeType: "image/png",
      width: 206,
      height: 111,
      byteSize: 14266,
      sha256: "b7b6c2723e92a01746347650fe907c5315414aa5ca6d64b55e4b0ab425f727e4",
      alt: "TE Connectivity",
    },
  }),
  row({
    sourceBrandId: "brand-toyota",
    name: "Toyota",
    slug: "toyota",
    sector: "Automotivo",
    summary:
      "Fabricante de veículos com atuação no mercado brasileiro e portfólio de automóveis, utilitários e soluções de mobilidade.",
    logo: {
      sourcePath: "public/logos/toyota.png",
      mimeType: "image/png",
      width: 286,
      height: 235,
      byteSize: 21728,
      sha256: "d6e077ea09e350503eb24fae0d88dd2edaaf9b1574fe1230d5f01923d246b1dc",
      alt: "Toyota",
    },
  }),
  row({
    sourceBrandId: "brand-uol",
    name: "UOL",
    slug: "uol",
    sector: "Tecnologia e Mídia",
    summary:
      "Empresa brasileira de tecnologia e conteúdo digital, com serviços de informação, publicidade, hospedagem e soluções para negócios.",
    logo: {
      sourcePath: "public/logos/UOL_logo.png",
      mimeType: "image/png",
      width: 627,
      height: 232,
      byteSize: 15907,
      sha256: "33f5e3ee02584c82cda6d0f7784ec224c5b1ee2c5d0096401f830ac76194e0ee",
      alt: "UOL",
    },
  }),
  row({
    sourceBrandId: "brand-autodata",
    name: "AutoData",
    slug: "autodata",
    sector: "Mídia",
    summary:
      "Editora e plataforma de informação especializada na indústria automotiva e nos negócios do setor no Brasil.",
    logo: {
      sourcePath: "public/logos/autodata.png",
      mimeType: "image/png",
      width: 127,
      height: 25,
      byteSize: 5116,
      sha256: "8552c4493328ae9072b1eed892984d67429f5a908e499f61d4d18301d6b0c828",
      alt: "AutoData",
    },
  }),
  row({
    sourceBrandId: "brand-volkswagen",
    name: "Volkswagen",
    slug: "volkswagen",
    sector: "Automotivo",
    summary:
      "Fabricante de veículos com operação industrial e comercial no Brasil, voltada a automóveis e soluções de mobilidade.",
    logo: {
      sourcePath: "public/logos/volkswagen.png",
      mimeType: "image/png",
      width: 56,
      height: 56,
      byteSize: 4839,
      sha256: "290cc6e5a2bca5984721912da4738c2c7cc44770ba58cd61e16e9f8fb8b82fad",
      alt: "Volkswagen",
    },
  }),
  row({
    sourceBrandId: "brand-noma",
    name: "Noma",
    slug: "noma",
    sector: "Transporte",
    summary:
      "Fabricante brasileira de implementos rodoviários para o transporte de cargas, com rede de distribuição e pós-venda.",
    logo: {
      sourcePath: "public/logos/noma.png",
      mimeType: "image/png",
      width: 109,
      height: 31,
      byteSize: 3874,
      sha256: "080c8190dd1d5339eeb6fb0c34697e90c806073a9d7d5fa869d199be4eeb2230",
      alt: "Noma",
    },
  }),
  row({
    sourceBrandId: "brand-mercedes-benz",
    name: "Mercedes-Benz",
    slug: "mercedes-benz",
    sector: "Automotivo",
    summary:
      "Fabricante de veículos comerciais e automóveis, com atuação no Brasil em caminhões, ônibus, vans e soluções de mobilidade.",
    logo: {
      sourcePath: "public/logos/mercedes-benz.png",
      mimeType: "image/png",
      width: 108,
      height: 72,
      byteSize: 2491,
      sha256: "90112786273b7b723a294785b3070f1244a7cb0f8983bd3bd958fa753cf37e9e",
      alt: "Mercedes-Benz",
    },
  }),
  row({
    sourceBrandId: "brand-scania",
    name: "Scania",
    slug: "scania",
    sector: "Automotivo",
    summary:
      "Fabricante de caminhões, ônibus, motores e soluções para transporte e operações industriais.",
    logo: {
      sourcePath: "public/logos/scania.png",
      mimeType: "image/png",
      width: 97,
      height: 55,
      byteSize: 1888,
      sha256: "91f13c3e2801c92d429f94080404885ca84ec955376b07f9fd5a4e71222fa392",
      alt: "Scania",
    },
  }),
  row({
    sourceBrandId: "brand-ibero",
    name: "Ibero",
    slug: "ibero",
    sector: "Indústria Automotiva",
    summary:
      "Grupo industrial brasileiro que fornece eixos, suspensões e outros componentes para implementos rodoviários e veículos pesados.",
    logo: {
      sourcePath: "public/logos/ibero.png",
      mimeType: "image/png",
      width: 271,
      height: 62,
      byteSize: 26554,
      sha256: "e90cc880fd3a3fc42c2c1a974639f673e782821958a9655bd24bc93931fc2d67",
      alt: "Ibero",
    },
  }),
  row({
    sourceBrandId: "brand-corghi-brasil",
    name: "Corghi Brasil",
    slug: "corghi-brasil",
    sector: "Automotivo",
    summary:
      "Empresa fornecedora de equipamentos, peças, treinamento e manutenção para oficinas, centros automotivos e serviços de pneus.",
    logo: {
      sourcePath: "public/logos/corghi-brasil.png",
      mimeType: "image/png",
      width: 134,
      height: 81,
      byteSize: 14679,
      sha256: "676c2fbe0ca3fb7ff5d79fb64a426588d120a610118165f851cdef49e350a9d5",
      alt: "Corghi Brasil",
    },
  }),
  row({
    sourceBrandId: "brand-cbc",
    name: "CBC Negócios",
    slug: "cbc-negocios",
    sector: "Agronegócio",
    summary:
      "Plataforma digital criada para intermediar a compra e a venda de commodities e insumos agrícolas entre participantes do agronegócio.",
    logo: {
      sourcePath: "public/logos/cbc.png",
      mimeType: "image/png",
      width: 190,
      height: 166,
      byteSize: 8148,
      sha256: "605f8826a2d8033ac03743326185301e2dbf61f613f8c2218d6c53f7db17aac1",
      alt: "CBC — Central Brasileira de Comercialização",
    },
  }),
  row({
    sourceBrandId: "brand-assobens",
    name: "Assobens",
    slug: "assobens",
    sector: "Automotivo",
    summary:
      "Associação que congrega a rede brasileira de concessionários de caminhões, ônibus e vans Mercedes-Benz.",
    logo: {
      sourcePath: "public/logos/assobens.jpeg",
      mimeType: "image/jpeg",
      width: 214,
      height: 93,
      byteSize: 34314,
      sha256: "d09d547b4a93bdf85a3862507bffde3146efc601a8f4f6eac950a3e149d38f7c",
      alt: "Assobens",
    },
  }),
  row({
    sourceBrandId: "brand-medicina-nacional",
    name: "Medicina Nacional",
    slug: "medicina-nacional",
    sector: "Saúde",
    summary:
      "Empresa brasileira de distribuição de instrumentos e materiais médicos, cirúrgicos, hospitalares e laboratoriais.",
    logo: {
      sourcePath: "public/logos/medicina-nacional.png",
      mimeType: "image/png",
      width: 257,
      height: 131,
      byteSize: 30322,
      sha256: "24aed6e02809f48a4b2e24150b6ad6b48fb8343b09378c3d1e8b7c2881613034",
      alt: "Medicina Nacional",
    },
  }),
  row({
    sourceBrandId: "brand-grupo-cometa",
    name: "Grupo Cometa",
    slug: "grupo-cometa",
    sector: "Automotivo",
    summary:
      "Grupo empresarial com atuação em concessionárias de veículos, peças, assistência técnica e atividades agropecuárias.",
    logo: {
      sourcePath: "public/logos/grupo-cometa.png",
      mimeType: "image/png",
      width: 103,
      height: 37,
      byteSize: 2831,
      sha256: "f522cb56163daf7fb5e56728e8e4c99bb96a9a18005dfca616a07012c53c6b6d",
      alt: "Grupo Cometa",
    },
  }),
  row({
    sourceBrandId: "brand-dotta-atelie",
    name: "Dotta Ateliê",
    slug: "dotta-atelie",
    sector: "Arte e Cultura",
    summary:
      "Ateliê brasileiro dedicado à produção de arte automotiva hiper-realista e obras inspiradas no universo dos veículos.",
    logo: {
      sourcePath: "public/logos/dotta-atelie.png",
      mimeType: "image/png",
      width: 63,
      height: 42,
      byteSize: 5109,
      sha256: "905ca504499e2186790fa861d412cefb16c4cebdcbb2f9333e6a13b8bb729ac5",
      alt: "Dotta Ateliê",
    },
  }),
  row({
    sourceBrandId: "brand-fontaine-international-brasil",
    name: "Fontaine International do Brasil",
    slug: "fontaine-international-do-brasil",
    sector: "Indústria Automotiva",
    summary:
      "Fabricante de componentes para veículos comerciais, com foco em sistemas de quinta roda e conexão entre cavalo mecânico e semirreboque.",
    logo: {
      sourcePath: "public/logos/fontaine-international-brasil.png",
      mimeType: "image/png",
      width: 205,
      height: 131,
      byteSize: 27218,
      sha256: "7a7411fbf025d9a924f5966e7cdd8a46361f2e84779fea2dd674f8a68bb72788",
      alt: "Fontaine International do Brasil",
    },
  }),
  row({
    sourceBrandId: "brand-lustres-projeto",
    name: "Lustres Projeto",
    slug: "lustres-projeto",
    sector: "Indústria",
    summary:
      "Fabricante histórica brasileira de luminárias e equipamentos de iluminação para aplicações internas e externas.",
    logo: {
      sourcePath: "public/logos/lustres-projeto.png",
      mimeType: "image/png",
      width: 329,
      height: 56,
      byteSize: 37010,
      sha256: "bfc3bd0474a126b6671fbfbd760b4523ed96a911bf9b259a70b771be7d1a17eb",
      alt: "Lustres Projeto",
    },
  }),
  row({
    sourceBrandId: "brand-all",
    name: "ALL — América Latina Logística",
    slug: "all-america-latina-logistica",
    sector: "Logística",
    summary:
      "Antiga empresa brasileira de logística ferroviária e transporte de cargas, posteriormente incorporada à Rumo.",
    logo: {
      sourcePath: "public/logos/all.png",
      mimeType: "image/png",
      width: 214,
      height: 214,
      byteSize: 5606,
      sha256: "64d3dfa54668403163eeb6d4e540c4a9e551d416ad9e267df0dc8844dd09e69c",
      alt: "ALL — América Latina Logística",
    },
  }),
  row({
    sourceBrandId: "brand-sociedade-brasileira-dermatologia",
    name: "Sociedade Brasileira de Dermatologia",
    slug: "sociedade-brasileira-de-dermatologia",
    sector: "Saúde",
    summary:
      "Associação médica dedicada ao desenvolvimento científico, à formação profissional e à difusão de informação em dermatologia no Brasil.",
    logo: {
      sourcePath: "public/logos/sociedade-brasileira-dermatologia.png",
      mimeType: "image/png",
      width: 152,
      height: 158,
      byteSize: 38028,
      sha256: "d6b1c5c63ff0254cb45b21cc9e08df2f6a485319d50c4753c282e8282eeee55d",
      alt: "Sociedade Brasileira de Dermatologia",
    },
  }),
]);

/** The only UPDATE_EXISTING operation. Reuses the live record — its content
 * ID is resolved at runtime, never hard-coded. */
export const FPT_UPDATE_RULE = Object.freeze({
  operation: "UPDATE_EXISTING" as const,
  sourceBrandId: "brand-fpt-industrial",
  name: "FPT Industrial",
  slug: "fpt-industrial",
  requiredRelationshipStatus: "historical" as const,
  field: "sector" as const,
  targetSector: "Automotivo",
});

/** Owner-confirmed production baseline: exactly these 10 Organizations. */
export const BASELINE_ORGANIZATION_NAMES: readonly string[] = Object.freeze([
  "ACAV",
  "Clarion Events",
  "FOTON",
  "FPT Industrial",
  "Grupo SVD",
  "Grupo ZF",
  "Horizonte Turismo",
  "Hotel Don Raúl",
  "Iveco",
  "Librelato",
]);

/** Must remain exactly `current`; never written by this importer. */
export const LOCKED_CURRENT_NAMES: readonly string[] = Object.freeze([
  "ACAV",
  "FOTON",
  "Grupo ZF",
  "Librelato",
  "Grupo SVD",
]);

/** Existing historical Organizations preserved as-is (no Phase 2A write). */
export const KEEP_AS_IS_HISTORICAL_NAMES: readonly string[] = Object.freeze([
  "Clarion Events",
  "Horizonte Turismo",
  "Hotel Don Raúl",
  "Iveco",
]);

/** Explicitly OUTSIDE the write set — listed only so tests (and the
 * manifest SHA) prove none of them can ever enter it. */
export const REVIEW_BRAND_NAMES: readonly string[] = Object.freeze([
  "TRW",
  "WABCO",
  "Grupo Malabar",
  "America",
  "Petra Engenharia",
  "Rodomodal",
  "BMComm / Real Alliance",
  "Brasil Fretes",
]);
export const EXCLUDED_BRAND_NAMES: readonly string[] = Object.freeze([
  "Caravana Siga Bem",
  "Brazil Road Expo 2012",
]);

export function mediaIdForRow(createRow: CreateRow): string {
  return nativeMediaId(createRow.logo.sha256);
}

/** Canonical, deterministic representation of all 22 operations and the
 * guard sets they depend on. Serialized via canonicalContentJson (sorted
 * object keys, meaningful array order) inside contentFingerprint. */
export function canonicalManifest() {
  return {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    phase: MANIFEST_PHASE,
    operations: [
      ...CREATE_ROWS.map((createRow) => ({
        operation: "CREATE",
        sourceBrandId: createRow.sourceBrandId,
        name: createRow.name,
        slug: createRow.slug,
        sector: createRow.sector,
        summary: createRow.summary,
        relationshipStatus: "historical",
        periodStart: "",
        periodEnd: "",
        body: "canonical-empty-organization-body",
        highlights: [],
        logo: { ...createRow.logo, mediaId: mediaIdForRow(createRow) },
      })),
      { ...FPT_UPDATE_RULE },
    ],
    baseline: [...BASELINE_ORGANIZATION_NAMES],
    lockedCurrent: [...LOCKED_CURRENT_NAMES],
    keepAsIsHistorical: [...KEEP_AS_IS_HISTORICAL_NAMES],
    notImported: { review: [...REVIEW_BRAND_NAMES], exclude: [...EXCLUDED_BRAND_NAMES] },
  };
}

/** Deterministic SHA-256 of canonicalManifest(). Recomputed on every call
 * (cheap) — deliberately no module-level memo, so the tool holds no mutable
 * state across requests. */
export function computeManifestSha256(): Promise<string> {
  return contentFingerprint(canonicalManifest());
}

export function findCreateRow(sourceBrandId: string): CreateRow | undefined {
  return CREATE_ROWS.find((candidate) => candidate.sourceBrandId === sourceBrandId);
}

/** Case-insensitive exact-name key (trimmed; Unicode-normalized so a
 * composed/decomposed "ê" never splits one name into two). */
export function nameKey(name: string): string {
  return name.normalize("NFC").trim().toLocaleLowerCase("pt-BR");
}
