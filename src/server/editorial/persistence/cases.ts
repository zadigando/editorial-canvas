import type {
  Case,
  CaseCoverImage,
  Organization,
  OrganizationReference,
} from "../../../content/domain/archive.ts";
import type {
  CaseOrganizationSnapshot,
  CaseRevisionContent,
} from "../../../content/domain/case-revision.ts";
import type { EditorialDocument, EditorialInline } from "../../../content/domain/document.ts";
import { caseMediaReviewTargets, caseNativeMediaUsages } from "../../../content/case-media.ts";
import { canonicalContentJson, contentFingerprint } from "../../../content/fingerprint.ts";
import {
  caseSchema,
  organizationSchema,
  publicUrlSchema,
} from "../../../content/validation/archive.ts";
import { editorialDocumentSchema } from "../../../content/validation/document.ts";
import type { D1Database, D1PreparedStatement } from "../db/d1-types.ts";
import { mediaAssetMatchesUsage, mediaReviewFingerprints } from "../media-review.ts";
import {
  caseDraftMetadataSchema,
  caseDraftRowSchema,
  caseOrganizationSnapshotsMatch,
  caseOrganizationSnapshotSchema,
  caseRevisionContentSchema,
  type CaseDraftMetadata,
  type CaseDraftRow,
} from "../validation/case.ts";
import {
  caseSearchIndexDeleteStatements,
  caseSearchIndexUpsertStatements,
} from "./search-index.ts";
import { organizationDraftMetadataSchema } from "../validation/organization.ts";
import { CorruptPersistedDataError } from "./errors.ts";
import { getMediaAsset, getMediaAssets } from "./media-assets.ts";

export const CASE_ADMIN_LIST_LIMIT = 100;
export const PUBLIC_CASE_LIST_LIMIT = 50;
export const ARTICLE_CASE_OPTION_LIMIT = 100;
export const ARTICLE_CASE_RELATION_LIMIT = 20;

// SEO Slice 4: same generic site-relative path validator canonical-urls.ts
// uses for Article aliases — deliberately not the `/cases/<slug>` shape
// reserveCasePath enforces for a *primary* path.
const legacyAliasPathSchema = publicUrlSchema.shape.canonicalPath;

type DraftDbRow = {
  content_id: string;
  version: number;
  metadata_json: string;
  document_json: string;
  created_at: string;
  updated_at: string;
  trashed_at: string | null;
  trashed_by: string | null;
};

function parseDraft(row: DraftDbRow): CaseDraftRow {
  try {
    const parsed = caseDraftRowSchema.safeParse({
      contentId: row.content_id,
      version: row.version,
      metadata: JSON.parse(row.metadata_json),
      document: JSON.parse(row.document_json),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      trashedAt: row.trashed_at,
      trashedBy: row.trashed_by,
    });
    if (!parsed.success) throw parsed.error;
    return parsed.data;
  } catch (cause) {
    throw new CorruptPersistedDataError(`case_drafts.${row.content_id}`, cause);
  }
}

export function proposedCaseSlug(title: string) {
  return title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 120)
    .replace(/-$/, "");
}

export async function createCaseDraft(
  db: D1Database,
  input: {
    contentId: string;
    metadata: CaseDraftMetadata;
    document: EditorialDocument;
    now: string;
  },
) {
  const metadata = caseDraftMetadataSchema.parse(input.metadata);
  const document = editorialDocumentSchema.parse(input.document);
  await db.batch([
    db
      .prepare("INSERT INTO cases (content_id, created_at) VALUES (?, ?)")
      .bind(input.contentId, input.now),
    db
      .prepare(
        `INSERT INTO case_drafts
         (content_id, version, metadata_json, document_json, created_at, updated_at)
         VALUES (?, 1, ?, ?, ?, ?)`,
      )
      .bind(
        input.contentId,
        JSON.stringify(metadata),
        JSON.stringify(document),
        input.now,
        input.now,
      ),
  ]);
  return (await getCaseDraft(db, input.contentId))!;
}

export async function getCaseDraft(db: D1Database, contentId: string) {
  const row = await db
    .prepare(
      `SELECT content_id, version, metadata_json, document_json, created_at, updated_at,
       trashed_at, trashed_by
       FROM case_drafts WHERE content_id = ?`,
    )
    .bind(contentId)
    .first<DraftDbRow>();
  return row ? parseDraft(row) : null;
}

export type CaseReviewConfirmation = {
  contentId: string;
  target: string;
  mediaId: string;
  rightsFingerprint: string | null;
  rightsConfirmedBy: string | null;
  rightsConfirmedAt: string | null;
  accessibilityFingerprint: string | null;
  accessibilityConfirmedBy: string | null;
  accessibilityConfirmedAt: string | null;
};

export type CaseReviewWrite = Omit<CaseReviewConfirmation, "contentId">;

export async function listCaseReviewConfirmations(db: D1Database, contentId: string) {
  const rows = await db
    .prepare(
      `SELECT content_id, target, media_id, rights_fingerprint, rights_confirmed_by,
       rights_confirmed_at, accessibility_fingerprint, accessibility_confirmed_by,
       accessibility_confirmed_at FROM case_media_review_confirmations WHERE content_id = ?
       ORDER BY target ASC`,
    )
    .bind(contentId)
    .all<{
      content_id: string;
      target: string;
      media_id: string;
      rights_fingerprint: string | null;
      rights_confirmed_by: string | null;
      rights_confirmed_at: string | null;
      accessibility_fingerprint: string | null;
      accessibility_confirmed_by: string | null;
      accessibility_confirmed_at: string | null;
    }>();
  return rows.results.map((row) => ({
    contentId: row.content_id,
    target: row.target,
    mediaId: row.media_id,
    rightsFingerprint: row.rights_fingerprint,
    rightsConfirmedBy: row.rights_confirmed_by,
    rightsConfirmedAt: row.rights_confirmed_at,
    accessibilityFingerprint: row.accessibility_fingerprint,
    accessibilityConfirmedBy: row.accessibility_confirmed_by,
    accessibilityConfirmedAt: row.accessibility_confirmed_at,
  }));
}

function reviewReplacementStatements(
  db: D1Database,
  contentId: string,
  generation: string,
  confirmations: readonly CaseReviewWrite[],
): D1PreparedStatement[] {
  const guard =
    "EXISTS (SELECT 1 FROM case_drafts WHERE content_id = ? AND media_review_generation = ?)";
  return [
    db
      .prepare(`DELETE FROM case_media_review_confirmations WHERE content_id = ? AND ${guard}`)
      .bind(contentId, contentId, generation),
    ...confirmations.map((item) =>
      db
        .prepare(
          `INSERT INTO case_media_review_confirmations
          (content_id, target, media_id, rights_fingerprint, rights_confirmed_by,
           rights_confirmed_at, accessibility_fingerprint, accessibility_confirmed_by,
           accessibility_confirmed_at)
          SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard}`,
        )
        .bind(
          contentId,
          item.target,
          item.mediaId,
          item.rightsFingerprint,
          item.rightsConfirmedBy,
          item.rightsConfirmedAt,
          item.accessibilityFingerprint,
          item.accessibilityConfirmedBy,
          item.accessibilityConfirmedAt,
          contentId,
          generation,
        ),
    ),
  ];
}

