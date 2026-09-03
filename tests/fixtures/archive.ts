import type {
  Article,
  Case,
  ContentSnapshot,
  Event,
  Organization,
} from "../../src/content/domain/archive.ts";
import type { RevisionCandidate } from "../../src/content/domain/publication.ts";

/** Synthetic test-only records, never imported into the application's CMS or presentation. */
export const revision = (contentId: string): RevisionCandidate => ({
  identity: { contentId, revisionId: `${contentId}-r1` },
  provenance: { system: "native" },
  availability: "active",
});
export const organization = (id = "org-a"): Organization => ({
  type: "organization",
  name: "Test organization",
  revision: revision(id),
});
export const article = (id = "article-a"): Article => ({
  type: "article",
  kind: "release",
  title: "Test article",
  revision: revision(id),
  organizationRefs: [],
  caseIds: [],
  eventIds: [],
  taxonomyRefs: [],
});
export const caseEntry = (id = "case-a"): Case => ({
  type: "case",
  title: "Test documentary operation",
  revision: revision(id),
  organizationRefs: [],
  eventIds: [],
});
export const event = (id = "event-a"): Event => ({
  type: "event",
  title: "Test occurrence",
  revision: revision(id),
  occurrence: { precision: "day", start: "2020-05-01", end: "2020-05-03" },
  organizationRefs: [],
});
export function snapshot(): ContentSnapshot {
  return {
    organizations: [organization(), organization("org-b"), organization("org-unrelated")],
    articles: [
      {
        ...article(),
        organizationRefs: [
          { organizationId: "org-a", role: "operation-client" },
          { organizationId: "org-b", role: "mentioned" },
        ],
        caseIds: ["case-a"],
        eventIds: ["event-a"],
      },
      {
        ...article("article-b"),
        kind: "editorial",
        organizationRefs: [{ organizationId: "org-a", role: "partner" }],
      },
    ],
    cases: [
      {
        ...caseEntry(),
        organizationRefs: [
          { organizationId: "org-a", role: "operation-client" },
          { organizationId: "org-b", role: "partner" },
        ],
        eventIds: ["event-a"],
      },
    ],
    events: [{ ...event(), organizationRefs: [{ organizationId: "org-a", role: "partner" }] }],
    terms: [
      { id: "sector-a", kind: "sector", label: "Test sector" },
      { id: "topic-a", kind: "topic", label: "Test topic" },
    ],
  };
}
