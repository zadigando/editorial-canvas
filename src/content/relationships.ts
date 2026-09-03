import type { Article, Case, Event } from "./domain/archive.ts";
import { auditContentSnapshot, type IntegrityDiagnostic } from "./validation/snapshot.ts";

export type OrganizationContent = { articles: Article[]; cases: Case[]; events: Event[] };
export type RelationshipIndex = {
  articlesForOrganization(id: string): Article[] | null;
  casesForOrganization(id: string): Case[] | null;
  eventsForOrganization(id: string): Event[] | null;
  articlesForCase(id: string): Article[] | null;
  articlesForEvent(id: string): Article[] | null;
  casesForEvent(id: string): Case[] | null;
  relatedContentForOrganization(id: string): OrganizationContent | null;
};
export type RelationshipIndexResult =
  | { valid: true; index: RelationshipIndex; diagnostics: [] }
  | { valid: false; diagnostics: IntegrityDiagnostic[] };

/** Structural lookup ONLY. Does not authorize publication or filter by environment. */
export function buildRelationshipIndex(input: unknown): RelationshipIndexResult {
  const audit = auditContentSnapshot(input);
  if (!audit.valid) return audit;
  const { organizations, articles, cases, events } = audit.snapshot;
  const orgIds = new Set(organizations.map((item) => item.revision.identity.contentId));
  const caseIds = new Set(cases.map((item) => item.revision.identity.contentId));
  const eventIds = new Set(events.map((item) => item.revision.identity.contentId));
  function derive<T>(records: T[], targets: (record: T) => string[]) {
    const map = new Map<string, T[]>();
    for (const record of records)
      for (const id of targets(record)) {
        const group = map.get(id) ?? [];
        group.push(record);
        map.set(id, group);
      }
    return (known: Set<string>, id: string): T[] | null =>
      known.has(id) ? structuredClone(map.get(id) ?? []) : null;
  }
  const orgArticles = derive(articles, (item) =>
    item.organizationRefs.map((ref) => ref.organizationId),
  );
  const orgCases = derive(cases, (item) => item.organizationRefs.map((ref) => ref.organizationId));
  const orgEvents = derive(events, (item) =>
    item.organizationRefs.map((ref) => ref.organizationId),
  );
  const caseArticles = derive(articles, (item) => item.caseIds);
  const eventArticles = derive(articles, (item) => item.eventIds);
  const eventCases = derive(cases, (item) => item.eventIds);
  const index: RelationshipIndex = {
    articlesForOrganization: (id) => orgArticles(orgIds, id),
    casesForOrganization: (id) => orgCases(orgIds, id),
    eventsForOrganization: (id) => orgEvents(orgIds, id),
    articlesForCase: (id) => caseArticles(caseIds, id),
    articlesForEvent: (id) => eventArticles(eventIds, id),
    casesForEvent: (id) => eventCases(eventIds, id),
    relatedContentForOrganization: (id) =>
      orgIds.has(id)
        ? {
            articles: orgArticles(orgIds, id)!,
            cases: orgCases(orgIds, id)!,
            events: orgEvents(orgIds, id)!,
          }
        : null,
  };
  return { valid: true, index, diagnostics: [] };
}