export async function saveCaseDraft(
  db: D1Database,
  input: {
    contentId: string;
    expectedVersion: number;
    metadata: CaseDraftMetadata;
    document: EditorialDocument;
    confirmations: readonly CaseReviewWrite[];
    now: string;
  },
): Promise<
  | { ok: true; draft: CaseDraftRow }
  | { ok: false; reason: "not-found" | "stale-version"; currentVersion?: number }
> {
  const metadata = caseDraftMetadataSchema.parse(input.metadata);
  const document = editorialDocumentSchema.parse(input.document);
  const generation = crypto.randomUUID();
  const result = await db.batch([
    db
      .prepare(
        `UPDATE case_drafts SET version = version + 1, metadata_json = ?, document_json = ?,
         updated_at = ?, media_review_generation = ?
         WHERE content_id = ? AND version = ? AND trashed_at IS NULL`,
      )
      .bind(
        JSON.stringify(metadata),
        JSON.stringify(document),
        input.now,
        generation,
        input.contentId,
        input.expectedVersion,
      ),
    ...reviewReplacementStatements(db, input.contentId, generation, input.confirmations),
    db
      .prepare(
        `UPDATE case_drafts SET media_review_generation = NULL
         WHERE content_id = ? AND media_review_generation = ?`,
      )
      .bind(input.contentId, generation),
  ]);
  if (Number(result[0]?.meta["changes"] ?? 0) === 1)
    return { ok: true, draft: (await getCaseDraft(db, input.contentId))! };
  const current = await getCaseDraft(db, input.contentId);
  return current
    ? { ok: false, reason: "stale-version", currentVersion: current.version }
    : { ok: false, reason: "not-found" };
}

export async function caseReviewWrites(
  metadata: CaseDraftMetadata,
  document: EditorialDocument,
  requested: readonly {
    target: string;
    mediaId: string;
    rightsConfirmed: boolean;
    accessibilityConfirmed: boolean;
  }[],
  previous: readonly CaseReviewConfirmation[],
  actor: string,
  now: string,
): Promise<CaseReviewWrite[]> {
  const usages = caseNativeMediaUsages({ cover: metadata.cover, document });
  const byTarget = new Map(requested.map((item) => [item.target, item]));
  if (
    byTarget.size !== requested.length ||
    requested.some(
      (item) =>
        !usages.some((usage) => usage.target === item.target && usage.mediaId === item.mediaId),
    )
  )
    throw new Error("Invalid Case media review request");
  const existing = new Map(previous.map((item) => [item.target, item]));
  return Promise.all(
    usages.map(async (usage) => {
      const intent = byTarget.get(usage.target);
      const prior = existing.get(usage.target);
      const fingerprints = await mediaReviewFingerprints(usage);
      const keepRights =
        intent?.rightsConfirmed &&
        prior?.mediaId === usage.mediaId &&
        prior.rightsFingerprint === fingerprints.rights;
      const keepAccessibility =
        intent?.accessibilityConfirmed &&
        prior?.mediaId === usage.mediaId &&
        prior.accessibilityFingerprint === fingerprints.accessibility;
      return {
        target: usage.target,
        mediaId: usage.mediaId,
        rightsFingerprint: intent?.rightsConfirmed ? fingerprints.rights : null,
        rightsConfirmedBy: intent?.rightsConfirmed
          ? keepRights
            ? (prior?.rightsConfirmedBy ?? actor)
            : actor
          : null,
        rightsConfirmedAt: intent?.rightsConfirmed
          ? keepRights
            ? (prior?.rightsConfirmedAt ?? now)
            : now
          : null,
        accessibilityFingerprint: intent?.accessibilityConfirmed
          ? fingerprints.accessibility
          : null,
        accessibilityConfirmedBy: intent?.accessibilityConfirmed
          ? keepAccessibility
            ? (prior?.accessibilityConfirmedBy ?? actor)
            : actor
          : null,
        accessibilityConfirmedAt: intent?.accessibilityConfirmed
          ? keepAccessibility
            ? (prior?.accessibilityConfirmedAt ?? now)
            : now
          : null,
      };
    }),
  );
}

type OrganizationSnapshotRow = {
  content_id: string;
  metadata_json: string;
  revision_id: string | null;
  organization_json: string | null;
  canonical_path: string | null;
  publish_evidence: number;
};

/** One bounded query resolves every Organization identity for a Case. Mutable
 * Organization data is consulted only while authoring/publication; the values
 * handed to public delivery are copied into the immutable Case revision. */
export async function resolveCaseOrganizationSnapshots(
  db: D1Database,
  references: readonly OrganizationReference[],
): Promise<CaseOrganizationSnapshot[] | null> {
  if (!references.length) return [];
  const ids = [...new Set(references.map((item) => item.organizationId))];
  const placeholders = ids.map(() => "?").join(", ");
  const rows = await db
    .prepare(
      `SELECT d.content_id, d.metadata_json, h.revision_id, r.organization_json,
       u.canonical_path, CASE WHEN EXISTS (
         SELECT 1 FROM organization_publication_events e
         WHERE e.content_id = h.content_id AND e.revision_id = h.revision_id
           AND e.operation = 'publish'
       ) THEN 1 ELSE 0 END AS publish_evidence
       FROM organization_drafts d
       LEFT JOIN organization_publication_head h ON h.content_id = d.content_id
       LEFT JOIN organization_revisions r
         ON r.revision_id = h.revision_id AND r.content_id = h.content_id
       LEFT JOIN organization_canonical_urls u
         ON u.content_id = h.content_id AND u.is_primary = 1
       WHERE d.content_id IN (${placeholders}) AND d.trashed_at IS NULL`,
    )
    .bind(...ids)
    .all<OrganizationSnapshotRow>();
  if (!rows.success) throw new Error("Unable to resolve Case organizations");
  const byId = new Map(rows.results.map((row) => [row.content_id, row]));
  if (byId.size !== ids.length) return null;
  return references.map((reference) => {
    const row = byId.get(reference.organizationId)!;
    try {
      const draft = organizationDraftMetadataSchema.parse(JSON.parse(row.metadata_json));
      if (!row.revision_id)
        return caseOrganizationSnapshotSchema.parse({
          ...reference,
          displayName: draft.name,
          publicPath: null,
        });
      if (!row.organization_json || !row.canonical_path || row.publish_evidence !== 1)
        throw new Error("Active Organization publication is incomplete");
      const published = organizationSchema.parse(JSON.parse(row.organization_json));
      if (
        published.revision.identity.contentId !== reference.organizationId ||
        published.revision.identity.revisionId !== row.revision_id ||
        published.publicUrl?.canonicalPath !== row.canonical_path
      )
        throw new Error("Organization publication identity mismatch");
      return caseOrganizationSnapshotSchema.parse({
        ...reference,
        displayName: published.name,
        publicPath: row.canonical_path,
      });
    } catch (cause) {
      throw new CorruptPersistedDataError(`case organization ${reference.organizationId}`, cause);
    }
  });
}

