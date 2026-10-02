import { listAdminArticles } from "../persistence/admin-list.ts";
import { publishSavedDraft, withdrawSavedDraft } from "../persistence/lifecycle.ts";
import {
  readPublicArticle,
  listPublicArticles,
  listPublicArticlesPage,
  listRecentPublicArticles,
  listAllPublicArticlePaths,
} from "../persistence/public-read.ts";
import {
  searchPublicArticlesPreview,
  searchPublicArticlesPage,
  searchPublicCasesPreview,
  searchPublicCasesPage,
  searchPublicOrganizationsPreview,
  searchPublicOrganizationsPage,
} from "../persistence/search.ts";
import type { ArticleProductionResult } from "../../../application/article-production.ts";
import type { D1Database } from "../db/d1-types.ts";
import {
  createArticleDraft,
  getArticleDraft,
  listArticleDrafts,
  saveArticleDraft,
  saveArticleDraftWithMediaReview,
  type CreateArticleDraftInput,
  type SaveArticleDraftInput,
} from "../persistence/article-drafts.ts";
import { getMediaAsset, getMediaAssets } from "../persistence/media-assets.ts";
import { listMediaReviewConfirmations } from "../persistence/media-review-confirmations.ts";
import {
  createArticleRevision,
  getArticleRevision,
  listArticleRevisions,
  type CreateArticleRevisionInput,
} from "../persistence/article-revisions.ts";
import {
  getCanonicalPath,
  reserveCanonicalPath,
  resolvePath,
} from "../persistence/canonical-urls.ts";
import {
  getPublishedArticle,
  listPublicationEvents,
  publishProductionPackage,
  withdrawPublishedArticle,
} from "../persistence/publication.ts";
import {
  createOrganizationDraft,
  getOrganizationDraft,
  getOrganizationCanonicalPath,
  getOrganizationPublicationHead,
  getOrganizationRevision,
  listAdminOrganizations,
  listOrganizationEvents,
  listOrganizationReviewConfirmations,
  listPublicOrganizations,
  listAllPublicOrganizationPaths,
  publishOrganization,
  readPublicOrganization,
  saveOrganizationDraft,
  withdrawOrganization,
} from "../persistence/organizations.ts";
import {
  createCaseDraft,
  getCaseCanonicalPath,
  getCaseDraft,
  getActiveCaseOrganizationOption,
  getCaseOrganizationOption,
  getArticleCaseOptions,
  getHomeCuratedCases,
  getPublicCasesForArticle,
  resolveArticleCaseSnapshot,
  getCasePublicationHead,
  getCaseRevision,
  listAdminCases,
  listCaseEvents,
  listCaseOrganizationOptions,
  listArticleCaseOptions,
  listCaseReviewConfirmations,
  listPublicCases,
  listAllPublicCasePaths,
  publishCase,
  readPublicCase,
  saveCaseDraft,
  withdrawCase,
} from "../persistence/cases.ts";
import { getHomeCaseCuration, saveHomeCaseCuration } from "../persistence/home-case-curation.ts";
import {
  getCaseTrashDependencySummary,
  getOrganizationTrashDependencySummary,
  listTrashedArticles,
  listTrashedCases,
  listTrashedEvents,
  listTrashedOrganizations,
  restoreArticleDraft,
  restoreCaseDraft,
  restoreEventDraft,
  restoreOrganizationDraft,
  trashArticleDraft,
  trashCaseDraft,
  trashEventDraft,
  trashOrganizationDraft,
} from "../persistence/trash-lifecycle.ts";
import {
  getCasePermanentDeleteDependencySummary,
  getEventPermanentDeleteDependencySummary,
  getOrganizationPermanentDeleteDependencySummary,
  permanentlyDeleteArticle,
  permanentlyDeleteCase,
  permanentlyDeleteEvent,
  permanentlyDeleteOrganization,
} from "../persistence/permanent-delete.ts";
import {
  createEventDraft,
  getActiveEventOrganizationOption,
  getEventCanonicalPath,
  getEventDraft,
  getEventOrganizationOption,
  getEventOptions,
  getEventPublicationHead,
  getEventRevision,
  listAdminEvents,
  listAllPublicEventPaths,
  listEventEvents,
  listEventOptions,
  listEventOrganizationOptions,
  listEventReviewConfirmations,
  listPublicEvents,
  publishEvent,
  readPublicEvent,
  saveEventDraft,
  withdrawEvent,
} from "../persistence/events.ts";

