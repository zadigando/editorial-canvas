import { contentFingerprint } from "../../../content/fingerprint.ts";
import { articleSchema } from "../../../content/validation/archive.ts";
import { editorialDocumentSchema } from "../../../content/validation/document.ts";
import { organizationBodySchema } from "../../../content/validation/organization-body.ts";
import type { D1Database } from "../db/d1-types.ts";
import { articleDraftMetadataSchema } from "../validation/draft.ts";
import { caseDraftMetadataSchema } from "../validation/case.ts";
import { organizationDraftMetadataSchema } from "../validation/organization.ts";
import { eventDraftMetadataSchema } from "../validation/event.ts";
import { matchesDraftMetadata } from "./lifecycle.ts";
import { organizationSituation } from "./organizations.ts";

export type TrashEntityType = "article" | "case" | "organization" | "event";

export type TrashLifecycleOutcome =
  | { ok: true; changed: true }
  | {
      ok: false;
      reason: "not-found" | "conflict" | "blocked" | "already-trashed" | "not-trashed";
    };

type EntityPersistence = {
  entityType: TrashEntityType;
  draftTable: "article_drafts" | "case_drafts" | "organization_drafts" | "event_drafts";
  publicationHead:
    | "article_publication_head"
    | "case_publication_head"
    | "organization_publication_head"
    | "event_publication_head";
};

const ARTICLE: EntityPersistence = {
  entityType: "article",
  draftTable: "article_drafts",
  publicationHead: "article_publication_head",
};
const CASE: EntityPersistence = {
  entityType: "case",
  draftTable: "case_drafts",
  publicationHead: "case_publication_head",
};
const ORGANIZATION: EntityPersistence = {
  entityType: "organization",
  draftTable: "organization_drafts",
  publicationHead: "organization_publication_head",
};
const EVENT: EntityPersistence = {
  entityType: "event",
  draftTable: "event_drafts",
  publicationHead: "event_publication_head",
};

type LifecycleInput = {
  contentId: string;
  expectedVersion: number;
  actor: string;
  now: string;
};

type DraftLifecycleState = {
  version: number;
  trashed_at: string | null;
  published: number;
};

async function diagnoseFailedTransition(
  db: D1Database,
  entity: EntityPersistence,
  operation: "trash" | "restore",
  input: LifecycleInput,
): Promise<TrashLifecycleOutcome> {
  const row = await db
    .prepare(
      `SELECT version, trashed_at,
       EXISTS(SELECT 1 FROM ${entity.publicationHead} WHERE content_id = ?) AS published
       FROM ${entity.draftTable} WHERE content_id = ?`,
    )
    .bind(input.contentId, input.contentId)
    .first<DraftLifecycleState>();
  if (!row) return { ok: false, reason: "not-found" };
  if (row.version !== input.expectedVersion) return { ok: false, reason: "conflict" };
  if (operation === "trash") {
    if (row.trashed_at !== null) return { ok: false, reason: "already-trashed" };
    if (row.published) return { ok: false, reason: "blocked" };
  } else if (row.trashed_at === null) {
    return { ok: false, reason: "not-trashed" };
  }
  return { ok: false, reason: "conflict" };
}

/** Event-first and state-second in one D1 batch. Both statements carry the
 * same pre-mutation eligibility, so a stale/published/already-trashed draft
 * creates neither state nor audit residue. */
async function trashDraft(
  db: D1Database,
  entity: EntityPersistence,
  input: LifecycleInput,
): Promise<TrashLifecycleOutcome> {
  const result = await db.batch([
    db
      .prepare(
        `INSERT INTO editorial_lifecycle_events
         (entity_type, content_id, operation, actor, occurred_at)
         SELECT ?, ?, 'trash', ?, ? WHERE EXISTS (
           SELECT 1 FROM ${entity.draftTable}
           WHERE content_id = ? AND version = ? AND trashed_at IS NULL
         ) AND NOT EXISTS (
           SELECT 1 FROM ${entity.publicationHead} WHERE content_id = ?
         )`,
      )
      .bind(
        entity.entityType,
        input.contentId,
        input.actor,
        input.now,
        input.contentId,
        input.expectedVersion,
        input.contentId,
      ),
    db
      .prepare(
        `UPDATE ${entity.draftTable}
         SET trashed_at = ?, trashed_by = ?, version = version + 1
         WHERE content_id = ? AND version = ? AND trashed_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM ${entity.publicationHead} WHERE content_id = ?
         )`,
      )
      .bind(input.now, input.actor, input.contentId, input.expectedVersion, input.contentId),
  ]);
  return Number(result[0]?.meta["changes"] ?? 0) === 1
    ? { ok: true, changed: true }
    : diagnoseFailedTransition(db, entity, "trash", input);
}

/** Restore intentionally has no publication-head read or write: restoring a
 * withdrawn draft never republishes it. */
