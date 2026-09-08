import {
  mockBackstageMoments,
  mockCases,
  mockClients,
  mockEvents,
  mockHistoricalBrands,
  mockHomeProofModules,
  mockMediaMentions,
  mockPeople,
  mockPosts,
  mockReleases,
  mockSiteMetrics,
} from "../mock";
import type {
  BackstageMoment,
  CaseStudy,
  Client,
  EventEntry,
  HistoricalBrand,
  HomeProofModule,
  MediaMention,
  Person,
  Post,
  Release,
  SiteMetric,
} from "../types";
import type { CmsProvider } from "./types";

/**
 * Provider LOCAL (ativo).
 * Alimentado por dados mock organizados exatamente como os modelos.
 * Substituível por um provider real (ex: Notion) sem tocar nos componentes.
 */

/**
 * Três ambientes, três comportamentos — DEV e PRESENTATION não são o
 * mesmo conceito, mesmo que hoje se sobreponham em desenvolvimento local:
 *
 * DESENVOLVIMENTO (`npm run dev` / `vite build --mode development`):
 *   amostras de dev E conteúdo de apresentação aparecem — comportamento
 *   de desenvolvedor, sem preocupação de audiência externa.
 *
 * APRESENTAÇÃO / REVISÃO DO CLIENTE (build de produção com
 *   VITE_PRESENTATION_MODE=true no ambiente que gera o build — ex.:
 *   variável de ambiente configurada no preview do Cloudflare para o
 *   branch de revisão, nunca no ambiente de produção final):
 *   conteúdo de apresentação (isPresentationContent) aparece; amostras
 *   de desenvolvimento (isSampleContent) continuam ocultas — ligar o
 *   modo de apresentação nunca liga amostras.
 *
 * PRODUÇÃO FINAL (build de produção sem a variável, o caminho padrão):
 *   nem amostras nem conteúdo de apresentação aparecem; só published +
 *   publicationApproved.
 *
 * `VITE_PRESENTATION_MODE` segue a convenção nativa do projeto: o
 * prefixo `VITE_` já é lido tanto pelo Vite quanto pelo laço de
 * `envDefine` em vite.config.ts (necessário para o bundle SSR/nitro).
 * `VITE_PRESENTATION_ORIGIN` é uma configuração separada, restrita à
 * entrega da imagem social — ver docs/PRESENTATION_BUILD.md.
 */
// Dot notation (not bracket) is required here — see src/vite-env.d.ts: it's
// what lets Vite fold this to a build-time constant, which is what lets the
// dynamic import in getPosts() below actually get dead-code-eliminated.
const PRESENTATION_MODE = import.meta.env.VITE_PRESENTATION_MODE === "true";

/** Em produção, só conteúdo publicado E aprovado aparece. */
const SHOW_SAMPLE_CONTENT = import.meta.env.DEV;

/**
 * Conteúdo real de apresentação (ver mock/presentation-posts.ts) — não é
 * amostra de desenvolvimento nem conteúdo já aprovado pela nova redação.
 * Interruptor deliberadamente separado de SHOW_SAMPLE_CONTENT (nenhum
 * dos dois afrouxa o outro): visível em desenvolvimento OU quando o
 * build foi explicitamente gerado em modo de apresentação — nunca por
 * padrão em produção final.
 */
const SHOW_PRESENTATION_CONTENT = import.meta.env.DEV || PRESENTATION_MODE;

function isVisible(item: {
  status: string;
  publicationApproved: boolean;
  isSampleContent?: boolean;
  isPresentationContent?: boolean;
}) {
  if (item.isPresentationContent) return SHOW_PRESENTATION_CONTENT;
  if (item.isSampleContent) return SHOW_SAMPLE_CONTENT;
  return item.status === "published" && item.publicationApproved;
}

function isClientVisible(client: Client) {
  if (client.isSampleContent) return SHOW_SAMPLE_CONTENT;
  return client.publicationApproved;
}

function byDateDesc<T extends { publishedAt?: string }>(a: T, b: T) {
  return (b.publishedAt ?? "").localeCompare(a.publishedAt ?? "");
}

export const localProvider: CmsProvider = {
  async getHomeProofModules(): Promise<HomeProofModule[]> {
    // A prova editorial e o índice opcional de relações têm ciclos de
    // visibilidade independentes. O módulo pode ser apresentado com sua
    // evidência aprovada para aquele canal mesmo quando nenhum Client
    // referenciado está liberado; AutomotiveProofSection resolve somente
    // os Clients retornados por getClients() e omite o índice se a lista
    // ficar vazia. Isso recupera a prova histórica na apresentação sem
    // promover fixtures de Client nem afrouxar isClientVisible().
    return mockHomeProofModules.filter(isVisible);
  },
  async getClients(): Promise<Client[]> {
    return mockClients
      .filter(isClientVisible)
      .sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  },
  async getClientBySlug(slug) {
    return (await this.getClients()).find((c) => c.slug === slug) ?? null;
  },
  async getCases(): Promise<CaseStudy[]> {
    return mockCases.filter(isVisible).sort(byDateDesc);
  },
  async getCaseBySlug(slug) {
    return (await this.getCases()).find((c) => c.slug === slug) ?? null;
  },
  async getReleases(): Promise<Release[]> {
    return mockReleases.filter(isVisible).sort(byDateDesc);
  },
  async getReleaseBySlug(slug) {
    return (await this.getReleases()).find((r) => r.slug === slug) ?? null;
  },
  async getEvents(): Promise<EventEntry[]> {
    return mockEvents
      .filter(isVisible)
      .sort((a, b) => (b.startDate ?? "").localeCompare(a.startDate ?? ""));
  },
  async getEventBySlug(slug) {
    return (await this.getEvents()).find((e) => e.slug === slug) ?? null;
  },
  async getPosts(): Promise<Post[]> {
    // Dynamic + gated: when SHOW_PRESENTATION_CONTENT is statically false
    // (a normal production build, no VITE_PRESENTATION_MODE set), this
    // import is unreachable and bundlers can drop mock/presentation-posts.ts
    // — including its real headline/summary text for the three ZF/Foton
    // articles — from the production client bundle entirely, the same way
    // src/presentation/article-review/registry.ts's DEV-gated dynamic
    // import already keeps the full review-article fixtures out. Loading
    // it unconditionally (as a static import) would ship that text to
    // every visitor regardless of whether isVisible() ever surfaces it.
    const extra = SHOW_PRESENTATION_CONTENT
      ? (await import("../mock/presentation-posts")).presentationPosts
      : [];
    return [...mockPosts, ...extra].filter(isVisible).sort(byDateDesc);
  },
  async getPostBySlug(slug) {
    return (await this.getPosts()).find((p) => p.slug === slug) ?? null;
  },
  async getPeople(): Promise<Person[]> {
    return mockPeople
      .filter((p) => p.enabled && (p.isSampleContent ? SHOW_SAMPLE_CONTENT : p.publicationApproved))
      .sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  },
  async getBackstageMoments(): Promise<BackstageMoment[]> {
    return mockBackstageMoments
      .filter(isVisible)
      .sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  },
  async getSiteMetrics(): Promise<SiteMetric[]> {
    return mockSiteMetrics.filter(isVisible).sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  },
  async getMediaMentions(): Promise<MediaMention[]> {
    return mockMediaMentions.filter(isVisible).sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  },
  async getHistoricalBrands(): Promise<HistoricalBrand[]> {
    return mockHistoricalBrands.filter(isVisible).sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  },
};