export type CaseOrganizationOption = {
  id: string;
  name: string;
  relationshipStatus: "unclassified" | "current" | "historical";
};

export async function listCaseOrganizationOptions(db: D1Database) {
  const rows = await db
    .prepare(
      `SELECT content_id, metadata_json FROM organization_drafts
       WHERE trashed_at IS NULL
       ORDER BY json_extract(metadata_json, '$.name') COLLATE NOCASE ASC, content_id ASC LIMIT 100`,
    )
    .all<{ content_id: string; metadata_json: string }>();
  if (!rows.success) throw new Error("Unable to list Organization choices");
  return rows.results.map((row) => {
    try {
      const value = organizationDraftMetadataSchema.parse(JSON.parse(row.metadata_json));
      return {
        id: row.content_id,
        name: value.name,
        relationshipStatus: value.mmRelationship.status,
      } as CaseOrganizationOption;
    } catch (cause) {
      throw new CorruptPersistedDataError(`organization option ${row.content_id}`, cause);
    }
  });
}

export async function getCaseOrganizationOption(db: D1Database, contentId: string) {
  const row = await db
    .prepare("SELECT content_id, metadata_json FROM organization_drafts WHERE content_id = ?")
    .bind(contentId)
    .first<{ content_id: string; metadata_json: string }>();
  if (!row) return null;
  try {
    const value = organizationDraftMetadataSchema.parse(JSON.parse(row.metadata_json));
    return {
      id: row.content_id,
      name: value.name,
      relationshipStatus: value.mmRelationship.status,
    } satisfies CaseOrganizationOption;
  } catch (cause) {
    throw new CorruptPersistedDataError(`organization option ${contentId}`, cause);
  }
}

/** New Case relationships may target active Organization drafts only. The
 * unfiltered getter above remains available solely to explain a relationship
 * already stored on a Case after its Organization is trashed. */
export async function getActiveCaseOrganizationOption(db: D1Database, contentId: string) {
  const row = await db
    .prepare(
      `SELECT content_id, metadata_json FROM organization_drafts
       WHERE content_id = ? AND trashed_at IS NULL`,
    )
    .bind(contentId)
    .first<{ content_id: string; metadata_json: string }>();
  if (!row) return null;
  try {
    const value = organizationDraftMetadataSchema.parse(JSON.parse(row.metadata_json));
    return {
      id: row.content_id,
      name: value.name,
      relationshipStatus: value.mmRelationship.status,
    } satisfies CaseOrganizationOption;
  } catch (cause) {
    throw new CorruptPersistedDataError(`active organization option ${contentId}`, cause);
  }
}

function inlinesHaveText(nodes: EditorialInline[]): boolean {
  return nodes.some((node) =>
    node.type === "text"
      ? !!node.text.trim()
      : node.type === "line-break"
        ? false
        : inlinesHaveText(node.children),
  );
}

function hasNarrative(document: EditorialDocument) {
  return document.blocks.some((block) => {
    if (block.type === "paragraph" || block.type === "heading")
      return inlinesHaveText(block.content);
    if (block.type === "unordered-list" || block.type === "ordered-list")
      return block.items.some(inlinesHaveText);
    if (block.type === "blockquote") return block.paragraphs.some(inlinesHaveText);
    return false;
  });
}

export type CaseRevision = CaseRevisionContent & {
  contentFingerprint: string;
  createdAt: string;
};

export async function buildCaseRevision(
  draft: CaseDraftRow,
  revisionId: string,
  canonicalPath: string,
  organizations: CaseOrganizationSnapshot[],
  now: string,
): Promise<CaseRevision> {
  const identity = { contentId: draft.contentId, revisionId };
  const value = caseRevisionContentSchema.parse({
    case: {
      type: "case",
      title: draft.metadata.title,
      ...(draft.metadata.summary ? { summary: draft.metadata.summary } : {}),
      ...(draft.metadata.year ? { year: draft.metadata.year } : {}),
      ...(draft.metadata.cover ? { cover: draft.metadata.cover } : {}),
      organizationRefs: draft.metadata.organizationRefs,
      eventIds: draft.metadata.eventIds,
      publicUrl: { canonicalPath, slug: draft.metadata.slug },
      revision: {
        identity,
        provenance: { system: "native" },
        availability: "active",
        authorization: { ...identity, approvedAt: now, publishAt: now },
      },
    },
    document: draft.document,
    organizations,
  });
  return {
    ...value,
    contentFingerprint: await contentFingerprint({
      metadata: draft.metadata,
      document: draft.document,
    }),
    createdAt: now,
  };
}

export async function getCaseRevision(db: D1Database, revisionId: string) {
  const row = await db
    .prepare(
      `SELECT content_id, case_json, document_json, organization_snapshots_json,
       content_fingerprint, created_at FROM case_revisions WHERE revision_id = ?`,
    )
    .bind(revisionId)
    .first<{
      content_id: string;
      case_json: string;
      document_json: string;
      organization_snapshots_json: string;
      content_fingerprint: string;
      created_at: string;
    }>();
  if (!row) return null;
  try {
    const value = caseRevisionContentSchema.parse({
      case: JSON.parse(row.case_json),
      document: JSON.parse(row.document_json),
      organizations: JSON.parse(row.organization_snapshots_json),
    });
    if (value.case.revision.identity.contentId !== row.content_id)
      throw new Error("Case revision identity mismatch");
    return {
      ...value,
      contentFingerprint: row.content_fingerprint,
      createdAt: row.created_at,
    } satisfies CaseRevision;
  } catch (cause) {
    throw new CorruptPersistedDataError(`case_revisions.${revisionId}`, cause);
  }
}

export type CasePublicationHead = {
  contentId: string;
  revisionId: string;
  publishedAt: string;
};

export async function getCasePublicationHead(db: D1Database, contentId: string) {
  const row = await db
    .prepare(
      `SELECT content_id, revision_id, published_at FROM case_publication_head
       WHERE content_id = ?`,
    )
    .bind(contentId)
    .first<{ content_id: string; revision_id: string; published_at: string }>();
  return row
    ? { contentId: row.content_id, revisionId: row.revision_id, publishedAt: row.published_at }
    : null;
}

export type CasePublicationEvent = {
  sequence: number;
  contentId: string;
  revisionId: string;
  operation: "publish" | "withdraw";
  actor: string;
  occurredAt: string;
};

export async function listCaseEvents(db: D1Database, contentId: string) {
  const rows = await db
    .prepare(
      `SELECT id, content_id, revision_id, operation, actor, occurred_at
       FROM case_publication_events WHERE content_id = ? ORDER BY id ASC`,
    )
    .bind(contentId)
    .all<{
      id: number;
      content_id: string;
      revision_id: string;
      operation: "publish" | "withdraw";
      actor: string;
      occurred_at: string;
    }>();
  return rows.results.map((row) => ({
    sequence: row.id,
    contentId: row.content_id,
    revisionId: row.revision_id,
    operation: row.operation,
    actor: row.actor,
    occurredAt: row.occurred_at,
  }));
}

