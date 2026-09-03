import {
  mockCases,
  mockClients,
  mockEvents,
  mockHomeProofModules,
  mockPeople,
  mockPosts,
  mockReleases,
  presentationPosts,
} from "../mock";
import type {
  CaseStudy,
  Client,
  EventEntry,
  HomeProofModule,
  Person,
  Post,
  Release,
} from "../types";
import type { CmsProvider } from "./types";

/**
 * Provider LOCAL (ativo).
 * Alimentado por dados mock organizados exatamente como os modelos.
 * Substituível por um provider real (ex: Notion) sem tocar nos componentes.
 */

/** Em produção, só conteúdo publicado E aprovado aparece. */
const SHOW_SAMPLE_CONTENT = import.meta.env.DEV;

/**
 * Conteúdo real de apresentação (ver mock/presentation-posts.ts) — não é
 * amostra de desenvolvimento nem conteúdo já aprovado pela nova redação.
 * Tem seu próprio interruptor, deliberadamente separado de
 * SHOW_SAMPLE_CONTENT, para que nenhum dos dois afrouxe o outro: ligar
 * amostras de desenvolvimento nunca deve expor este conteúdo real, e
 * vice-versa. Também fica off fora de desenvolvimento — não é um
 * interruptor global de "mostrar tudo" em produção, é escopado a este
 * conjunto de itens explicitamente marcados.
 */
const SHOW_PRESENTATION_CONTENT = import.meta.env.DEV;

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
    const visibleClientIds = new Set(
      mockClients.filter(isClientVisible).map((client) => client.id),
    );

    return mockHomeProofModules
      .filter(isVisible)
      .filter((module) =>
        module.relationshipClientIds.every((clientId) =>
          visibleClientIds.has(clientId),
        ),
      );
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
    return [...mockPosts, ...presentationPosts].filter(isVisible).sort(byDateDesc);
  },
  async getPostBySlug(slug) {
    return (await this.getPosts()).find((p) => p.slug === slug) ?? null;
  },
  async getPeople(): Promise<Person[]> {
    return mockPeople
      .filter((p) => p.enabled && (p.isSampleContent ? SHOW_SAMPLE_CONTENT : p.publicationApproved))
      .sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  },
};
