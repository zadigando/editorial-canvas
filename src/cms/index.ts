import { localProvider } from "./providers/local";
import type { CmsProvider } from "./providers/types";

/**
 * Provider local transitório para superfícies ainda não persistentes
 * (pessoas, imprensa, marcas históricas, bastidores e métricas). Articles,
 * Organizations e Cases públicos usam o runtime editorial D1 diretamente.
 */
export const cms: CmsProvider = localProvider;

export const getHomeProofModules = () => cms.getHomeProofModules();
export const getClients = () => cms.getClients();
export const getClientBySlug = (slug: string) => cms.getClientBySlug(slug);
export const getCases = () => cms.getCases();
export const getCaseBySlug = (slug: string) => cms.getCaseBySlug(slug);
export const getReleases = () => cms.getReleases();
export const getReleaseBySlug = (slug: string) => cms.getReleaseBySlug(slug);
export const getEvents = () => cms.getEvents();
export const getEventBySlug = (slug: string) => cms.getEventBySlug(slug);
export const getPosts = () => cms.getPosts();
export const getPostBySlug = (slug: string) => cms.getPostBySlug(slug);
export const getPeople = () => cms.getPeople();
export const getBackstageMoments = () => cms.getBackstageMoments();
export const getSiteMetrics = () => cms.getSiteMetrics();
export const getMediaMentions = () => cms.getMediaMentions();
export const getHistoricalBrands = () => cms.getHistoricalBrands();

export * from "./types";
export { buildHomeStream, buildEditorialStream, sortStream, streamItemKey } from "./home-stream";
export { resolveRelated } from "./related";