export async function getCaseCanonicalPath(db: D1Database, contentId: string) {
  const row = await db
    .prepare(
      `SELECT canonical_path FROM case_canonical_urls
       WHERE content_id = ? AND is_primary = 1`,
    )
    .bind(contentId)
    .first<{ canonical_path: string }>();
  return row?.canonical_path ?? null;
}

async function reserveCasePath(
  db: D1Database,
  contentId: string,
  version: number,
  path: string,
  now: string,
) {
  if (!/^\/cases\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path)) return "invalid" as const;
  const [articleCollision, organizationCollision, caseCollision, eventCollision] =
    await Promise.all([
      db
        .prepare("SELECT content_id FROM canonical_urls WHERE canonical_path IN (?, ?)")
        .bind(path, `${path}/`)
        .first(),
      db
        .prepare(
          "SELECT content_id FROM organization_canonical_urls WHERE canonical_path IN (?, ?)",
        )
        .bind(path, `${path}/`)
        .first(),
      db
        .prepare(
          "SELECT content_id FROM case_canonical_urls WHERE canonical_path IN (?, ?) AND content_id <> ?",
        )
        .bind(path, `${path}/`, contentId)
        .first(),
      // Events are a fourth canonical reservation domain — a Case must never
      // be able to claim a path an Event already reserved, symmetric with
      // the Event-side check against case_canonical_urls in events.ts's
      // reserveEventPath.
      db
        .prepare("SELECT content_id FROM event_canonical_urls WHERE canonical_path IN (?, ?)")
        .bind(path, `${path}/`)
        .first(),
    ]);
  if (articleCollision || organizationCollision || caseCollision || eventCollision)
    return "conflict" as const;
  try {
    await db
      .prepare(
        `INSERT INTO case_canonical_urls (canonical_path, content_id, is_primary, reserved_at)
         SELECT ?, ?, 1, ? WHERE EXISTS (
           SELECT 1 FROM case_drafts
           WHERE content_id = ? AND version = ? AND trashed_at IS NULL
         ) AND NOT EXISTS (
           SELECT 1 FROM case_canonical_urls WHERE content_id = ? AND is_primary = 1
         ) AND NOT EXISTS (
           SELECT 1 FROM case_canonical_urls WHERE canonical_path IN (?, ?)
         )`,
      )
      .bind(path, contentId, now, contentId, version, contentId, path, `${path}/`)
      .run();
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/.test(error.message))
      return "conflict" as const;
    throw error;
  }
  const owned = await getCaseCanonicalPath(db, contentId);
  return owned ? (owned === path ? "ok" : "conflict") : "stale";
}

export type ReserveLegacyAliasResult =
  | { ok: true; canonicalPath: string }
  | { ok: false; reason: "conflict"; ownedBy: string }
  | { ok: false; reason: "no-primary" };

/**
 * SEO Slice 4 (legacy URL migration foundation) — registers `path` as a
 * NON-primary alias (`is_primary = 0`) for a Case that already has a
 * primary canonical path. Mirrors reserveArticleLegacyAlias in
 * canonical-urls.ts exactly (same idempotency/conflict contract), against
 * case_canonical_urls instead. Deliberately accepts any safe site-relative
 * path — NOT the `/cases/<slug>` shape reserveCasePath enforces for a
 * *primary* path. Never mutates or replaces the primary row.
 */
export async function reserveCaseLegacyAlias(
  db: D1Database,
  contentId: string,
  path: string,
  now: string,
): Promise<ReserveLegacyAliasResult> {
  const canonicalPath = legacyAliasPathSchema.parse(path);
  const [ownRow, articleRow, orgRow, eventRow] = await Promise.all([
    db
      .prepare("SELECT content_id FROM case_canonical_urls WHERE canonical_path = ?")
      .bind(canonicalPath)
      .first<{ content_id: string }>(),
    db
      .prepare("SELECT content_id FROM canonical_urls WHERE canonical_path = ?")
      .bind(canonicalPath)
      .first<{ content_id: string }>(),
    db
      .prepare("SELECT content_id FROM organization_canonical_urls WHERE canonical_path = ?")
      .bind(canonicalPath)
      .first<{ content_id: string }>(),
    db
      .prepare("SELECT content_id FROM event_canonical_urls WHERE canonical_path = ?")
      .bind(canonicalPath)
      .first<{ content_id: string }>(),
  ]);
  const foreignOwner =
    articleRow?.content_id ??
    orgRow?.content_id ??
    eventRow?.content_id ??
    (ownRow && ownRow.content_id !== contentId ? ownRow.content_id : undefined);
  if (foreignOwner) return { ok: false, reason: "conflict", ownedBy: foreignOwner };
  if (ownRow) return { ok: true, canonicalPath };
  try {
    await db
      .prepare(
        `INSERT INTO case_canonical_urls (canonical_path, content_id, is_primary, reserved_at)
         SELECT ?, ?, 0, ? WHERE EXISTS (
           SELECT 1 FROM case_canonical_urls WHERE content_id = ? AND is_primary = 1
         )`,
      )
      .bind(canonicalPath, contentId, now, contentId)
      .run();
  } catch (error) {
    if (!(error instanceof Error && /UNIQUE constraint failed/.test(error.message))) throw error;
  }
  const owner = await db
    .prepare("SELECT content_id FROM case_canonical_urls WHERE canonical_path = ?")
    .bind(canonicalPath)
    .first<{ content_id: string }>();
  if (!owner) return { ok: false, reason: "no-primary" };
  if (owner.content_id !== contentId)
    return { ok: false, reason: "conflict", ownedBy: owner.content_id };
  return { ok: true, canonicalPath };
}

export type CaseLifecycleOutcome =
  | { ok: true; changed: boolean }
  | { ok: false; reason: "conflict" | "not-found" | "url-conflict" | "blocked"; message: string };

const lifecycleConflict = (): CaseLifecycleOutcome => ({
  ok: false,
  reason: "conflict",
  message: "Este case foi alterado em outro lugar. Recarregue antes de continuar.",
});

async function caseMediaIsReady(db: D1Database, draft: CaseDraftRow) {
  const usages = caseNativeMediaUsages({ cover: draft.metadata.cover, document: draft.document });
  if (
    caseMediaReviewTargets({ cover: draft.metadata.cover, document: draft.document }).length !==
    usages.length
  )
    return false;
  if (!usages.length) return true;
  const assets = new Map(
    (
      await getMediaAssets(
        db,
        usages.map((usage) => usage.mediaId),
      )
    ).map((asset) => [asset.mediaId, asset]),
  );
  const confirmations = new Map(
    (await listCaseReviewConfirmations(db, draft.contentId)).map((item) => [item.target, item]),
  );
  for (const usage of usages) {
    if (!mediaAssetMatchesUsage(assets.get(usage.mediaId), usage)) return false;
    const fingerprints = await mediaReviewFingerprints(usage);
    const confirmation = confirmations.get(usage.target);
    if (
      confirmation?.mediaId !== usage.mediaId ||
      confirmation.rightsFingerprint !== fingerprints.rights ||
      confirmation.accessibilityFingerprint !== fingerprints.accessibility ||
      !confirmation.rightsConfirmedBy ||
      !confirmation.rightsConfirmedAt ||
      !confirmation.accessibilityConfirmedBy ||
      !confirmation.accessibilityConfirmedAt
    )
      return false;
  }
  return true;
}

