/**
 * Modelos de dados da MM Editorial.
 * Estes tipos são o contrato entre a camada de conteúdo (providers)
 * e os componentes visuais. Um futuro provider (ex: Notion) deve
 * normalizar seus dados exatamente para estes modelos.
 */

import type { EditorialDocument } from "../content/domain/document";

export type ContentStatus = "draft" | "published" | "archived";

export type HomeVariant = "standard" | "wide" | "tall" | "text" | "media";

export type EntryKind = "case" | "release" | "event" | "post";

export const entryKindLabel: Record<EntryKind, string> = {
  case: "CASE",
  release: "RELEASE",
  event: "EVENTO",
  post: "ARTIGO",
};

export type Seo = {
  title?: string;
  description?: string;
  image?: MediaAsset;
};

export type MediaAsset = {
  src: string;
  alt: string;
  width?: number;
  height?: number;
  caption?: string;
};

export type VideoAsset = {
  src: string;
  poster?: MediaAsset;
  /** "ambient" = autoplay mudo decorativo; "narrative" = play pelo visitante */
  mode: "ambient" | "narrative";
  captionsSrc?: string;
  description?: string;
};

/** Destaque curado pela equipe através do CMS. */
export type Feature = {
  featured?: boolean;
  featuredOnHome?: boolean;
  homeOrder?: number;
  homeVariant?: HomeVariant;
};

/**
 * TRANSICIONAL — não é mais o corpo canônico. A decisão de arquitetura
 * aprovada estabelece `EditorialDocument` (src/content/domain/document.ts)
 * como o contrato semântico canônico de corpo editorial. `RichContent`
 * permanece apenas para compatibilidade dos fixtures/providers legados de
 * desenvolvimento. Cases persistentes usam um único `EditorialDocument` e
 * nunca leem `CaseStudy` na entrega pública. Release/Post/EventEntry também
 * usam `EditorialDocument`.
 */
export type RichBlock =
  | { type: "paragraph"; text: string }
  | { type: "heading"; level: 2 | 3; text: string }
  | { type: "quote"; text: string; attribution?: string }
  | { type: "pullquote"; text: string; attribution?: string }
  | { type: "image"; image: MediaAsset }
  | { type: "gallery"; images: MediaAsset[] }
  | { type: "video"; video: VideoAsset }
  | { type: "list"; ordered?: boolean; items: string[] }
  | { type: "divider" }
  | { type: "embed"; provider: "youtube" | "vimeo"; id: string; title: string }
  | { type: "link"; href: string; label: string; description?: string };

export type RichContent = RichBlock[];

export type BaseEntry = Feature & {
  id: string;
  slug: string;
  title: string;
  status: ContentStatus;
  /** Aprovação editorial/jurídica para publicação. */
  publicationApproved: boolean;
  publishedAt?: string;
  updatedAt?: string;
  summary?: string;
  cover?: MediaAsset;
  seo?: Seo;
  /** Marca conteúdo de exemplo usado apenas em desenvolvimento. */
  isSampleContent?: boolean;
  /**
   * Conteúdo real, já publicado publicamente (ex.: site legado da MM),
   * usado para demonstrar a nova publicação antes da migração formal
   * para este CMS. Diferente de `isSampleContent` (que é conteúdo
   * fictício de desenvolvimento): aqui o conteúdo é verdadeiro, mas
   * ainda não passou pela aprovação/migração da nova redação — por isso
   * tem seu próprio caminho de visibilidade (ver providers/local.ts),
   * separado do interruptor de amostras.
   */
  isPresentationContent?: boolean;
};

export type Client = Feature & {
  id: string;
  name: string;
  slug: string;
  logoLight?: MediaAsset;
  logoDark?: MediaAsset;
  sector?: string;
  summary?: string;
  relationshipLabel?: string;
  relationshipStart?: string;
  relationshipEnd?: string;
  isCurrent?: boolean;
  order?: number;
  publicationApproved: boolean;
  relatedCaseIds?: string[];
  relatedReleaseIds?: string[];
  relatedEventIds?: string[];
  seo?: Seo;
  isSampleContent?: boolean;
};

export type ProofEvidenceKind = "operation" | "event" | "publication" | "press";

/**
 * Um registro do arquivo usado como prova na Home. A mídia é opcional:
 * enquanto fotografia/documento não estiver aprovado, a composição
 * continua funcional sem fabricar um substituto visual.
 */
export type ProofEvidence = {
  id: string;
  kind: ProofEvidenceKind;
  label: string;
  title: string;
  context?: string;
  media?: MediaAsset;
  /**
   * Frase curta que ancora a evidência a um fato verificado: o que
   * aconteceu, qual foi a operação da MM, por que isso demonstra
   * profundidade. Nunca inventar números, datas ou escala não
   * documentados na fonte.
   */
  detail?: string;
};

/**
 * Capítulo de prova da Home. Texto, evidências e mídias pertencem ao módulo
 * e seguem sua visibilidade. `relationshipClientIds` é um enriquecimento
 * opcional: cada Client continua sujeito à própria regra de visibilidade e
 * relações indisponíveis são omitidas, nunca promovidas pelo módulo.
 */
export type HomeProofModule = {
  id: string;
  status: ContentStatus;
  publicationApproved: boolean;
  isSampleContent?: boolean;
  /** Ver BaseEntry.isPresentationContent — mesmo caminho de visibilidade. */
  isPresentationContent?: boolean;
  label: string;
  title: string;
  introduction: string;
  primary: ProofEvidence;
  fragments: ProofEvidence[];
  relationshipClientIds: string[];
};