/**
 * A cohesive, callable-shaped view over the Phase 1 editorial persistence
 * modules (src/server/editorial/persistence/**) — grouped by the concern a
 * caller already thinks in (drafts/revisions/urls/publication), not a
 * class, not a generic DI container. Every method here is a direct,
 * unmodified call into an existing persistence function bound to `db` —
 * this file adds no SQL, no new validation, no new business rules; it only
 * removes "which db do I pass" from every future call site.
 *
 * Deliberately knows nothing about Cloudflare, env, or the current
 * request — see runtime/index.ts for the thin layer that supplies `db` for
 * an actual request. Kept knowledge-free like this specifically so tests
 * can call createEditorialServices(realOrLocalD1) directly, with no
 * request/runtime-context machinery involved at all.
 */
export type EditorialServices = {
  trash: {
    articles: {
      list: () => ReturnType<typeof listTrashedArticles>;
      trash: (
        input: Parameters<typeof trashArticleDraft>[1],
      ) => ReturnType<typeof trashArticleDraft>;
      restore: (
        input: Parameters<typeof restoreArticleDraft>[1],
      ) => ReturnType<typeof restoreArticleDraft>;
      permanentDelete: (
        input: Parameters<typeof permanentlyDeleteArticle>[1],
      ) => ReturnType<typeof permanentlyDeleteArticle>;
    };
    cases: {
      list: () => ReturnType<typeof listTrashedCases>;
      trash: (input: Parameters<typeof trashCaseDraft>[1]) => ReturnType<typeof trashCaseDraft>;
      restore: (
        input: Parameters<typeof restoreCaseDraft>[1],
      ) => ReturnType<typeof restoreCaseDraft>;
      dependencies: (id: string) => ReturnType<typeof getCaseTrashDependencySummary>;
      permanentDelete: (
        input: Parameters<typeof permanentlyDeleteCase>[1],
      ) => ReturnType<typeof permanentlyDeleteCase>;
      permanentDeleteDependencies: (
        id: string,
      ) => ReturnType<typeof getCasePermanentDeleteDependencySummary>;
    };
    organizations: {
      list: () => ReturnType<typeof listTrashedOrganizations>;
      trash: (
        input: Parameters<typeof trashOrganizationDraft>[1],
      ) => ReturnType<typeof trashOrganizationDraft>;
      restore: (
        input: Parameters<typeof restoreOrganizationDraft>[1],
      ) => ReturnType<typeof restoreOrganizationDraft>;
      dependencies: (id: string) => ReturnType<typeof getOrganizationTrashDependencySummary>;
      permanentDelete: (
        input: Parameters<typeof permanentlyDeleteOrganization>[1],
      ) => ReturnType<typeof permanentlyDeleteOrganization>;
      permanentDeleteDependencies: (
        id: string,
      ) => ReturnType<typeof getOrganizationPermanentDeleteDependencySummary>;
    };
    events: {
      list: () => ReturnType<typeof listTrashedEvents>;
      trash: (input: Parameters<typeof trashEventDraft>[1]) => ReturnType<typeof trashEventDraft>;
      restore: (
        input: Parameters<typeof restoreEventDraft>[1],
      ) => ReturnType<typeof restoreEventDraft>;
      permanentDelete: (
        input: Parameters<typeof permanentlyDeleteEvent>[1],
      ) => ReturnType<typeof permanentlyDeleteEvent>;
      permanentDeleteDependencies: (
        id: string,
      ) => ReturnType<typeof getEventPermanentDeleteDependencySummary>;
    };
  };
  cases: {
    adminList: () => ReturnType<typeof listAdminCases>;
    drafts: {
      create: (input: Parameters<typeof createCaseDraft>[1]) => ReturnType<typeof createCaseDraft>;
      get: (id: string) => ReturnType<typeof getCaseDraft>;
      save: (input: Parameters<typeof saveCaseDraft>[1]) => ReturnType<typeof saveCaseDraft>;
    };
    revisions: { get: (id: string) => ReturnType<typeof getCaseRevision> };
    publication: {
      get: (id: string) => ReturnType<typeof getCasePublicationHead>;
      events: (id: string) => ReturnType<typeof listCaseEvents>;
      publish: (
        id: string,
        version: number,
        actor: string,
        now: string,
      ) => ReturnType<typeof publishCase>;
      withdraw: (
        id: string,
        version: number,
        actor: string,
        now: string,
      ) => ReturnType<typeof withdrawCase>;
    };
    urls: { get: (id: string) => ReturnType<typeof getCaseCanonicalPath> };
    reviews: { list: (id: string) => ReturnType<typeof listCaseReviewConfirmations> };
    organizations: {
      list: () => ReturnType<typeof listCaseOrganizationOptions>;
      get: (id: string) => ReturnType<typeof getCaseOrganizationOption>;
      getActive: (id: string) => ReturnType<typeof getActiveCaseOrganizationOption>;
    };
    articleRelations: {
      listOptions: () => ReturnType<typeof listArticleCaseOptions>;
      getOptions: (ids: readonly string[]) => ReturnType<typeof getArticleCaseOptions>;
      getPublic: (ids: readonly string[]) => ReturnType<typeof getPublicCasesForArticle>;
      snapshot: (
        ids: readonly string[],
        current?: boolean,
      ) => ReturnType<typeof resolveArticleCaseSnapshot>;
    };
    public: {
      list: () => ReturnType<typeof listPublicCases>;
      get: (path: string) => ReturnType<typeof readPublicCase>;
      homeCurated: () => ReturnType<typeof getHomeCuratedCases>;
      listAllPaths: () => ReturnType<typeof listAllPublicCasePaths>;
    };
    homeCuration: {
      get: () => ReturnType<typeof getHomeCaseCuration>;
      save: (
        input: Parameters<typeof saveHomeCaseCuration>[1],
      ) => ReturnType<typeof saveHomeCaseCuration>;
    };
  };
  organizations: {
    adminList: () => ReturnType<typeof listAdminOrganizations>;
    drafts: {
      create: (
        input: Parameters<typeof createOrganizationDraft>[1],
      ) => ReturnType<typeof createOrganizationDraft>;
      get: (id: string) => ReturnType<typeof getOrganizationDraft>;
      save: (
        input: Parameters<typeof saveOrganizationDraft>[1],
      ) => ReturnType<typeof saveOrganizationDraft>;
    };
    revisions: { get: (id: string) => ReturnType<typeof getOrganizationRevision> };
    publication: {
      get: (id: string) => ReturnType<typeof getOrganizationPublicationHead>;
      events: (id: string) => ReturnType<typeof listOrganizationEvents>;
      publish: (
        id: string,
        version: number,
        actor: string,
        now: string,
      ) => ReturnType<typeof publishOrganization>;
      withdraw: (
        id: string,
        version: number,
        actor: string,
        now: string,
      ) => ReturnType<typeof withdrawOrganization>;
    };
    urls: { get: (id: string) => ReturnType<typeof getOrganizationCanonicalPath> };
    reviews: { list: (id: string) => ReturnType<typeof listOrganizationReviewConfirmations> };
    public: {
      list: () => ReturnType<typeof listPublicOrganizations>;
      get: (path: string) => ReturnType<typeof readPublicOrganization>;
      listAllPaths: () => ReturnType<typeof listAllPublicOrganizationPaths>;
    };
  };
  /** `public` below is the real Event public archive/detail delivery surface
   * (Slice D), matching every other content kind's shape exactly.
   * `articleRelations`-equivalent Option query is under `options`, following
   * the "optional/live" Article↔Case shape rather than Case's own
   * `articleRelations` (published-only eligibility) — see events.ts's
   * listEventOptions/getEventOptions doc comment. */
  events: {
    adminList: () => ReturnType<typeof listAdminEvents>;
    drafts: {
      create: (
        input: Parameters<typeof createEventDraft>[1],
      ) => ReturnType<typeof createEventDraft>;
      get: (id: string) => ReturnType<typeof getEventDraft>;
      save: (input: Parameters<typeof saveEventDraft>[1]) => ReturnType<typeof saveEventDraft>;
    };
    revisions: { get: (id: string) => ReturnType<typeof getEventRevision> };
    publication: {
      get: (id: string) => ReturnType<typeof getEventPublicationHead>;
      events: (id: string) => ReturnType<typeof listEventEvents>;
      publish: (
        id: string,
        version: number,
        actor: string,
        now: string,
      ) => ReturnType<typeof publishEvent>;
      withdraw: (
        id: string,
        version: number,
        actor: string,
        now: string,
      ) => ReturnType<typeof withdrawEvent>;
    };
    urls: { get: (id: string) => ReturnType<typeof getEventCanonicalPath> };
    reviews: { list: (id: string) => ReturnType<typeof listEventReviewConfirmations> };
    organizations: {
      list: () => ReturnType<typeof listEventOrganizationOptions>;
      get: (id: string) => ReturnType<typeof getEventOrganizationOption>;
      getActive: (id: string) => ReturnType<typeof getActiveEventOrganizationOption>;
    };
    options: {
      list: () => ReturnType<typeof listEventOptions>;
      get: (ids: readonly string[]) => ReturnType<typeof getEventOptions>;
    };
    public: {
      list: () => ReturnType<typeof listPublicEvents>;
      get: (path: string) => ReturnType<typeof readPublicEvent>;
      listAllPaths: () => ReturnType<typeof listAllPublicEventPaths>;
    };
  };
  adminList: () => ReturnType<typeof listAdminArticles>;
  lifecycle: {
    publish: (
      id: string,
      version: number,
      actor: string,
      now: string,
    ) => ReturnType<typeof publishSavedDraft>;
    withdraw: (
      id: string,
      version: number,
      actor: string,
      now: string,
    ) => ReturnType<typeof withdrawSavedDraft>;
  };
  publicArticles: {
    get: (path: string) => ReturnType<typeof readPublicArticle>;
    list: (kind: "release" | "editorial") => ReturnType<typeof listPublicArticles>;
    listPage: (
      kind: "release" | "editorial",
      page: number,
      pageSize: number,
    ) => ReturnType<typeof listPublicArticlesPage>;
    listRecent: (limit: number) => ReturnType<typeof listRecentPublicArticles>;
    listAllPaths: (kind: "release" | "editorial") => ReturnType<typeof listAllPublicArticlePaths>;
  };
  /** Scoped public search (Releases/Blog/Cases/Clientes archives only) —
   * see persistence/search.ts for the ranking/bounded-hydration contract. */
  search: {
    articlesPreview: (
      kind: "release" | "editorial",
      q: string,
    ) => ReturnType<typeof searchPublicArticlesPreview>;
    articlesPage: (
      kind: "release" | "editorial",
      q: string,
      page: number,
      pageSize: number,
    ) => ReturnType<typeof searchPublicArticlesPage>;
    casesPreview: (q: string) => ReturnType<typeof searchPublicCasesPreview>;
    casesPage: (
      q: string,
      page: number,
      pageSize: number,
    ) => ReturnType<typeof searchPublicCasesPage>;
    organizationsPreview: (q: string) => ReturnType<typeof searchPublicOrganizationsPreview>;
    organizationsPage: (
      q: string,
      page: number,
      pageSize: number,
    ) => ReturnType<typeof searchPublicOrganizationsPage>;
  };
  drafts: {
    list: () => ReturnType<typeof listArticleDrafts>;
    create: (input: CreateArticleDraftInput) => ReturnType<typeof createArticleDraft>;
    get: (contentId: string) => ReturnType<typeof getArticleDraft>;
    save: (input: SaveArticleDraftInput) => ReturnType<typeof saveArticleDraft>;
    saveWithMediaReview: (
      input: Parameters<typeof saveArticleDraftWithMediaReview>[1],
    ) => ReturnType<typeof saveArticleDraftWithMediaReview>;
  };
  mediaAssets: {
    get: (mediaId: string) => ReturnType<typeof getMediaAsset>;
    getMany: (mediaIds: readonly string[]) => ReturnType<typeof getMediaAssets>;
  };
  mediaReviews: {
    list: (contentId: string) => ReturnType<typeof listMediaReviewConfirmations>;
  };
  revisions: {
    create: (input: CreateArticleRevisionInput) => ReturnType<typeof createArticleRevision>;
    get: (revisionId: string) => ReturnType<typeof getArticleRevision>;
    list: (contentId: string) => ReturnType<typeof listArticleRevisions>;
  };
  urls: {
    reserve: (
      contentId: string,
      path: string,
      now: string,
    ) => ReturnType<typeof reserveCanonicalPath>;
    get: (contentId: string) => ReturnType<typeof getCanonicalPath>;
    resolve: (path: string) => ReturnType<typeof resolvePath>;
  };
  publication: {
    publish: (
      contentId: string,
      result: ArticleProductionResult,
      actor: string,
      now: string,
    ) => ReturnType<typeof publishProductionPackage>;
    getPublished: (contentId: string) => ReturnType<typeof getPublishedArticle>;
    withdraw: (
      contentId: string,
      actor: string,
      now: string,
    ) => ReturnType<typeof withdrawPublishedArticle>;
    listEvents: (contentId: string) => ReturnType<typeof listPublicationEvents>;
  };
};