export async function publishCase(
  db: D1Database,
  contentId: string,
  version: number,
  actor: string,
  now: string,
): Promise<CaseLifecycleOutcome> {
  const draft = await getCaseDraft(db, contentId);
  if (!draft) return { ok: false, reason: "not-found", message: "Case não encontrado." };
  if (draft.trashedAt !== null)
    return { ok: false, reason: "not-found", message: "Case não encontrado." };
  if (draft.version !== version) return lifecycleConflict();
  const head = await getCasePublicationHead(db, contentId);
  const fingerprint = await contentFingerprint({
    metadata: draft.metadata,
    document: draft.document,
  });
  if (head) {
    const current = await getCaseRevision(db, head.revisionId);
    if (!current || current.case.revision.identity.contentId !== contentId)
      throw new Error("Invalid Case publication head");
    if (current.contentFingerprint === fingerprint) return { ok: true, changed: false };
  }
  const primary = draft.metadata.organizationRefs.filter(
    (item) => item.role === "operation-client",
  );
  if (draft.metadata.organizationRefs.length > 0 && primary.length !== 1)
    return {
      ok: false,
      reason: "blocked",
      message: "Selecione uma única organização principal ou remova a organização do case.",
    };
  if (!hasNarrative(draft.document))
    return {
      ok: false,
      reason: "blocked",
      message: "Escreva a narrativa do case antes de publicar.",
    };
  const organizations = await resolveCaseOrganizationSnapshots(db, draft.metadata.organizationRefs);
  if (!organizations)
    return {
      ok: false,
      reason: "blocked",
      message: "Uma organização relacionada não está mais disponível. Revise o case.",
    };
  if (!(await caseMediaIsReady(db, draft)))
    return {
      ok: false,
      reason: "blocked",
      message: "Revise os arquivos, descrições acessíveis e direitos de uso das imagens.",
    };
  const path = (await getCaseCanonicalPath(db, contentId)) ?? `/cases/${draft.metadata.slug}`;
  const reservation = await reserveCasePath(db, contentId, version, path, now);
  if (reservation === "stale") return lifecycleConflict();
  if (reservation !== "ok")
    return {
      ok: false,
      reason: reservation === "invalid" ? "blocked" : "url-conflict",
      message: "O endereço deste case é inválido ou já pertence a outro conteúdo.",
    };
  const revisionId = crypto.randomUUID();
  const revision = await buildCaseRevision(draft, revisionId, path, organizations, now);
  const organizationIds = [
    ...new Set(revision.organizations.map((organization) => organization.organizationId)),
  ];
  const activeOrganizationGuard = organizationIds.length
    ? organizationIds
        .map(
          () => `EXISTS (
           SELECT 1 FROM organization_drafts organization_draft
           WHERE organization_draft.content_id = ?
             AND organization_draft.trashed_at IS NULL
         )`,
        )
        .join(" AND ")
    : "1 = 1";
  const result = await db.batch([
    db
      .prepare(
        `INSERT INTO case_revisions
         (revision_id, content_id, case_json, document_json, organization_snapshots_json,
          content_fingerprint, created_at)
         SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (
           SELECT 1 FROM case_drafts
           WHERE content_id = ? AND version = ? AND trashed_at IS NULL
         ) AND COALESCE((SELECT revision_id FROM case_publication_head WHERE content_id = ?), '') = ?
         AND ${activeOrganizationGuard}`,
      )
      .bind(
        revisionId,
        contentId,
        JSON.stringify(revision.case),
        JSON.stringify(revision.document),
        JSON.stringify(revision.organizations),
        revision.contentFingerprint,
        now,
        contentId,
        version,
        contentId,
        head?.revisionId ?? "",
        ...organizationIds,
      ),
    db
      .prepare(
        `INSERT INTO case_publication_head (content_id, revision_id, published_at)
         SELECT ?, ?, ? WHERE EXISTS (
           SELECT 1 FROM case_revisions WHERE revision_id = ? AND content_id = ?
         ) ON CONFLICT(content_id) DO UPDATE SET revision_id = excluded.revision_id,
         published_at = excluded.published_at`,
      )
      .bind(contentId, revisionId, now, revisionId, contentId),
    db
      .prepare(
        `INSERT INTO case_publication_events
         (content_id, revision_id, operation, actor, occurred_at)
         SELECT ?, ?, 'publish', ?, ? WHERE EXISTS (
           SELECT 1 FROM case_revisions WHERE revision_id = ? AND content_id = ?
         )`,
      )
      .bind(contentId, revisionId, actor, now, revisionId, contentId),
    ...caseSearchIndexUpsertStatements(
      db,
      {
        contentId,
        title: revision.case.title,
        summary: revision.case.summary,
        document: revision.document,
        organizationName:
          revision.organizations.find((item) => item.role === "operation-client")?.displayName ??
          null,
        updatedAt: now,
      },
      revisionId,
    ),
  ]);
  return Number(result[0]?.meta["changes"] ?? 0) === 1
    ? { ok: true, changed: true }
    : lifecycleConflict();
}

export async function withdrawCase(
  db: D1Database,
  contentId: string,
  version: number,
  actor: string,
  now: string,
): Promise<CaseLifecycleOutcome> {
  const draft = await getCaseDraft(db, contentId);
  if (!draft) return { ok: false, reason: "not-found", message: "Case não encontrado." };
  if (draft.trashedAt !== null)
    return { ok: false, reason: "not-found", message: "Case não encontrado." };
  if (draft.version !== version) return lifecycleConflict();
  const head = await getCasePublicationHead(db, contentId);
  if (!head) return { ok: true, changed: false };
  const guard = `content_id = ? AND revision_id = ? AND EXISTS (
    SELECT 1 FROM case_drafts
    WHERE content_id = ? AND version = ? AND trashed_at IS NULL
  )`;
  const result = await db.batch([
    db
      .prepare(
        `INSERT INTO case_publication_events
         (content_id, revision_id, operation, actor, occurred_at)
         SELECT content_id, revision_id, 'withdraw', ?, ?
         FROM case_publication_head WHERE ${guard}`,
      )
      .bind(actor, now, contentId, head.revisionId, contentId, version),
    ...caseSearchIndexDeleteStatements(db, contentId, guard, [
      contentId,
      head.revisionId,
      contentId,
      version,
    ]),
    db
      .prepare(`DELETE FROM case_publication_head WHERE ${guard}`)
      .bind(contentId, head.revisionId, contentId, version),
  ]);
  return Number(result[0]?.meta["changes"] ?? 0) === 1
    ? { ok: true, changed: true }
    : lifecycleConflict();
}

export type PublicCase = {
  path: string;
  title: string;
  summary: string | null;
  year: string | null;
  cover: CaseCoverImage | null;
  organizations: CaseOrganizationSnapshot[];
  document: EditorialDocument;
  publishedAt: string;
  updatedAt: string;
};

export type PublicCaseItem = Omit<PublicCase, "document">;

