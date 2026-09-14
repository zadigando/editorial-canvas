import type { D1Database, D1PreparedStatement } from "../db/d1-types.ts";
import { CorruptPersistedDataError } from "./errors.ts";

export type PermanentDeleteInput = {
  contentId: string;
  expectedVersion: number;
  actor: string;
  now: string;
  attemptId: string;
};

export type ArticlePermanentDeleteBlockers = {
  publicationHead: boolean;
};

export type CasePermanentDeleteBlockers = {
  publicationHead: boolean;
  homeCurationPosition: number | null;
  relatedArticleDraftCount: number;
};

export type OrganizationPermanentDeleteBlockers = {
  publicationHead: boolean;
  referencedByCaseCount: number;
  referencedByArticleCount: number;
  referencedByEventCount: number;
};

export type EventPermanentDeleteBlockers = {
  publicationHead: boolean;
  relatedCaseDraftCount: number;
  relatedArticleDraftCount: number;
};

export type CasePermanentDeleteDependencySummary = CasePermanentDeleteBlockers & {
  deletable: boolean;
};

export type OrganizationPermanentDeleteDependencySummary = OrganizationPermanentDeleteBlockers & {
  deletable: boolean;
};

export type EventPermanentDeleteDependencySummary = EventPermanentDeleteBlockers & {
  deletable: boolean;
};

export type PermanentDeleteOutcome<Blockers> =
  | { ok: true; deleted: true }
  | { ok: false; reason: "not-found" | "conflict" | "not-trashed" }
  | { ok: false; reason: "blocked"; blockers: Blockers };

type EntityType = "article" | "case" | "organization" | "event";

type EntityConfig = {
  entityType: EntityType;
  rootTable: "articles" | "cases" | "organizations" | "events";
  draftTable: "article_drafts" | "case_drafts" | "organization_drafts" | "event_drafts";
  publicationHead:
    | "article_publication_head"
    | "case_publication_head"
    | "organization_publication_head"
    | "event_publication_head";
  labelPath: "$.title" | "$.name";
  ownedTables: readonly string[];
  admissionDependencyGuard: string;
};

const ARTICLE: EntityConfig = {
  entityType: "article",
  rootTable: "articles",
  draftTable: "article_drafts",
  publicationHead: "article_publication_head",
  labelPath: "$.title",
  ownedTables: [
    "media_review_confirmations",
    "publication_events",
    "article_revisions",
    "article_drafts",
  ],
  admissionDependencyGuard: "1 = 1",
};

const CASE: EntityConfig = {
  entityType: "case",
  rootTable: "cases",
  draftTable: "case_drafts",
  publicationHead: "case_publication_head",
  labelPath: "$.title",
  ownedTables: [
    "case_media_review_confirmations",
    "case_publication_events",
    "case_revisions",
    "case_drafts",
  ],
  admissionDependencyGuard: `NOT EXISTS (
      SELECT 1 FROM home_case_curation WHERE content_id = d.content_id
    ) AND NOT EXISTS (
      SELECT 1 FROM article_drafts article_draft,
        json_each(article_draft.metadata_json, '$.caseIds') reference
      WHERE reference.value = d.content_id
    )`,
};

const ORGANIZATION: EntityConfig = {
  entityType: "organization",
  rootTable: "organizations",
  draftTable: "organization_drafts",
  publicationHead: "organization_publication_head",
  labelPath: "$.name",
  ownedTables: [
    "organization_media_review_confirmations",
    "organization_publication_events",
    "organization_revisions",
    "organization_drafts",
  ],
  // Extended for Events: an Organization referenced by ANY Event draft's
  // organizationRefs (Event↔Organization is the strict/blocking snapshot
  // relationship — see events.ts's resolveEventOrganizationSnapshots) must
  // block Organization Permanent Delete exactly like a Case/Article
  // reference already does. Never silently ignored.
  admissionDependencyGuard: `NOT EXISTS (
      SELECT 1 FROM case_drafts case_draft,
        json_each(case_draft.metadata_json, '$.organizationRefs') reference
      WHERE json_extract(reference.value, '$.organizationId') = d.content_id
    ) AND NOT EXISTS (
      SELECT 1 FROM article_drafts article_draft,
        json_each(article_draft.metadata_json, '$.organizationRefs') reference
      WHERE json_extract(reference.value, '$.organizationId') = d.content_id
    ) AND NOT EXISTS (
      SELECT 1 FROM event_drafts event_draft,
        json_each(event_draft.metadata_json, '$.organizationRefs') reference
      WHERE json_extract(reference.value, '$.organizationId') = d.content_id
    )`,
};

