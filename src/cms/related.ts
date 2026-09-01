import { getCases, getClients, getEvents, getReleases } from "./index";
import type { StreamItem } from "./types";

export type RelatedRefs = {
  caseIds?: string[];
  releaseIds?: string[];
  eventIds?: string[];
  clientIds?: string[];
};

/**
 * Padrão reutilizável de "conteúdo relacionado".
 * Resolve referências entre cliente, case, release e evento.
 */
export async function resolveRelated(refs: RelatedRefs): Promise<StreamItem[]> {
  const [clients, cases, releases, events] = await Promise.all([
    getClients(),
    getCases(),
    getReleases(),
    getEvents(),
  ]);

  const clientName = (id?: string) => clients.find((c) => c.id === id)?.name;
  const out: StreamItem[] = [];

  for (const id of refs.caseIds ?? []) {
    const item = cases.find((c) => c.id === id);
    if (item)
      out.push({
        id: item.id,
        kind: "case",
        title: item.title,
        href: `/cases/${item.slug}`,
        summary: item.summary,
        cover: item.cover,
        date: item.publishedAt,
        clientName: clientName(item.clientId),
        variant: "standard",
        order: out.length,
        isSampleContent: item.isSampleContent,
      });
  }

  for (const id of refs.releaseIds ?? []) {
    const item = releases.find((r) => r.id === id);
    if (item)
      out.push({
        id: item.id,
        kind: "release",
        title: item.title,
        href: `/releases/${item.slug}`,
        summary: item.summary,
        cover: item.cover,
        date: item.publishedAt,
        clientName: clientName(item.clientId),
        variant: "standard",
        order: out.length,
        isSampleContent: item.isSampleContent,
      });
  }

  for (const id of refs.eventIds ?? []) {
    const item = events.find((e) => e.id === id);
    if (item)
      out.push({
        id: item.id,
        kind: "event",
        title: item.title,
        href: `/eventos/${item.slug}`,
        summary: item.summary,
        cover: item.cover,
        date: item.startDate,
        variant: "standard",
        order: out.length,
        isSampleContent: item.isSampleContent,
      });
  }

  return out;
}