async function restoreDraft(
  db: D1Database,
  entity: EntityPersistence,
  input: LifecycleInput,
): Promise<TrashLifecycleOutcome> {
  const result = await db.batch([
    db
      .prepare(
        `INSERT INTO editorial_lifecycle_events
         (entity_type, content_id, operation, actor, occurred_at)
         SELECT ?, ?, 'restore', ?, ? WHERE EXISTS (
           SELECT 1 FROM ${entity.draftTable}
           WHERE content_id = ? AND version = ? AND trashed_at IS NOT NULL
         )`,
      )
      .bind(
        entity.entityType,
        input.contentId,
        input.actor,
        input.now,
        input.contentId,
        input.expectedVersion,
      ),
    db
      .prepare(
        `UPDATE ${entity.draftTable}
         SET trashed_at = NULL, trashed_by = NULL, version = version + 1
         WHERE content_id = ? AND version = ? AND trashed_at IS NOT NULL`,
      )
      .bind(input.contentId, input.expectedVersion),
  ]);
  return Number(result[0]?.meta["changes"] ?? 0) === 1
    ? { ok: true, changed: true }
    : diagnoseFailedTransition(db, entity, "restore", input);
}

export const trashArticleDraft = (db: D1Database, input: LifecycleInput) =>
  trashDraft(db, ARTICLE, input);
export const restoreArticleDraft = (db: D1Database, input: LifecycleInput) =>
  restoreDraft(db, ARTICLE, input);
export const trashCaseDraft = (db: D1Database, input: LifecycleInput) =>
  trashDraft(db, CASE, input);
export const restoreCaseDraft = (db: D1Database, input: LifecycleInput) =>
  restoreDraft(db, CASE, input);
export const trashOrganizationDraft = (db: D1Database, input: LifecycleInput) =>
  trashDraft(db, ORGANIZATION, input);
export const restoreOrganizationDraft = (db: D1Database, input: LifecycleInput) =>
  restoreDraft(db, ORGANIZATION, input);
export const trashEventDraft = (db: D1Database, input: LifecycleInput) =>
  trashDraft(db, EVENT, input);
export const restoreEventDraft = (db: D1Database, input: LifecycleInput) =>
  restoreDraft(db, EVENT, input);

export type TrashedEditorialSituation = "draft" | "published" | "changes" | "withdrawn";

type TrashedBase = {
  id: string;
  version: number;
  situation: TrashedEditorialSituation;
  trashedAt: string;
  trashedBy: string;
  lastActivity: string;
};

export type TrashedArticleItem = TrashedBase & {
  entityType: "article";
  kind: "release" | "editorial";
  title: string;
};
export type TrashedCaseItem = TrashedBase & { entityType: "case"; title: string };
export type TrashedOrganizationItem = TrashedBase & {
  entityType: "organization";
  name: string;
};
export type TrashedEventItem = TrashedBase & { entityType: "event"; title: string };

export const TRASH_LIST_LIMIT = 100;

export async function listTrashedArticles(db: D1Database) {
  const rows = await db
    .prepare(
      `SELECT d.content_id, d.version, d.kind, d.metadata_json,
       CASE WHEN h.revision_id IS NOT NULL THEN d.document_json END AS document_json,
       d.trashed_at, d.trashed_by, h.revision_id, r.article_json, r.body_fingerprint,
       EXISTS(SELECT 1 FROM publication_events e
         WHERE e.content_id = d.content_id AND e.operation = 'publish') AS was_published,
       MAX(d.updated_at, d.trashed_at, COALESCE((SELECT MAX(occurred_at)
         FROM publication_events e WHERE e.content_id = d.content_id), d.updated_at)) AS activity,
       COUNT(*) OVER() AS total
       FROM article_drafts d
       LEFT JOIN article_publication_head h ON h.content_id = d.content_id
       LEFT JOIN article_revisions r ON r.revision_id = h.revision_id
       WHERE d.trashed_at IS NOT NULL
       ORDER BY d.trashed_at DESC, d.content_id ASC LIMIT ?`,
    )
    .bind(TRASH_LIST_LIMIT)
    .all<{
      content_id: string;
      version: number;
      kind: "release" | "editorial";
      metadata_json: string;
      document_json: string | null;
      trashed_at: string;
      trashed_by: string;
      revision_id: string | null;
      article_json: string | null;
      body_fingerprint: string | null;
      was_published: number;
      activity: string;
      total: number;
    }>();
  if (!rows.success) throw new Error("Unable to list trashed Articles");
  const items: TrashedArticleItem[] = await Promise.all(
    rows.results.map(async (row) => {
      const metadata = articleDraftMetadataSchema.parse(JSON.parse(row.metadata_json));
      let situation: TrashedEditorialSituation = row.was_published ? "withdrawn" : "draft";
      if (row.revision_id) {
        const article = articleSchema.parse(JSON.parse(row.article_json ?? "null"));
        const same =
          matchesDraftMetadata(row.kind, metadata, article) &&
          row.body_fingerprint ===
            (await contentFingerprint(
              editorialDocumentSchema.parse(JSON.parse(row.document_json ?? "null")),
            ));
        situation = same ? "published" : "changes";
      }
      return {
        id: row.content_id,
        entityType: "article",
        kind: row.kind,
        title: metadata.title,
        version: row.version,
        situation,
        trashedAt: row.trashed_at,
        trashedBy: row.trashed_by,
        lastActivity: row.activity,
      };
    }),
  );
  return { items, total: rows.results[0]?.total ?? 0, limit: TRASH_LIST_LIMIT };
}