type PublicSelection = {
  content_id: string;
  revision_id: string;
  canonical_path: string;
  case_json: string;
  document_json: string;
  organization_snapshots_json: string;
  published_at: string;
  event_id: number;
  event_at: string;
};

type ArticleCaseRevisionRow = PublicSelection & { active: number };

export type ArticleCaseOption = {
  id: string;
  title: string;
  summary: string | null;
  year: string | null;
  path: string | null;
  cover: CaseCoverImage | null;
  organizations: CaseOrganizationSnapshot[];
  available: boolean;
};

const publicSelection = `WITH selected AS (
 SELECT h.content_id, h.revision_id, h.published_at,
 r.content_id AS revision_content_id, r.case_json, r.document_json,
 r.organization_snapshots_json,
 (SELECT MIN(canonical_path) FROM case_canonical_urls u
  WHERE u.content_id = h.content_id AND is_primary = 1) AS canonical_path,
 (SELECT COUNT(*) FROM case_canonical_urls u
  WHERE u.content_id = h.content_id AND is_primary = 1) AS primary_count,
 (SELECT id FROM case_publication_events e
  WHERE e.content_id = h.content_id ORDER BY id DESC LIMIT 1) AS event_id,
 (SELECT operation FROM case_publication_events e
  WHERE e.content_id = h.content_id ORDER BY id DESC LIMIT 1) AS operation,
 (SELECT revision_id FROM case_publication_events e
  WHERE e.content_id = h.content_id ORDER BY id DESC LIMIT 1) AS event_revision,
 (SELECT occurred_at FROM case_publication_events e
  WHERE e.content_id = h.content_id ORDER BY id DESC LIMIT 1) AS event_at
 FROM case_publication_head h
 LEFT JOIN case_revisions r ON r.revision_id = h.revision_id AND r.content_id = h.content_id
), checked AS (SELECT *, EXISTS(
 SELECT 1 FROM case_canonical_urls other WHERE other.content_id <> selected.content_id
 AND rtrim(other.canonical_path, '/') = rtrim(selected.canonical_path, '/')
) AS ambiguous FROM selected)`;

const invalidSelection = `primary_count <> 1 OR ambiguous
 OR revision_content_id IS NOT content_id OR operation IS NOT 'publish'
 OR event_revision IS NOT revision_id OR event_at IS NOT published_at
 OR CASE WHEN json_valid(case_json) THEN json_extract(case_json, '$.type') END IS NOT 'case'
 OR CASE WHEN json_valid(case_json) THEN json_extract(case_json, '$.revision.identity.contentId') END IS NOT content_id
 OR CASE WHEN json_valid(case_json) THEN json_extract(case_json, '$.revision.identity.revisionId') END IS NOT revision_id
 OR CASE WHEN json_valid(case_json) THEN json_extract(case_json, '$.publicUrl.canonicalPath') END IS NOT canonical_path
 OR NOT json_valid(document_json) OR NOT json_valid(organization_snapshots_json)`;

function corruptCase(): never {
  throw new CorruptPersistedDataError("active public Case", null);
}

async function verifyActiveCaseSelections(db: D1Database, ids?: readonly string[]) {
  const filtered = ids?.length ? `AND content_id IN (${ids.map(() => "?").join(", ")})` : "";
  const statement = db.prepare(
    `${publicSelection} SELECT content_id FROM checked WHERE (${invalidSelection}) ${filtered} LIMIT 1`,
  );
  if (await (ids?.length ? statement.bind(...ids) : statement).first()) corruptCase();
}

function parsePublicCase(row: PublicSelection, detail: boolean): PublicCase | PublicCaseItem {
  try {
    const item = caseSchema.parse(JSON.parse(row.case_json));
    const organizations = caseOrganizationSnapshotSchema
      .array()
      .parse(JSON.parse(row.organization_snapshots_json));
    if (
      item.revision.identity.contentId !== row.content_id ||
      item.revision.identity.revisionId !== row.revision_id ||
      item.publicUrl?.canonicalPath !== row.canonical_path ||
      !caseOrganizationSnapshotsMatch(item.organizationRefs, organizations)
    )
      corruptCase();
    const common = {
      path: row.canonical_path,
      title: item.title,
      summary: item.summary ?? null,
      year: item.year ?? null,
      cover: item.cover ?? null,
      organizations,
      publishedAt: row.published_at,
      updatedAt: row.event_at,
    };
    if (!detail) return common;
    return { ...common, document: editorialDocumentSchema.parse(JSON.parse(row.document_json)) };
  } catch {
    return corruptCase();
  }
}

export async function listPublicCases(db: D1Database) {
  await verifyActiveCaseSelections(db);
  const rows = await db
    .prepare(
      `${publicSelection} SELECT content_id, revision_id, canonical_path, case_json,
       organization_snapshots_json, published_at, event_id, event_at, '' AS document_json
       FROM checked
       ORDER BY event_id DESC, content_id ASC LIMIT ?`,
    )
    .bind(PUBLIC_CASE_LIST_LIMIT)
    .all<PublicSelection>();
  if (!rows.success) throw new Error("Unable to list public Cases");
  return rows.results.map((row) => parsePublicCase(row, false) as PublicCaseItem);
}

/** Sitemap-only projection: every currently public Case canonical path, with
 * NO archive/UI page-size limit (unlike listPublicCases's PUBLIC_CASE_LIST_LIMIT
 * above, which exists for the browsable /cases archive, not for search-engine
 * completeness). Reuses the exact same publicSelection/invalidSelection
 * relational-integrity guard as every other public Case read, so a URL can
 * appear here only under the identical eligibility rule the public site
 * already enforces. Selects only the path; no case/document/organization JSON
 * is ever fetched or parsed. */
export async function listAllPublicCasePaths(db: D1Database): Promise<string[]> {
  await verifyActiveCaseSelections(db);
  const rows = await db
    .prepare(`${publicSelection} SELECT canonical_path FROM checked ORDER BY canonical_path ASC`)
    .all<{ canonical_path: string }>();
  if (!rows.success) throw new Error("Public Case sitemap projection unavailable");
  return rows.results.map((row) => row.canonical_path);
}

export async function readPublicCase(db: D1Database, path: string) {
  if (!/^\/cases\/[a-z0-9]+(?:-[a-z0-9]+)*\/?$/.test(path)) return null;
  await verifyActiveCaseSelections(db);
  const normalized = path.replace(/\/$/, "");
  const owners = await db
    .prepare(
      `SELECT DISTINCT content_id FROM case_canonical_urls
       WHERE canonical_path IN (?, ?) LIMIT 2`,
    )
    .bind(normalized, `${normalized}/`)
    .all<{ content_id: string }>();
  if (!owners.success) throw new Error("Public Case read unavailable");
  if (owners.results.length > 1) corruptCase();
  const contentId = owners.results[0]?.content_id;
  if (!contentId) return null;
  const row = await db
    .prepare(`${publicSelection} SELECT * FROM checked WHERE content_id = ?`)
    .bind(contentId)
    .first<PublicSelection>();
  if (!row) return null;
  if (row.canonical_path !== normalized) return null;
  return parsePublicCase(row, true) as PublicCase;
}

