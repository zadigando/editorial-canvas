import type { SampleEntry } from "./contracts.ts";

export const SOURCE_SITE = "https://mmeditorial.com.br/";
const release = {
  status: "confirmed",
  kind: "release",
  basis:
    "Explicit probe mapping of the three known corporate press stories; not new-site publication approval.",
} as const;
const proposedRelease = {
  status: "proposed",
  kind: "release",
  basis: "Corporate announcement wording; requires editorial classification review.",
} as const;
/** Fixed eight-record allowlist. Discovery is not performed by the repeatable command. */
export const SAMPLE: readonly SampleEntry[] = [
  {
    id: 16912,
    url:
      SOURCE_SITE +
      "zf-demonstra-como-veiculos-comerciais-definidos-por-software-ja-geram-valor-para-os-clientes/",
    reason:
      "Known presentation story: ZF software-defined commercial vehicles; trailing Unicode spacing.",
    classification: release,
  },
  {
    id: 16908,
    url: SOURCE_SITE + "zf-e-finalista-do-premio-automotive-business-2026/",
    reason: "Known presentation story: ZF Automotive Business 2026 finalist.",
    classification: release,
  },
  {
    id: 16905,
    url: SOURCE_SITE + "foton-amplia-rede-em-quase-130-e-chega-a-77-concessionarias-no-brasil/",
    reason: "Known Foton presentation story; audited strong tag in title and mixed categories.",
    classification: release,
  },
  {
    id: 12365,
    url: SOURCE_SITE + "boris-feldman-do-autopapo-testa-o-vision-zero-vehicle-da-zf/",
    reason: "Audited 2017 YouTube iframe example.",
    classification: {
      status: "proposed",
      kind: "editorial",
      basis: "Short video-introduction article; editorial versus release requires review.",
    },
  },
  {
    id: 11323,
    url: SOURCE_SITE + "zf-conclui-a-aquisicao-da-trw-automotive-2/",
    reason: "Audited duplicate-title pair; no featured media, inline HTTP image with 1x1 sizing.",
    classification: proposedRelease,
  },
  {
    id: 11332,
    url: SOURCE_SITE + "zf-conclui-a-aquisicao-da-trw-automotive/",
    reason: "Other audited duplicate-title record; distinct URL and repeated inline images.",
    classification: proposedRelease,
  },
  {
    id: 11319,
    url:
      SOURCE_SITE +
      "zf-adquire-os-negocios-de-transmissoes-industriais-e-de-turbinas-para-energia-eolica-da-bosch-rexroth/",
    reason: "Oldest public post in bounded discovery; Page 1/2 artifact and inline legacy image.",
    classification: proposedRelease,
  },
  {
    id: 11340,
    url: SOURCE_SITE + "11340-2/",
    reason:
      "Next distinct oldest record after the known pair; numeric legacy URL and market-study content.",
    classification: {
      status: "unresolved",
      basis:
        "Market study coverage: do not infer editorial versus release from category or title alone.",
    },
  },
];
