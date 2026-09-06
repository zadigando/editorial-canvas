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
 * permanece apenas porque `CaseStudy` (body/challenge/approach/results)
 * ainda não migrou — arquitetura de Case é deliberadamente adiada para
 * uma slice própria. Release/Post/EventEntry já usam `EditorialDocument`.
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

export type CaseLayoutVariant =
  | "editorial"
  | "cinematic"
  | "text-led"
  | "image-led";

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
};