function parseArticleCaseOption(row: PublicSelection, available: boolean): ArticleCaseOption {
  const parsed = parsePublicCase(row, false) as PublicCaseItem;
  return {
    id: row.content_id,
    title: parsed.title,
    summary: parsed.summary,
    year: parsed.year,
    path: available ? parsed.path : null,
    cover: parsed.cover,
    organizations: parsed.organizations,
    available,
  };
}

async function activeCaseRows(db: D1Database, ids?: readonly string[]) {
  if (ids && !ids.length) return [];
  await verifyActiveCaseSelections(db, ids);
  const filtered = ids?.length ? `WHERE content_id IN (${ids.map(() => "?").join(", ")})` : "";
  const statement = db.prepare(
    `${publicSelection} SELECT content_id, revision_id, canonical_path, case_json,
     document_json, organization_snapshots_json, published_at, event_id, event_at
     FROM checked ${filtered} ORDER BY event_id DESC, content_id ASC LIMIT ?`,
  );
  const values = ids?.length ? [...ids, ARTICLE_CASE_OPTION_LIMIT] : [ARTICLE_CASE_OPTION_LIMIT];
  const rows = await statement.bind(...values).all<PublicSelection>();
  if (!rows.success) throw new Error("Unable to resolve published Case relationships");
  return rows.results;
}

async function historicalCaseRows(db: D1Database, ids: readonly string[]) {
  if (!ids.length) return [];
  const placeholders = ids.map(() => "?").join(", ");
  const rows = await db
    .prepare(
      `WITH latest_publish AS (
       SELECT e.content_id, e.revision_id, e.id AS event_id, e.occurred_at AS event_at
       FROM case_publication_events e
       WHERE e.operation = 'publish' AND e.content_id IN (${placeholders})
       AND e.id = (
         SELECT MAX(e2.id) FROM case_publication_events e2
         WHERE e2.content_id = e.content_id AND e2.operation = 'publish'
       )
      )
      SELECT p.content_id, p.revision_id, u.canonical_path, r.case_json, r.document_json,
       r.organization_snapshots_json, p.event_at AS published_at, p.event_id, p.event_at,
       CASE WHEN h.revision_id = p.revision_id THEN 1 ELSE 0 END AS active
      FROM latest_publish p
      JOIN case_revisions r ON r.content_id = p.content_id AND r.revision_id = p.revision_id
      JOIN case_canonical_urls u ON u.content_id = p.content_id AND u.is_primary = 1
      LEFT JOIN case_publication_head h ON h.content_id = p.content_id
      ORDER BY p.event_id DESC, p.content_id ASC LIMIT ?`,
    )
    .bind(...ids, ARTICLE_CASE_RELATION_LIMIT)
    .all<ArticleCaseRevisionRow>();
  if (!rows.success) throw new Error("Unable to resolve historical Case relationships");
  return rows.results;
}

async function latestPublishedOrganizations(db: D1Database, ids: readonly string[]) {
  if (!ids.length) return [];
  const placeholders = ids.map(() => "?").join(", ");
  const rows = await db
    .prepare(
      `WITH latest_publish AS (
       SELECT e.content_id, e.revision_id
       FROM organization_publication_events e
       WHERE e.operation = 'publish' AND e.content_id IN (${placeholders})
       AND e.id = (
         SELECT MAX(e2.id) FROM organization_publication_events e2
         WHERE e2.content_id = e.content_id AND e2.operation = 'publish'
       )
      )
      SELECT p.content_id, p.revision_id, r.organization_json
      FROM latest_publish p
      JOIN organization_revisions r
        ON r.content_id = p.content_id AND r.revision_id = p.revision_id`,
    )
    .bind(...ids)
    .all<{ content_id: string; revision_id: string; organization_json: string }>();
  if (!rows.success) throw new Error("Unable to resolve Case Organization snapshot members");
  return rows.results.map((row) => {
    try {
      const organization = organizationSchema.parse(JSON.parse(row.organization_json));
      if (
        organization.revision.identity.contentId !== row.content_id ||
        organization.revision.identity.revisionId !== row.revision_id
      )
        throw new Error("Organization revision identity mismatch");
      return organization;
    } catch (cause) {
      throw new CorruptPersistedDataError(`organization_revisions.${row.revision_id}`, cause);
    }
  });
}

function parseArticleCaseRevision(row: PublicSelection) {
  try {
    const revision = caseRevisionContentSchema.parse({
      case: JSON.parse(row.case_json),
      document: JSON.parse(row.document_json),
      organizations: JSON.parse(row.organization_snapshots_json),
    });
    if (
      revision.case.revision.identity.contentId !== row.content_id ||
      revision.case.revision.identity.revisionId !== row.revision_id ||
      revision.case.publicUrl?.canonicalPath !== row.canonical_path
    )
      throw new Error("Case revision identity mismatch");
    return revision;
  } catch (cause) {
    throw new CorruptPersistedDataError(`case_revisions.${row.revision_id}`, cause);
  }
}

/** Canonical dependency snapshot for Article assembly. Current mode is the
 * publication admission boundary; historical mode only reconstructs an
 * already-immutable Article revision after a related Case is withdrawn. */
export async function resolveArticleCaseSnapshot(
  db: D1Database,
  caseIds: readonly string[],
  requireCurrent = true,
): Promise<{ cases: Case[]; organizations: Organization[] } | null> {
  if (!caseIds.length) return { cases: [], organizations: [] };
  if (caseIds.length > ARTICLE_CASE_RELATION_LIMIT || new Set(caseIds).size !== caseIds.length)
    return null;
  const rows = requireCurrent
    ? await activeCaseRows(db, caseIds)
    : await historicalCaseRows(db, caseIds);
  const byId = new Map(rows.map((row) => [row.content_id, row]));
  if (byId.size !== caseIds.length) return null;
  const cases: Case[] = [];
  const organizationIds: string[] = [];
  for (const id of caseIds) {
    const row = byId.get(id);
    if (!row) return null;
    const revision = parseArticleCaseRevision(row);
    cases.push(revision.case);
    for (const reference of revision.case.organizationRefs)
      if (!organizationIds.includes(reference.organizationId))
        organizationIds.push(reference.organizationId);
  }
  const organizations = await latestPublishedOrganizations(db, organizationIds);
  if (organizations.length !== organizationIds.length) return null;
  const byOrganization = new Map(
    organizations.map((organization) => [organization.revision.identity.contentId, organization]),
  );
  return {
    cases,
    organizations: organizationIds.map((id) => byOrganization.get(id)!).filter(Boolean),
  };
}

/** Bounded browser-safe projection. A published Case is offered only when it
 * can also produce the complete canonical dependency snapshot Article
 * publication requires. */
export async function listArticleCaseOptions(db: D1Database) {
  const rows = await activeCaseRows(db);
  const revisions = rows.map((row) => ({ row, revision: parseArticleCaseRevision(row) }));
  const organizationIds = [
    ...new Set(
      revisions.flatMap(({ revision }) =>
        revision.case.organizationRefs.map((reference) => reference.organizationId),
      ),
    ),
  ];
  const availableOrganizations = new Set(
    (await latestPublishedOrganizations(db, organizationIds)).map(
      (organization) => organization.revision.identity.contentId,
    ),
  );
  return revisions
    .filter(({ revision }) =>
      revision.case.organizationRefs.every((reference) =>
        availableOrganizations.has(reference.organizationId),
      ),
    )
    .map(({ row }) => parseArticleCaseOption(row, true));
}