export async function listTrashedCases(db: D1Database) {
  const rows = await db
    .prepare(
      `SELECT d.content_id, d.version, d.metadata_json, d.document_json,
       d.trashed_at, d.trashed_by, h.revision_id, r.content_fingerprint,
       (SELECT operation FROM case_publication_events e
         WHERE e.content_id = d.content_id ORDER BY id DESC LIMIT 1) AS last_operation,
       MAX(d.updated_at, d.trashed_at, COALESCE((SELECT MAX(occurred_at)
         FROM case_publication_events e WHERE e.content_id = d.content_id), d.updated_at)) AS activity,
       COUNT(*) OVER() AS total
       FROM case_drafts d
       LEFT JOIN case_publication_head h ON h.content_id = d.content_id
       LEFT JOIN case_revisions r ON r.revision_id = h.revision_id AND r.content_id = h.content_id
       WHERE d.trashed_at IS NOT NULL
       ORDER BY d.trashed_at DESC, d.content_id ASC LIMIT ?`,
    )
    .bind(TRASH_LIST_LIMIT)
    .all<{
      content_id: string;
      version: number;
      metadata_json: string;
      document_json: string;
      trashed_at: string;
      trashed_by: string;
      revision_id: string | null;
      content_fingerprint: string | null;
      last_operation: "publish" | "withdraw" | null;
      activity: string;
      total: number;
    }>();
  if (!rows.success) throw new Error("Unable to list trashed Cases");
  const items: TrashedCaseItem[] = await Promise.all(
    rows.results.map(async (row) => {
      const metadata = caseDraftMetadataSchema.parse(JSON.parse(row.metadata_json));
      const document = editorialDocumentSchema.parse(JSON.parse(row.document_json));
      const fingerprint = await contentFingerprint({ metadata, document });
      return {
        id: row.content_id,
        entityType: "case",
        title: metadata.title,
        version: row.version,
        situation: row.revision_id
          ? row.content_fingerprint === fingerprint
            ? "published"
            : "changes"
          : row.last_operation === "withdraw"
            ? "withdrawn"
            : "draft",
        trashedAt: row.trashed_at,
        trashedBy: row.trashed_by,
        lastActivity: row.activity,
      };
    }),
  );
  return { items, total: rows.results[0]?.total ?? 0, limit: TRASH_LIST_LIMIT };
}

export async function listTrashedOrganizations(db: D1Database) {
  const rows = await db
    .prepare(
      `SELECT d.content_id, d.version, d.metadata_json, d.body_json, d.trashed_at, d.trashed_by,
       h.revision_id, r.content_fingerprint, r.body_fingerprint,
       (SELECT operation FROM organization_publication_events e
         WHERE e.content_id = d.content_id ORDER BY id DESC LIMIT 1) AS last_operation,
       MAX(d.updated_at, d.trashed_at, COALESCE((SELECT MAX(occurred_at)
         FROM organization_publication_events e WHERE e.content_id = d.content_id), d.updated_at)) AS activity,
       COUNT(*) OVER() AS total
       FROM organization_drafts d
       LEFT JOIN organization_publication_head h ON h.content_id = d.content_id
       LEFT JOIN organization_revisions r
         ON r.revision_id = h.revision_id AND r.content_id = h.content_id
       WHERE d.trashed_at IS NOT NULL
       ORDER BY d.trashed_at DESC, d.content_id ASC LIMIT ?`,
    )
    .bind(TRASH_LIST_LIMIT)
    .all<{
      content_id: string;
      version: number;
      metadata_json: string;
      body_json: string;
      trashed_at: string;
      trashed_by: string;
      revision_id: string | null;
      content_fingerprint: string | null;
      body_fingerprint: string | null;
      last_operation: "publish" | "withdraw" | null;
      activity: string;
      total: number;
    }>();
  if (!rows.success) throw new Error("Unable to list trashed Organizations");
  const items: TrashedOrganizationItem[] = await Promise.all(
    rows.results.map(async (row) => {
      const metadata = organizationDraftMetadataSchema.parse(JSON.parse(row.metadata_json));
      const body = organizationBodySchema.parse(JSON.parse(row.body_json));
      return {
        id: row.content_id,
        entityType: "organization",
        name: metadata.name,
        version: row.version,
        situation: await organizationSituation({ ...row, metadata, body }),
        trashedAt: row.trashed_at,
        trashedBy: row.trashed_by,
        lastActivity: row.activity,
      };
    }),
  );
  return { items, total: rows.results[0]?.total ?? 0, limit: TRASH_LIST_LIMIT };
}