const EVENT: EntityConfig = {
  entityType: "event",
  rootTable: "events",
  draftTable: "event_drafts",
  publicationHead: "event_publication_head",
  labelPath: "$.title",
  ownedTables: [
    "event_media_review_confirmations",
    "event_publication_events",
    "event_revisions",
    "event_drafts",
  ],
  // Dependency guards operate against CURRENT drafts only, same as every
  // other entity's Permanent Delete model (no historical-revision blockers).
  admissionDependencyGuard: `NOT EXISTS (
      SELECT 1 FROM case_drafts case_draft,
        json_each(case_draft.metadata_json, '$.eventIds') reference
      WHERE reference.value = d.content_id
    ) AND NOT EXISTS (
      SELECT 1 FROM article_drafts article_draft,
        json_each(article_draft.metadata_json, '$.eventIds') reference
      WHERE reference.value = d.content_id
    )`,
};

type DraftState = {
  version: number;
  trashed_at: string | null;
  label_type: string | null;
  entity_label: string | null;
  publication_head: number;
};

function assertDeletableLabel(entity: EntityConfig, row: DraftState) {
  if (row.label_type !== "text" || !row.entity_label?.trim())
    throw new CorruptPersistedDataError(`${entity.draftTable} permanent-delete entity label`, null);
}

function admittedDelete(
  db: D1Database,
  entity: EntityConfig,
  table: string,
  input: PermanentDeleteInput,
): D1PreparedStatement {
  return db
    .prepare(
      `DELETE FROM ${table} WHERE content_id = ? AND EXISTS (
        SELECT 1 FROM editorial_lifecycle_events
        WHERE attempt_id = ? AND entity_type = ? AND content_id = ?
          AND operation = 'permanent-delete'
      )`,
    )
    .bind(input.contentId, input.attemptId, entity.entityType, input.contentId);
}

