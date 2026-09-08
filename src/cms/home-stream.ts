import {
  getCases,
  getClients,
  getEvents,
  getPosts,
  getReleases,
} from "./index";
import type {
  BaseEntry,
  Client,
  EntryKind,
  HomeVariant,
  StreamItem,
} from "./types";

const basePath: Record<EntryKind, string> = {
  case: "/cases",
  release: "/releases",
  event: "/eventos",
  post: "/blog",
};

function normalize(
  entry: BaseEntry & { clientId?: string; startDate?: string; category?: string },
  kind: EntryKind,
  clients: Client[],
): StreamItem {
  const client = clients.find((c) => c.id === entry.clientId);
  return {
    id: entry.id,
    kind,
    title: entry.title,
    href: `${basePath[kind]}/${entry.slug}`,
    summary: entry.summary,
    cover: entry.cover,
    date: entry.publishedAt ?? entry.startDate ?? entry.updatedAt,
    clientName: client?.publicationApproved || client?.isSampleContent ? client?.name : undefined,
    category: entry.category,
    variant: (entry.homeVariant ?? "standard") as HomeVariant,
    order: entry.homeOrder ?? Number.MAX_SAFE_INTEGER,
    isSampleContent: entry.isSampleContent,
  };
}

// Fixed, explicit tiebreak order — matches this module's own `basePath` key
// order (and `entryKindLabel` in types.ts), not an arbitrary choice.
const ENTRY_KIND_ORDER: Record<EntryKind, number> = {
  case: 0,
  release: 1,
  event: 2,
  post: 3,
};

/**
 * Deterministic final ordering contract for a mixed StreamItem list:
 * 1. order ascending (curation)
 * 2. date descending (recency)
 * 3. kind ascending, via ENTRY_KIND_ORDER
 * 4. id ascending — last-resort tiebreak so two items tied on everything
 *    else above still resolve to one deterministic order, never left to
 *    incidental provider/input ordering.
 */
export function sortStream(items: StreamItem[]) {
  return items.sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    const dateCompare = (b.date ?? "").localeCompare(a.date ?? "");
    if (dateCompare !== 0) return dateCompare;
    const kindCompare = ENTRY_KIND_ORDER[a.kind] - ENTRY_KIND_ORDER[b.kind];
    if (kindCompare !== 0) return kindCompare;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Collision-safe React render key for a StreamItem. `StreamItem.id` is only
 * guaranteed unique within its own EntryKind (it's the source entity's own
 * id), not globally across Case/Release/Event/Post — any list that mixes
 * kinds (Home stream, related-content previews) must key by this, not by
 * raw `item.id` alone.
 */
export function streamItemKey(item: Pick<StreamItem, "id" | "kind">): string {
  return `${item.kind}:${item.id}`;
}

/** Fluxo curado da Home: apenas conteúdo marcado como destaque na home. */
export async function buildHomeStream(): Promise<StreamItem[]> {
  const [clients, cases, releases, events, posts] = await Promise.all([
    getClients(),
    getCases(),
    getReleases(),
    getEvents(),
    getPosts(),
  ]);

  const items: StreamItem[] = [
    ...cases.filter((c) => c.featuredOnHome).map((c) => normalize(c, "case", clients)),
    ...releases.filter((r) => r.featuredOnHome).map((r) => normalize(r, "release", clients)),
    ...events.filter((e) => e.featuredOnHome).map((e) => normalize(e, "event", clients)),
    ...posts.filter((p) => p.featuredOnHome).map((p) => normalize(p, "post", clients)),
  ];

  return sortStream(items);
}

/** Fluxo editorial geral (mais recentes de cada tipo), usado como fallback. */
export async function buildEditorialStream(limit = 8): Promise<StreamItem[]> {
  const [clients, cases, releases, events, posts] = await Promise.all([
    getClients(),
    getCases(),
    getReleases(),
    getEvents(),
    getPosts(),
  ]);

  const items: StreamItem[] = [
    ...cases.map((c) => normalize(c, "case", clients)),
    ...releases.map((r) => normalize(r, "release", clients)),
    ...events.map((e) => normalize(e, "event", clients)),
    ...posts.map((p) => normalize(p, "post", clients)),
  ];

  return sortStream(items).slice(0, limit);
}