/** Pure composition: given a D1Database, returns editorial operations bound to it. No env, no request, no Cloudflare knowledge. */
export function createEditorialServices(db: D1Database): EditorialServices {
  return {
    trash: {
      articles: {
        list: () => listTrashedArticles(db),
        trash: (input) => trashArticleDraft(db, input),
        restore: (input) => restoreArticleDraft(db, input),
        permanentDelete: (input) => permanentlyDeleteArticle(db, input),
      },
      cases: {
        list: () => listTrashedCases(db),
        trash: (input) => trashCaseDraft(db, input),
        restore: (input) => restoreCaseDraft(db, input),
        dependencies: (id) => getCaseTrashDependencySummary(db, id),
        permanentDelete: (input) => permanentlyDeleteCase(db, input),
        permanentDeleteDependencies: (id) => getCasePermanentDeleteDependencySummary(db, id),
      },
      organizations: {
        list: () => listTrashedOrganizations(db),
        trash: (input) => trashOrganizationDraft(db, input),
        restore: (input) => restoreOrganizationDraft(db, input),
        dependencies: (id) => getOrganizationTrashDependencySummary(db, id),
        permanentDelete: (input) => permanentlyDeleteOrganization(db, input),
        permanentDeleteDependencies: (id) =>
          getOrganizationPermanentDeleteDependencySummary(db, id),
      },
      events: {
        list: () => listTrashedEvents(db),
        trash: (input) => trashEventDraft(db, input),
        restore: (input) => restoreEventDraft(db, input),
        permanentDelete: (input) => permanentlyDeleteEvent(db, input),
        permanentDeleteDependencies: (id) => getEventPermanentDeleteDependencySummary(db, id),
      },
    },
    cases: {
      adminList: () => listAdminCases(db),
      drafts: {
        create: (input) => createCaseDraft(db, input),
        get: (id) => getCaseDraft(db, id),
        save: (input) => saveCaseDraft(db, input),
      },
      revisions: { get: (id) => getCaseRevision(db, id) },
      publication: {
        get: (id) => getCasePublicationHead(db, id),
        events: (id) => listCaseEvents(db, id),
        publish: (id, version, actor, now) => publishCase(db, id, version, actor, now),
        withdraw: (id, version, actor, now) => withdrawCase(db, id, version, actor, now),
      },
      urls: { get: (id) => getCaseCanonicalPath(db, id) },
      reviews: { list: (id) => listCaseReviewConfirmations(db, id) },
      organizations: {
        list: () => listCaseOrganizationOptions(db),
        get: (id) => getCaseOrganizationOption(db, id),
        getActive: (id) => getActiveCaseOrganizationOption(db, id),
      },
      articleRelations: {
        listOptions: () => listArticleCaseOptions(db),
        getOptions: (ids) => getArticleCaseOptions(db, ids),
        getPublic: (ids) => getPublicCasesForArticle(db, ids),
        snapshot: (ids, current = true) => resolveArticleCaseSnapshot(db, ids, current),
      },
      public: {
        list: () => listPublicCases(db),
        get: (path) => readPublicCase(db, path),
        homeCurated: async () => getHomeCuratedCases(db, (await getHomeCaseCuration(db)).items),
        listAllPaths: () => listAllPublicCasePaths(db),
      },
      homeCuration: {
        get: () => getHomeCaseCuration(db),
        save: (input) => saveHomeCaseCuration(db, input),
      },
    },
    organizations: {
      adminList: () => listAdminOrganizations(db),
      drafts: {
        create: (input) => createOrganizationDraft(db, input),
        get: (id) => getOrganizationDraft(db, id),
        save: (input) => saveOrganizationDraft(db, input),
      },
      revisions: { get: (id) => getOrganizationRevision(db, id) },
      publication: {
        get: (id) => getOrganizationPublicationHead(db, id),
        events: (id) => listOrganizationEvents(db, id),
        publish: (id, version, actor, now) => publishOrganization(db, id, version, actor, now),
        withdraw: (id, version, actor, now) => withdrawOrganization(db, id, version, actor, now),
      },
      urls: { get: (id) => getOrganizationCanonicalPath(db, id) },
      reviews: { list: (id) => listOrganizationReviewConfirmations(db, id) },
      public: {
        list: () => listPublicOrganizations(db),
        get: (path) => readPublicOrganization(db, path),
        listAllPaths: () => listAllPublicOrganizationPaths(db),
      },
    },
    events: {
      adminList: () => listAdminEvents(db),
      drafts: {
        create: (input) => createEventDraft(db, input),
        get: (id) => getEventDraft(db, id),
        save: (input) => saveEventDraft(db, input),
      },
      revisions: { get: (id) => getEventRevision(db, id) },
      publication: {
        get: (id) => getEventPublicationHead(db, id),
        events: (id) => listEventEvents(db, id),
        publish: (id, version, actor, now) => publishEvent(db, id, version, actor, now),
        withdraw: (id, version, actor, now) => withdrawEvent(db, id, version, actor, now),
      },
      urls: { get: (id) => getEventCanonicalPath(db, id) },
      reviews: { list: (id) => listEventReviewConfirmations(db, id) },
      organizations: {
        list: () => listEventOrganizationOptions(db),
        get: (id) => getEventOrganizationOption(db, id),
        getActive: (id) => getActiveEventOrganizationOption(db, id),
      },
      options: {
        list: () => listEventOptions(db),
        get: (ids) => getEventOptions(db, ids),
      },
      public: {
        list: () => listPublicEvents(db),
        get: (path) => readPublicEvent(db, path),
        listAllPaths: () => listAllPublicEventPaths(db),
      },
    },
    adminList: () => listAdminArticles(db),
    lifecycle: {
      publish: (id, version, actor, now) => publishSavedDraft(db, id, version, actor, now),
      withdraw: (id, version, actor, now) => withdrawSavedDraft(db, id, version, actor, now),
    },
    publicArticles: {
      get: (path) => readPublicArticle(db, path),
      list: (kind) => listPublicArticles(db, kind),
      listPage: (kind, page, pageSize) => listPublicArticlesPage(db, kind, page, pageSize),
      listRecent: (limit) => listRecentPublicArticles(db, limit),
      listAllPaths: (kind) => listAllPublicArticlePaths(db, kind),
    },
    search: {
      articlesPreview: (kind, q) => searchPublicArticlesPreview(db, kind, q),
      articlesPage: (kind, q, page, pageSize) =>
        searchPublicArticlesPage(db, kind, q, page, pageSize),
      casesPreview: (q) => searchPublicCasesPreview(db, q),
      casesPage: (q, page, pageSize) => searchPublicCasesPage(db, q, page, pageSize),
      organizationsPreview: (q) => searchPublicOrganizationsPreview(db, q),
      organizationsPage: (q, page, pageSize) =>
        searchPublicOrganizationsPage(db, q, page, pageSize),
    },
    drafts: {
      list: () => listArticleDrafts(db),
      create: (input) => createArticleDraft(db, input),
      get: (contentId) => getArticleDraft(db, contentId),
      save: (input) => saveArticleDraft(db, input),
      saveWithMediaReview: (input) => saveArticleDraftWithMediaReview(db, input),
    },
    mediaAssets: {
      get: (mediaId) => getMediaAsset(db, mediaId),
      getMany: (mediaIds) => getMediaAssets(db, mediaIds),
    },
    mediaReviews: {
      list: (contentId) => listMediaReviewConfirmations(db, contentId),
    },
    revisions: {
      create: (input) => createArticleRevision(db, input),
      get: (revisionId) => getArticleRevision(db, revisionId),
      list: (contentId) => listArticleRevisions(db, contentId),
    },
    urls: {
      reserve: (contentId, path, now) => reserveCanonicalPath(db, contentId, path, now),
      get: (contentId) => getCanonicalPath(db, contentId),
      resolve: (path) => resolvePath(db, path),
    },
    publication: {
      publish: (contentId, result, actor, now) =>
        publishProductionPackage(db, contentId, result, actor, now),
      getPublished: (contentId) => getPublishedArticle(db, contentId),
      withdraw: (contentId, actor, now) => withdrawPublishedArticle(db, contentId, actor, now),
      listEvents: (contentId) => listPublicationEvents(db, contentId),
    },
  };
}