function admission(
  db: D1Database,
  entity: EntityConfig,
  input: PermanentDeleteInput,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO editorial_lifecycle_events
       (attempt_id, entity_type, content_id, operation, entity_label, actor, occurred_at)
       SELECT ?, ?, d.content_id, 'permanent-delete',
         json_extract(d.metadata_json, ?), ?, ?
       FROM ${entity.draftTable} d
       INNER JOIN ${entity.rootTable} root ON root.content_id = d.content_id
       WHERE d.content_id = ? AND d.version = ? AND d.trashed_at IS NOT NULL
         AND json_type(d.metadata_json, ?) = 'text'
         AND length(trim(json_extract(d.metadata_json, ?))) > 0
         AND NOT EXISTS (
           SELECT 1 FROM ${entity.publicationHead} WHERE content_id = d.content_id
         )
         AND ${entity.admissionDependencyGuard}`,
    )
    .bind(
      input.attemptId,
      entity.entityType,
      entity.labelPath,
      input.actor,
      input.now,
      input.contentId,
      input.expectedVersion,
      entity.labelPath,
      entity.labelPath,
    );
}

async function articleDiagnosis(
  db: D1Database,
  input: PermanentDeleteInput,
): Promise<PermanentDeleteOutcome<ArticlePermanentDeleteBlockers>> {
  const row = await db
    .prepare(
      `SELECT d.version, d.trashed_at,
       json_type(d.metadata_json, '$.title') AS label_type,
       json_extract(d.metadata_json, '$.title') AS entity_label,
       EXISTS(SELECT 1 FROM article_publication_head WHERE content_id = d.content_id)
         AS publication_head
       FROM article_drafts d INNER JOIN articles root ON root.content_id = d.content_id
       WHERE d.content_id = ?`,
    )
    .bind(input.contentId)
    .first<DraftState>();
  if (!row) return { ok: false, reason: "not-found" };
  if (row.version !== input.expectedVersion) return { ok: false, reason: "conflict" };
  if (row.trashed_at === null) return { ok: false, reason: "not-trashed" };
  if (row.publication_head)
    return { ok: false, reason: "blocked", blockers: { publicationHead: true } };
  assertDeletableLabel(ARTICLE, row);
  return { ok: false, reason: "conflict" };
}

type CaseDraftState = DraftState & {
  home_position: number | null;
  article_count: number;
};

async function caseDiagnosis(
  db: D1Database,
  input: PermanentDeleteInput,
): Promise<PermanentDeleteOutcome<CasePermanentDeleteBlockers>> {
  const row = await db
    .prepare(
      `SELECT d.version, d.trashed_at,
       json_type(d.metadata_json, '$.title') AS label_type,
       json_extract(d.metadata_json, '$.title') AS entity_label,
       EXISTS(SELECT 1 FROM case_publication_head WHERE content_id = d.content_id)
         AS publication_head,
       (SELECT position FROM home_case_curation WHERE content_id = d.content_id)
         AS home_position,
       (SELECT COUNT(DISTINCT article_draft.content_id)
        FROM article_drafts article_draft,
          json_each(article_draft.metadata_json, '$.caseIds') reference
        WHERE reference.value = d.content_id) AS article_count
       FROM case_drafts d INNER JOIN cases root ON root.content_id = d.content_id
       WHERE d.content_id = ?`,
    )
    .bind(input.contentId)
    .first<CaseDraftState>();
  if (!row) return { ok: false, reason: "not-found" };
  if (row.version !== input.expectedVersion) return { ok: false, reason: "conflict" };
  if (row.trashed_at === null) return { ok: false, reason: "not-trashed" };
  const blockers: CasePermanentDeleteBlockers = {
    publicationHead: Boolean(row.publication_head),
    homeCurationPosition: row.home_position ?? null,
    relatedArticleDraftCount: Number(row.article_count),
  };
  if (
    blockers.publicationHead ||
    blockers.homeCurationPosition !== null ||
    blockers.relatedArticleDraftCount > 0
  )
    return { ok: false, reason: "blocked", blockers };
  assertDeletableLabel(CASE, row);
  return { ok: false, reason: "conflict" };
}

type OrganizationDraftState = DraftState & {
  case_count: number;
  article_count: number;
  event_count: number;
};

async function organizationDiagnosis(
  db: D1Database,
  input: PermanentDeleteInput,
): Promise<PermanentDeleteOutcome<OrganizationPermanentDeleteBlockers>> {
  const row = await db
    .prepare(
      `SELECT d.version, d.trashed_at,
       json_type(d.metadata_json, '$.name') AS label_type,
       json_extract(d.metadata_json, '$.name') AS entity_label,
       EXISTS(SELECT 1 FROM organization_publication_head WHERE content_id = d.content_id)
         AS publication_head,
       (SELECT COUNT(DISTINCT case_draft.content_id)
        FROM case_drafts case_draft,
          json_each(case_draft.metadata_json, '$.organizationRefs') reference
        WHERE json_extract(reference.value, '$.organizationId') = d.content_id) AS case_count,
       (SELECT COUNT(DISTINCT article_draft.content_id)
        FROM article_drafts article_draft,
          json_each(article_draft.metadata_json, '$.organizationRefs') reference
        WHERE json_extract(reference.value, '$.organizationId') = d.content_id) AS article_count,
       (SELECT COUNT(DISTINCT event_draft.content_id)
        FROM event_drafts event_draft,
          json_each(event_draft.metadata_json, '$.organizationRefs') reference
        WHERE json_extract(reference.value, '$.organizationId') = d.content_id) AS event_count
       FROM organization_drafts d
       INNER JOIN organizations root ON root.content_id = d.content_id
       WHERE d.content_id = ?`,
    )
    .bind(input.contentId)
    .first<OrganizationDraftState>();
  if (!row) return { ok: false, reason: "not-found" };
  if (row.version !== input.expectedVersion) return { ok: false, reason: "conflict" };
  if (row.trashed_at === null) return { ok: false, reason: "not-trashed" };
  const blockers: OrganizationPermanentDeleteBlockers = {
    publicationHead: Boolean(row.publication_head),
    referencedByCaseCount: Number(row.case_count),
    referencedByArticleCount: Number(row.article_count),
    referencedByEventCount: Number(row.event_count),
  };
  if (
    blockers.publicationHead ||
    blockers.referencedByCaseCount > 0 ||
    blockers.referencedByArticleCount > 0 ||
    blockers.referencedByEventCount > 0
  )
    return { ok: false, reason: "blocked", blockers };
  assertDeletableLabel(ORGANIZATION, row);
  return { ok: false, reason: "conflict" };
}

type EventDraftState = DraftState & {
  case_count: number;
  article_count: number;
};

async function eventDiagnosis(
  db: D1Database,
  input: PermanentDeleteInput,
): Promise<PermanentDeleteOutcome<EventPermanentDeleteBlockers>> {
  const row = await db
    .prepare(
      `SELECT d.version, d.trashed_at,
       json_type(d.metadata_json, '$.title') AS label_type,
       json_extract(d.metadata_json, '$.title') AS entity_label,
       EXISTS(SELECT 1 FROM event_publication_head WHERE content_id = d.content_id)
         AS publication_head,
       (SELECT COUNT(DISTINCT case_draft.content_id)
        FROM case_drafts case_draft,
          json_each(case_draft.metadata_json, '$.eventIds') reference
        WHERE reference.value = d.content_id) AS case_count,
       (SELECT COUNT(DISTINCT article_draft.content_id)
        FROM article_drafts article_draft,
          json_each(article_draft.metadata_json, '$.eventIds') reference
        WHERE reference.value = d.content_id) AS article_count
       FROM event_drafts d INNER JOIN events root ON root.content_id = d.content_id
       WHERE d.content_id = ?`,
    )
    .bind(input.contentId)
    .first<EventDraftState>();
  if (!row) return { ok: false, reason: "not-found" };
  if (row.version !== input.expectedVersion) return { ok: false, reason: "conflict" };
  if (row.trashed_at === null) return { ok: false, reason: "not-trashed" };
  const blockers: EventPermanentDeleteBlockers = {
    publicationHead: Boolean(row.publication_head),
    relatedCaseDraftCount: Number(row.case_count),
    relatedArticleDraftCount: Number(row.article_count),
  };
  if (
    blockers.publicationHead ||
    blockers.relatedCaseDraftCount > 0 ||
    blockers.relatedArticleDraftCount > 0
  )
    return { ok: false, reason: "blocked", blockers };
  assertDeletableLabel(EVENT, row);
  return { ok: false, reason: "conflict" };
}

async function permanentlyDelete<Blockers>(
  db: D1Database,
  entity: EntityConfig,
  input: PermanentDeleteInput,
  diagnose: (
    db: D1Database,
    input: PermanentDeleteInput,
  ) => Promise<PermanentDeleteOutcome<Blockers>>,
): Promise<PermanentDeleteOutcome<Blockers>> {
  if (!input.attemptId.trim()) throw new Error("Permanent Delete attemptId must not be empty");
  const result = await db.batch([
    admission(db, entity, input),
    ...entity.ownedTables.map((table) => admittedDelete(db, entity, table, input)),
    admittedDelete(db, entity, entity.rootTable, input),
  ]);
  const admitted = Number(result[0]?.meta["changes"] ?? 0);
  const deleted = Number(result.at(-1)?.meta["changes"] ?? 0);
  if (admitted === 1 && deleted === 1) return { ok: true, deleted: true };
  if (admitted !== 0 || deleted !== 0)
    throw new Error("Permanent Delete transaction completed with an inconsistent result");
  return diagnose(db, input);
}

export function permanentlyDeleteArticle(
  db: D1Database,
  input: PermanentDeleteInput,
): Promise<PermanentDeleteOutcome<ArticlePermanentDeleteBlockers>> {
  return permanentlyDelete(db, ARTICLE, input, articleDiagnosis);
}

export function permanentlyDeleteCase(
  db: D1Database,
  input: PermanentDeleteInput,
): Promise<PermanentDeleteOutcome<CasePermanentDeleteBlockers>> {
  return permanentlyDelete(db, CASE, input, caseDiagnosis);
}

export function permanentlyDeleteOrganization(
  db: D1Database,
  input: PermanentDeleteInput,
): Promise<PermanentDeleteOutcome<OrganizationPermanentDeleteBlockers>> {
  return permanentlyDelete(db, ORGANIZATION, input, organizationDiagnosis);
}

export function permanentlyDeleteEvent(
  db: D1Database,
  input: PermanentDeleteInput,
): Promise<PermanentDeleteOutcome<EventPermanentDeleteBlockers>> {
  return permanentlyDelete(db, EVENT, input, eventDiagnosis);
}

/** Informational pre-confirmation preview only. Permanent Delete admission
 * re-evaluates every blocker atomically and never trusts this result. */
export async function getCasePermanentDeleteDependencySummary(
  db: D1Database,
  contentId: string,
): Promise<CasePermanentDeleteDependencySummary> {
  const row = await db
    .prepare(
      `SELECT
       EXISTS(SELECT 1 FROM case_publication_head WHERE content_id = ?) AS publication_head,
       (SELECT position FROM home_case_curation WHERE content_id = ?) AS home_position,
       (SELECT COUNT(DISTINCT article_draft.content_id)
        FROM article_drafts article_draft,
          json_each(article_draft.metadata_json, '$.caseIds') reference
        WHERE reference.value = ?) AS article_count`,
    )
    .bind(contentId, contentId, contentId)
    .first<{
      publication_head: number;
      home_position: number | null;
      article_count: number;
    }>();
  if (!row) throw new Error("Unable to preview Case Permanent Delete dependencies");
  const summary = {
    publicationHead: Boolean(row.publication_head),
    homeCurationPosition: row.home_position ?? null,
    relatedArticleDraftCount: Number(row.article_count),
  };
  return {
    ...summary,
    deletable:
      !summary.publicationHead &&
      summary.homeCurationPosition === null &&
      summary.relatedArticleDraftCount === 0,
  };
}

/** Informational pre-confirmation preview only. Permanent Delete admission
 * re-evaluates every blocker atomically and never trusts this result. */
export async function getOrganizationPermanentDeleteDependencySummary(
  db: D1Database,
  contentId: string,
): Promise<OrganizationPermanentDeleteDependencySummary> {
  const row = await db
    .prepare(
      `SELECT
       EXISTS(SELECT 1 FROM organization_publication_head WHERE content_id = ?)
         AS publication_head,
       (SELECT COUNT(DISTINCT case_draft.content_id)
        FROM case_drafts case_draft,
          json_each(case_draft.metadata_json, '$.organizationRefs') reference
        WHERE json_extract(reference.value, '$.organizationId') = ?) AS case_count,
       (SELECT COUNT(DISTINCT article_draft.content_id)
        FROM article_drafts article_draft,
          json_each(article_draft.metadata_json, '$.organizationRefs') reference
        WHERE json_extract(reference.value, '$.organizationId') = ?) AS article_count,
       (SELECT COUNT(DISTINCT event_draft.content_id)
        FROM event_drafts event_draft,
          json_each(event_draft.metadata_json, '$.organizationRefs') reference
        WHERE json_extract(reference.value, '$.organizationId') = ?) AS event_count`,
    )
    .bind(contentId, contentId, contentId, contentId)
    .first<{
      publication_head: number;
      case_count: number;
      article_count: number;
      event_count: number;
    }>();
  if (!row) throw new Error("Unable to preview Organization Permanent Delete dependencies");
  const summary = {
    publicationHead: Boolean(row.publication_head),
    referencedByCaseCount: Number(row.case_count),
    referencedByArticleCount: Number(row.article_count),
    referencedByEventCount: Number(row.event_count),
  };
  return {
    ...summary,
    deletable:
      !summary.publicationHead &&
      summary.referencedByCaseCount === 0 &&
      summary.referencedByArticleCount === 0 &&
      summary.referencedByEventCount === 0,
  };
}

/** Informational pre-confirmation preview only. Permanent Delete admission
 * re-evaluates every blocker atomically and never trusts this result. */
export async function getEventPermanentDeleteDependencySummary(
  db: D1Database,
  contentId: string,
): Promise<EventPermanentDeleteDependencySummary> {
  const row = await db
    .prepare(
      `SELECT
       EXISTS(SELECT 1 FROM event_publication_head WHERE content_id = ?) AS publication_head,
       (SELECT COUNT(DISTINCT case_draft.content_id)
        FROM case_drafts case_draft,
          json_each(case_draft.metadata_json, '$.eventIds') reference
        WHERE reference.value = ?) AS case_count,
       (SELECT COUNT(DISTINCT article_draft.content_id)
        FROM article_drafts article_draft,
          json_each(article_draft.metadata_json, '$.eventIds') reference
        WHERE reference.value = ?) AS article_count`,
    )
    .bind(contentId, contentId, contentId)
    .first<{
      publication_head: number;
      case_count: number;
      article_count: number;
    }>();
  if (!row) throw new Error("Unable to preview Event Permanent Delete dependencies");
  const summary = {
    publicationHead: Boolean(row.publication_head),
    relatedCaseDraftCount: Number(row.case_count),
    relatedArticleDraftCount: Number(row.article_count),
  };
  return {
    ...summary,
    deletable:
      !summary.publicationHead &&
      summary.relatedCaseDraftCount === 0 &&
      summary.relatedArticleDraftCount === 0,
  };
}

export type DanglingDraftRelationship = {
  sourceEntityType: "article" | "case";
  sourceContentId: string;
  targetEntityType: "case" | "organization";
  targetContentId: string | null;
};

export const DRAFT_RELATIONSHIP_AUDIT_LIMIT = 100;

/** Read-only upgrade preflight. It never repairs or detaches metadata; callers
 * must resolve every reported relationship before considering migration 0008
 * safe for that database. Invalid JSON fails the query instead of being
 * silently interpreted as an empty relationship set. */
export async function auditDraftRelationshipIntegrity(db: D1Database) {
  const rows = await db
    .prepare(
      `WITH dangling AS (
        SELECT 'article' AS source_type, article_draft.content_id AS source_id,
          'case' AS target_type, CAST(reference.value AS TEXT) AS target_id
        FROM article_drafts article_draft,
          json_each(article_draft.metadata_json, '$.caseIds') reference
        WHERE NOT EXISTS (
          SELECT 1 FROM cases WHERE content_id = reference.value
        )
        UNION ALL
        SELECT 'article', article_draft.content_id, 'organization',
          CAST(json_extract(reference.value, '$.organizationId') AS TEXT)
        FROM article_drafts article_draft,
          json_each(article_draft.metadata_json, '$.organizationRefs') reference
        WHERE NOT EXISTS (
          SELECT 1 FROM organizations
          WHERE content_id = json_extract(reference.value, '$.organizationId')
        )
        UNION ALL
        SELECT 'case', case_draft.content_id, 'organization',
          CAST(json_extract(reference.value, '$.organizationId') AS TEXT)
        FROM case_drafts case_draft,
          json_each(case_draft.metadata_json, '$.organizationRefs') reference
        WHERE NOT EXISTS (
          SELECT 1 FROM organizations
          WHERE content_id = json_extract(reference.value, '$.organizationId')
        )
      )
      SELECT source_type, source_id, target_type, target_id, COUNT(*) OVER() AS total
      FROM dangling
      ORDER BY source_type ASC, source_id ASC, target_type ASC, target_id ASC
      LIMIT ?`,
    )
    .bind(DRAFT_RELATIONSHIP_AUDIT_LIMIT)
    .all<{
      source_type: "article" | "case";
      source_id: string;
      target_type: "case" | "organization";
      target_id: string | null;
      total: number;
    }>();
  if (!rows.success) throw new Error("Unable to audit persisted draft relationships");
  return {
    valid: rows.results.length === 0,
    issues: rows.results.map((row): DanglingDraftRelationship => ({
      sourceEntityType: row.source_type,
      sourceContentId: row.source_id,
      targetEntityType: row.target_type,
      targetContentId: row.target_id,
    })),
    total: Number(rows.results[0]?.total ?? 0),
    limit: DRAFT_RELATIONSHIP_AUDIT_LIMIT,
  };
}
