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

/**
 * Contrato de qualquer provider de conteúdo.
 * Hoje implementado por `localProvider` (mock).
 * Futuro: `notionProvider` (ver seção 29 do briefing / CMS_SETUP.md).
 */
export type CmsProvider = {
  getHomeProofModules(): Promise<HomeProofModule[]>;
  getClients(): Promise<Client[]>;
  getClientBySlug(slug: string): Promise<Client | null>;
  getCases(): Promise<CaseStudy[]>;
  getCaseBySlug(slug: string): Promise<CaseStudy | null>;
  getReleases(): Promise<Release[]>;
  getReleaseBySlug(slug: string): Promise<Release | null>;
  getEvents(): Promise<EventEntry[]>;
  getEventBySlug(slug: string): Promise<EventEntry | null>;
  getPosts(): Promise<Post[]>;
  getPostBySlug(slug: string): Promise<Post | null>;
  getPeople(): Promise<Person[]>;
  getBackstageMoments(): Promise<BackstageMoment[]>;
  getSiteMetrics(): Promise<SiteMetric[]>;
  getMediaMentions(): Promise<MediaMention[]>;
  getHistoricalBrands(): Promise<HistoricalBrand[]>;
};