/** Selected relationships remain visible after withdrawal, using only the
 * last immutable published Case revision; no Case draft is consulted. */
export async function getArticleCaseOptions(db: D1Database, ids: readonly string[]) {
  if (!ids.length) return [];
  const currentRows = await activeCaseRows(db, ids);
  const current = new Map<string, ArticleCaseOption>();
  for (const row of currentRows) {
    const eligible = !!(await resolveArticleCaseSnapshot(db, [row.content_id]));
    current.set(row.content_id, parseArticleCaseOption(row, eligible));
  }
  const missing = ids.filter((id) => !current.has(id));
  if (missing.length) {
    for (const row of await historicalCaseRows(db, missing))
      current.set(row.content_id, parseArticleCaseOption(row, false));
  }
  return ids.map((id) => current.get(id)).filter((item): item is ArticleCaseOption => !!item);
}

/** Lightweight current-public projection for Article detail. Order is
 * restored from the immutable Article caseIds array, while withdrawn Cases
 * are deliberately omitted. */
export async function getPublicCasesForArticle(db: D1Database, ids: readonly string[]) {
  if (!ids.length) return [];
  const byId = new Map(
    (await activeCaseRows(db, ids)).map((row) => [
      row.content_id,
      parseArticleCaseOption(row, true),
    ]),
  );
  return ids.map((id) => byId.get(id)).filter((item): item is ArticleCaseOption => !!item);
}

/** Bounded `content_id IN (...)` hydration for scoped public search (see
 * search.ts): the search index/FTS query already did the expensive
 * filtering/ranking over the full Case set and returns a small, already-
 * ranked list of ids — this fetches their real, integrity-checked public
 * projection (title/summary/organizations/cover) so rendering never trusts
 * a second, duplicated copy of that data. Returns `{contentId, item}`
 * pairs rather than a bare item list — PublicCaseItem itself carries no
 * id, and the caller needs it to re-associate each item with the search
 * ranking it came from. May return fewer entries than `ids` if an id was
 * withdrawn between the search query and this read. */
export async function getPublicCasesByIds(
  db: D1Database,
  ids: readonly string[],
): Promise<{ contentId: string; item: PublicCaseItem }[]> {
  if (!ids.length) return [];
  return (await activeCaseRows(db, ids)).map((row) => ({
    contentId: row.content_id,
    item: parsePublicCase(row, false) as PublicCaseItem,
  }));
}

/** Which of `ids` are CURRENTLY public (have a valid, active publication
 * head) right now — the eligibility check Home Case curation needs both to
 * report a clear "not published" error at save time and, less narrowly, as
 * the in-batch guard closing the TOCTOU window at commit time (see
 * saveHomeCaseCuration). A nonexistent Case is simply never a member of the
 * returned set — same as any other ineligible id. */
export async function activePublicCaseIds(
  db: D1Database,
  ids: readonly string[],
): Promise<Set<string>> {
  if (!ids.length) return new Set();
  return new Set((await activeCaseRows(db, ids)).map((row) => row.content_id));
}

/** Home Case curation's public-resolution step: given the curated, ordered
 * content_id list (from home-case-curation.ts), return only the ones that
 * are CURRENTLY public, in curation order — a withdrawn selection silently
 * disappears (activeCaseRows only returns active heads), never auto-filled
 * by another Case, and a republished Case reappears in its original
 * position for free since the curation row itself was never touched. Same
 * "order restored from the caller's id list, withdrawn omitted" shape as
 * getPublicCasesForArticle above, just returning PublicCaseItem instead of
 * ArticleCaseOption. */
export async function getHomeCuratedCases(
  db: D1Database,
  ids: readonly string[],
): Promise<PublicCaseItem[]> {
  if (!ids.length) return [];
  const byId = new Map(
    (await activeCaseRows(db, ids)).map((row) => [
      row.content_id,
      parsePublicCase(row, false) as PublicCaseItem,
    ]),
  );
  return ids.map((id) => byId.get(id)).filter((item): item is PublicCaseItem => !!item);
}

export type CaseAdminItem = {
  id: string;
  title: string;
  summary: string;
  primaryOrganizationName: string | null;
  situation: "draft" | "published" | "changes" | "withdrawn";
  lastActivity: string;
};

export async function listAdminCases(db: D1Database) {
  const rows = await db
    .prepare(
      `SELECT d.content_id, d.metadata_json, d.document_json, d.updated_at,
       h.revision_id, r.content_fingerprint,
       (SELECT operation FROM case_publication_events e
        WHERE e.content_id = d.content_id ORDER BY id DESC LIMIT 1) AS last_operation,
       (SELECT occurred_at FROM case_publication_events e
        WHERE e.content_id = d.content_id ORDER BY id DESC LIMIT 1) AS event_at,
       (SELECT json_extract(od.metadata_json, '$.name')
        FROM json_each(d.metadata_json, '$.organizationRefs') ref
        JOIN organization_drafts od
          ON od.content_id = json_extract(ref.value, '$.organizationId')
        WHERE json_extract(ref.value, '$.role') = 'operation-client' LIMIT 1
       ) AS primary_name,
       COUNT(*) OVER() AS total
       FROM case_drafts d
       LEFT JOIN case_publication_head h ON h.content_id = d.content_id
       LEFT JOIN case_revisions r
         ON r.revision_id = h.revision_id AND r.content_id = h.content_id
       WHERE d.trashed_at IS NULL
       ORDER BY MAX(d.updated_at, COALESCE(event_at, '')) DESC, d.content_id ASC LIMIT ?`,
    )
    .bind(CASE_ADMIN_LIST_LIMIT)
    .all<{
      content_id: string;
      metadata_json: string;
      document_json: string;
      updated_at: string;
      revision_id: string | null;
      content_fingerprint: string | null;
      last_operation: "publish" | "withdraw" | null;
      event_at: string | null;
      primary_name: string | null;
      total: number;
    }>();
  if (!rows.success) throw new Error("Unable to list Admin Cases");
  const items = await Promise.all(
    rows.results.map(async (row) => {
      const metadata = caseDraftMetadataSchema.parse(JSON.parse(row.metadata_json));
      const document = editorialDocumentSchema.parse(JSON.parse(row.document_json));
      const fingerprint = await contentFingerprint({ metadata, document });
      return {
        id: row.content_id,
        title: metadata.title,
        summary: metadata.summary ?? "",
        primaryOrganizationName: row.primary_name,
        situation: row.revision_id
          ? row.content_fingerprint === fingerprint
            ? "published"
            : "changes"
          : row.last_operation === "withdraw"
            ? "withdrawn"
            : "draft",
        lastActivity: row.event_at && row.event_at > row.updated_at ? row.event_at : row.updated_at,
      } satisfies CaseAdminItem;
    }),
  );
  return { items, total: rows.results[0]?.total ?? 0, limit: CASE_ADMIN_LIST_LIMIT };
}