export type CaseLayoutVariant = "editorial" | "cinematic" | "text-led" | "image-led";

export type CaseStudy = BaseEntry & {
  clientId?: string;
  sector?: string;
  year?: number;
  coverVideo?: VideoAsset;
  body: RichContent;
  challenge?: RichContent;
  approach?: RichContent;
  results?: RichContent;
  metrics?: { label: string; value: string }[];
  gallery?: MediaAsset[];
  credits?: { role: string; name: string }[];
  layoutVariant?: CaseLayoutVariant;
  relatedReleaseIds?: string[];
};

export type Release = BaseEntry & {
  clientId?: string;
  category?: string;
  body: EditorialDocument;
  relatedCaseIds?: string[];
};

export type EventEntry = BaseEntry & {
  startDate?: string;
  endDate?: string;
  location?: string;
  body: EditorialDocument;
  gallery?: MediaAsset[];
  externalUrl?: string;
  relatedClientIds?: string[];
  relatedCaseIds?: string[];
};

export type Post = BaseEntry & {
  author?: string;
  category?: string;
  tags?: string[];
  body: EditorialDocument;
  relatedCaseIds?: string[];
  relatedClientIds?: string[];
};

export type Person = {
  id: string;
  name: string;
  role: string;
  shortBio?: string;
  fullBio?: string;
  portrait?: MediaAsset;
  linkedin?: string;
  order?: number;
  publicationApproved: boolean;
  enabled: boolean;
  isSampleContent?: boolean;
};

export type BackstageMomentKind = "photo" | "video";

/**
 * Um registro documental de bastidor/ação (making of, feira, evento) —
 * módulo "Bastidores" da Home. Segue a mesma disciplina de visibilidade
 * de qualquer outro conteúdo (`isVisible()` em providers/local.ts):
 * nada aqui é fabricado, e o módulo desaparece por completo enquanto a
 * lista estiver vazia, nunca mostrando um cartão de espaço reservado.
 */
export type BackstageMoment = {
  id: string;
  kind: BackstageMomentKind;
  status: ContentStatus;
  publicationApproved: boolean;
  isSampleContent?: boolean;
  isPresentationContent?: boolean;
  media: MediaAsset;
  /** Só para `kind: "video"` — pôster + controles explícitos, nunca autoplay. */
  video?: VideoAsset;
  caption?: string;
  context?: string;
  eventLabel?: string;
  date?: string;
  order?: number;
};

/**
 * Uma métrica animável do módulo "MM em números". Nunca inventar
 * `value` — o módulo inteiro fica ausente da apresentação enquanto não
 * houver nenhuma métrica aprovada (ver providers/local.ts).
 */
export type SiteMetric = {
  id: string;
  status: ContentStatus;
  publicationApproved: boolean;
  isSampleContent?: boolean;
  isPresentationContent?: boolean;
  label: string;
  /** Texto fixo antes do valor numérico animado (ex.: "+ de "). Nunca parte do `value`. */
  prefix?: string;
  value: number;
  suffix?: string;
  order?: number;
};

/**
 * Um veículo de imprensa onde histórias da MM/clientes circularam —
 * trilho de logos "histórias da MM circulam por aqui". Nunca inventar
 * ou citar um veículo sem aprovação explícita.
 */
export type MediaMention = {
  id: string;
  status: ContentStatus;
  publicationApproved: boolean;
  isSampleContent?: boolean;
  isPresentationContent?: boolean;
  outletName: string;
  outletLogo: MediaAsset;
  order?: number;
};

/**
 * Uma marca/organização que fez parte da trajetória histórica da MM —
 * trilho "marcas que fizeram parte da história da MM". Deliberadamente
 * um tipo próprio, não reaproveita `Client`: `Client` também alimenta a
 * lista de relações do capítulo 04 (AutomotiveProofSection), então dar
 * logo a um `Client` muda a renderização desse capítulo também. Este
 * tipo existe para que o trilho histórico da home tenha sua própria
 * fonte de dados, sem esse efeito colateral. Nunca inventar ou citar
 * uma marca sem um logo real correspondente.
 */
export type HistoricalBrand = {
  id: string;
  status: ContentStatus;
  publicationApproved: boolean;
  isSampleContent?: boolean;
  isPresentationContent?: boolean;
  name: string;
  logo: MediaAsset;
  order?: number;
  /** Some supplied brand marks are light artwork on transparency (meant
   * for a dark surface) — invisible against the marquee's light
   * background as-is. Never true for a logo that already reads dark;
   * set only when the source file genuinely needs it, never as a
   * default. See LogoMarquee's own `LogoItem` for the render-level
   * treatment this drives. */
  invertLogo?: boolean;
};

/** Item normalizado do fluxo editorial (Home e EditorialStream). */
export type StreamItem = {
  id: string;
  kind: EntryKind;
  title: string;
  href: string;
  summary?: string | undefined;
  cover?: MediaAsset | undefined;
  date?: string | undefined;
  clientName?: string | undefined;
  /** Categoria/cliente citado diretamente na matéria (ex.: "ZF", "Foton"). */
  category?: string | undefined;
  variant: HomeVariant;
  order: number;
  isSampleContent?: boolean | undefined;
  /** Only canonical public records receive navigable links on the Home. */
  linkable?: boolean | undefined;
};