export async function listTrashedEvents(db: D1Database) {
  const rows = await db
    .prepare(
      `SELECT d.content_id, d.version, d.metadata_json, d.document_json,
       d.trashed_at, d.trashed_by, h.revision_id, r.content_fingerprint,
       (SELECT operation FROM event_publication_events e
         WHERE e.content_id = d.content_id ORDER BY id DESC LIMIT 1) AS last_operation,
       MAX(d.updated_at, d.trashed_at, COALESCE((SELECT MAX(occurred_at)
         FROM event_publication_events e WHERE e.content_id = d.content_id), d.updated_at)) AS activity,
       COUNT(*) OVER() AS total
       FROM event_drafts d
       LEFT JOIN event_publication_head h ON h.content_id = d.content_id
       LEFT JOIN event_revisions r ON r.revision_id = h.revision_id AND r.content_id = h.content_id
       WHERE d.trashed_at IS NOT NULL
       ORDER BY d.trashed_at DESC, d.content_id ASC LIMIT ?`,
    )
    .bind(TRASH_LIST_LIMIT)
    .all<{
      content_id: string;
      version: number;
      metadata_json: string;
      document_json: string;
      trashed_at: string;
      trashed_by: string;
      revision_id: string | null;
      content_fingerprint: string | null;
      last_operation: "publish" | "withdraw" | null;
      activity: string;
      total: number;
    }>();
  if (!rows.success) throw new Error("Unable to list trashed Events");
  const items: TrashedEventItem[] = await Promise.all(
    rows.results.map(async (row) => {
      const metadata = eventDraftMetadataSchema.parse(JSON.parse(row.metadata_json));
      const document = editorialDocumentSchema.parse(JSON.parse(row.document_json));
      const fingerprint = await contentFingerprint({ metadata, document });
      return {
        id: row.content_id,
        entityType: "event",
        title: metadata.title,
        version: row.version,
        situation: row.revision_id
          ? row.content_fingerprint === fingerprint
            ? "published"
            : "changes"
          : row.last_operation === "withdraw"
            ? "withdrawn"
            : "draft",
        trashedAt: row.trashed_at,
        trashedBy: row.trashed_by,
        lastActivity: row.activity,
      };
    }),
  );
  return { items, total: rows.results[0]?.total ?? 0, limit: TRASH_LIST_LIMIT };
}

export type CaseTrashDependencySummary = {
  homeCurationPosition: number | null;
  relatedArticleDraftCount: number;
};

export async function getCaseTrashDependencySummary(
  db: D1Database,
  contentId: string,
): Promise<CaseTrashDependencySummary> {
  const row = await db
    .prepare(
      `SELECT
       (SELECT position FROM home_case_curation WHERE content_id = ?) AS home_position,
       (SELECT COUNT(DISTINCT d.content_id) FROM article_drafts d,
         json_each(d.metadata_json, '$.caseIds') ref
         WHERE ref.value = ?) AS article_count`,
    )
    .bind(contentId, contentId)
    .first<{ home_position: number | null; article_count: number }>();
  return {
    homeCurationPosition: row?.home_position ?? null,
    relatedArticleDraftCount: Number(row?.article_count ?? 0),
  };
}

export type OrganizationTrashDependencySummary = {
  referencedByCaseCount: number;
  referencedByArticleCount: number;
};

export async function getOrganizationTrashDependencySummary(
  db: D1Database,
  contentId: string,
): Promise<OrganizationTrashDependencySummary> {
  const row = await db
    .prepare(
      `SELECT
       (SELECT COUNT(DISTINCT d.content_id) FROM case_drafts d,
         json_each(d.metadata_json, '$.organizationRefs') ref
         WHERE json_extract(ref.value, '$.organizationId') = ?) AS case_count,
       (SELECT COUNT(DISTINCT d.content_id) FROM article_drafts d,
         json_each(d.metadata_json, '$.organizationRefs') ref
         WHERE json_extract(ref.value, '$.organizationId') = ?) AS article_count`,
    )
    .bind(contentId, contentId)
    .first<{ case_count: number; article_count: number }>();
  return {
    referencedByCaseCount: Number(row?.case_count ?? 0),
    referencedByArticleCount: Number(row?.article_count ?? 0),
  };
}
