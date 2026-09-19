import type {
  Event,
  EventCoverImage,
  EventOccurrence,
  OrganizationReference,
} from "../../../content/domain/archive.ts";
import type {
  EventOrganizationSnapshot,
  EventRevisionContent,
} from "../../../content/domain/event-revision.ts";
import type { EditorialDocument, EditorialInline } from "../../../content/domain/document.ts";
import { eventMediaReviewTargets, eventNativeMediaUsages } from "../../../content/event-media.ts";
import { compareEventOccurrence } from "../../../content/event-occurrence.ts";
import { contentFingerprint } from "../../../content/fingerprint.ts";
import {
  eventSchema,
  organizationSchema,
  publicUrlSchema,
} from "../../../content/validation/archive.ts";
import { editorialDocumentSchema } from "../../../content/validation/document.ts";
import type { D1Database, D1PreparedStatement } from "../db/d1-types.ts";
import { mediaAssetMatchesUsage, mediaReviewFingerprints } from "../media-review.ts";
import {
  eventDraftMetadataSchema,
  eventDraftRowSchema,
  eventOrganizationSnapshotSchema,
  eventOrganizationSnapshotsMatch,
  eventRevisionContentSchema,
  type EventDraftMetadata,
  type EventDraftRow,
} from "../validation/event.ts";
import { organizationDraftMetadataSchema } from "../validation/organization.ts";
import { CorruptPersistedDataError } from "./errors.ts";
import { getMediaAssets } from "./media-assets.ts";

export const EVENT_ADMIN_LIST_LIMIT = 100;
export const ARTICLE_EVENT_OPTION_LIMIT = 100;
export const ARTICLE_EVENT_RELATION_LIMIT = 20;
/** UI page-size limit for the browsable /eventos archive only — never used
 * for the sitemap projection (listAllPublicEventPaths), matching Case's
 * PUBLIC_CASE_LIST_LIMIT discipline exactly. */
export const PUBLIC_EVENT_LIST_LIMIT = 50;

// SEO Slice 4: same generic site-relative path validator canonical-urls.ts
// uses for Article aliases — deliberately not the `/eventos/<slug>` shape
// reserveEventPath enforces for a *primary* path.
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

function parseDraft(row: DraftDbRow): EventDraftRow {
  try {
    const parsed = eventDraftRowSchema.safeParse({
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
    throw new CorruptPersistedDataError(`event_drafts.${row.content_id}`, cause);
  }
}

export function proposedEventSlug(title: string) {
  return title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 120)
    .replace(/-$/, "");
}

export async function createEventDraft(
  db: D1Database,
  input: {
    contentId: string;
    metadata: EventDraftMetadata;
    document: EditorialDocument;
    now: string;
  },
) {
  const metadata = eventDraftMetadataSchema.parse(input.metadata);
  const document = editorialDocumentSchema.parse(input.document);
  await db.batch([
    db
      .prepare("INSERT INTO events (content_id, created_at) VALUES (?, ?)")
      .bind(input.contentId, input.now),
    db
      .prepare(
        `INSERT INTO event_drafts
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
  return (await getEventDraft(db, input.contentId))!;
}

export async function getEventDraft(db: D1Database, contentId: string) {
  const row = await db
    .prepare(
      `SELECT content_id, version, metadata_json, document_json, created_at, updated_at,
       trashed_at, trashed_by
       FROM event_drafts WHERE content_id = ?`,
    )
    .bind(contentId)
    .first<DraftDbRow>();
  return row ? parseDraft(row) : null;
}

export type EventAdminItem = {
  id: string;
  title: string;
  summary: string;
  situation: "draft" | "published" | "changes" | "withdrawn";
  lastActivity: string;
};

/** Mirrors listAdminCases exactly (same projection/situation-derivation
 * shape), minus the primary-Organization display name Case has no Event
 * equivalent requirement for in its Admin list view. */
export async function listAdminEvents(db: D1Database) {
  const rows = await db
    .prepare(
      `SELECT d.content_id, d.metadata_json, d.document_json, d.updated_at,
       h.revision_id, r.content_fingerprint,
       (SELECT operation FROM event_publication_events e
        WHERE e.content_id = d.content_id ORDER BY id DESC LIMIT 1) AS last_operation,
       (SELECT occurred_at FROM event_publication_events e
        WHERE e.content_id = d.content_id ORDER BY id DESC LIMIT 1) AS event_at,
       COUNT(*) OVER() AS total
       FROM event_drafts d
       LEFT JOIN event_publication_head h ON h.content_id = d.content_id
       LEFT JOIN event_revisions r
         ON r.revision_id = h.revision_id AND r.content_id = h.content_id
       WHERE d.trashed_at IS NULL
       ORDER BY MAX(d.updated_at, COALESCE(event_at, '')) DESC, d.content_id ASC LIMIT ?`,
    )
    .bind(EVENT_ADMIN_LIST_LIMIT)
    .all<{
      content_id: string;
      metadata_json: string;
      document_json: string;
      updated_at: string;
      revision_id: string | null;
      content_fingerprint: string | null;
      last_operation: "publish" | "withdraw" | null;
      event_at: string | null;
      total: number;
    }>();
  if (!rows.success) throw new Error("Unable to list Admin Events");
  const items = await Promise.all(
    rows.results.map(async (row) => {
      const metadata = eventDraftMetadataSchema.parse(JSON.parse(row.metadata_json));
      const document = editorialDocumentSchema.parse(JSON.parse(row.document_json));
      const fingerprint = await contentFingerprint({ metadata, document });
      return {
        id: row.content_id,
        title: metadata.title,
        summary: metadata.summary ?? "",
        situation: row.revision_id
          ? row.content_fingerprint === fingerprint
            ? "published"
            : "changes"
          : row.last_operation === "withdraw"
            ? "withdrawn"
            : "draft",
        lastActivity: row.event_at && row.event_at > row.updated_at ? row.event_at : row.updated_at,
      } satisfies EventAdminItem;
    }),
  );
  return { items, total: rows.results[0]?.total ?? 0, limit: EVENT_ADMIN_LIST_LIMIT };
}

export type EventReviewConfirmation = {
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

export type EventReviewWrite = Omit<EventReviewConfirmation, "contentId">;

export async function listEventReviewConfirmations(db: D1Database, contentId: string) {
  const rows = await db
    .prepare(
      `SELECT content_id, target, media_id, rights_fingerprint, rights_confirmed_by,
       rights_confirmed_at, accessibility_fingerprint, accessibility_confirmed_by,
       accessibility_confirmed_at FROM event_media_review_confirmations WHERE content_id = ?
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
  confirmations: readonly EventReviewWrite[],
): D1PreparedStatement[] {
  const guard =
    "EXISTS (SELECT 1 FROM event_drafts WHERE content_id = ? AND media_review_generation = ?)";
  return [
    db
      .prepare(`DELETE FROM event_media_review_confirmations WHERE content_id = ? AND ${guard}`)
      .bind(contentId, contentId, generation),
    ...confirmations.map((item) =>
      db
        .prepare(
          `INSERT INTO event_media_review_confirmations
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

export async function saveEventDraft(
  db: D1Database,
  input: {
    contentId: string;
    expectedVersion: number;
    metadata: EventDraftMetadata;
    document: EditorialDocument;
    confirmations: readonly EventReviewWrite[];
    now: string;
  },
): Promise<
  | { ok: true; draft: EventDraftRow }
  | { ok: false; reason: "not-found" | "stale-version"; currentVersion?: number }
> {
  const metadata = eventDraftMetadataSchema.parse(input.metadata);
  const document = editorialDocumentSchema.parse(input.document);
  const generation = crypto.randomUUID();
  const result = await db.batch([
    db
      .prepare(
        `UPDATE event_drafts SET version = version + 1, metadata_json = ?, document_json = ?,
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
        `UPDATE event_drafts SET media_review_generation = NULL
         WHERE content_id = ? AND media_review_generation = ?`,
      )
      .bind(input.contentId, generation),
  ]);
  if (Number(result[0]?.meta["changes"] ?? 0) === 1)
    return { ok: true, draft: (await getEventDraft(db, input.contentId))! };
  const current = await getEventDraft(db, input.contentId);
  return current
    ? { ok: false, reason: "stale-version", currentVersion: current.version }
    : { ok: false, reason: "not-found" };
}

export async function eventReviewWrites(
  metadata: EventDraftMetadata,
  document: EditorialDocument,
  requested: readonly {
    target: string;
    mediaId: string;
    rightsConfirmed: boolean;
    accessibilityConfirmed: boolean;
  }[],
  previous: readonly EventReviewConfirmation[],
  actor: string,
  now: string,
): Promise<EventReviewWrite[]> {
  const usages = eventNativeMediaUsages({ cover: metadata.cover, document });
  const byTarget = new Map(requested.map((item) => [item.target, item]));
  if (
    byTarget.size !== requested.length ||
    requested.some(
      (item) =>
        !usages.some((usage) => usage.target === item.target && usage.mediaId === item.mediaId),
    )
  )
    throw new Error("Invalid Event media review request");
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

/** One bounded query resolves every Organization identity for an Event.
 * Mirrors resolveCaseOrganizationSnapshots exactly (locked product decision:
 * Event↔Organization is strict/blocking, same as Case↔Organization, NOT the
 * optional/live Article↔Case pattern) — an empty references array is valid
 * and short-circuits to [], but any reference that fails to resolve makes
 * the whole result null, which callers must treat as "block publish", never
 * as "drop the unavailable reference and continue". */
export async function resolveEventOrganizationSnapshots(
  db: D1Database,
  references: readonly OrganizationReference[],
): Promise<EventOrganizationSnapshot[] | null> {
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
  if (!rows.success) throw new Error("Unable to resolve Event organizations");
  const byId = new Map(rows.results.map((row) => [row.content_id, row]));
  if (byId.size !== ids.length) return null;
  return references.map((reference) => {
    const row = byId.get(reference.organizationId)!;
    try {
      const draft = organizationDraftMetadataSchema.parse(JSON.parse(row.metadata_json));
      if (!row.revision_id)
        return eventOrganizationSnapshotSchema.parse({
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
      return eventOrganizationSnapshotSchema.parse({
        ...reference,
        displayName: published.name,
        publicPath: row.canonical_path,
      });
    } catch (cause) {
      throw new CorruptPersistedDataError(`event organization ${reference.organizationId}`, cause);
    }
  });
}

export type EventOrganizationOption = {
  id: string;
  name: string;
  relationshipStatus: "unclassified" | "current" | "historical";
};

export async function listEventOrganizationOptions(db: D1Database) {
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
      } as EventOrganizationOption;
    } catch (cause) {
      throw new CorruptPersistedDataError(`organization option ${row.content_id}`, cause);
    }
  });
}

export async function getEventOrganizationOption(db: D1Database, contentId: string) {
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
    } satisfies EventOrganizationOption;
  } catch (cause) {
    throw new CorruptPersistedDataError(`organization option ${contentId}`, cause);
  }
}

/** New Event relationships may target active Organization drafts only. The
 * unfiltered getter above remains available solely to explain a relationship
 * already stored on an Event after its Organization is trashed. */
export async function getActiveEventOrganizationOption(db: D1Database, contentId: string) {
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
    } satisfies EventOrganizationOption;
  } catch (cause) {
    throw new CorruptPersistedDataError(`active organization option ${contentId}`, cause);
  }
}

export type EventOption = {
  id: string;
  title: string;
  occurrence: EventOccurrence;
  location: string | null;
  available: boolean;
};

/** Article↔Event and Case↔Event are both the "optional/live" relationship
 * pattern (opaque id array, no immutable snapshot — see Event.organizationRefs
 * for the contrasting strict/blocking pattern). Per the approved Event CMS
 * spec, authoring selection deliberately does NOT require the Event to
 * already be published (no public Event route exists yet) — "available"
 * here means only "an active, non-trashed Event draft exists", mirroring
 * listEventOrganizationOptions' own eligibility bar exactly, not Case's
 * heavier published-revision eligibility (which Article↔Case options use
 * because a public Case route already exists to link to). */
function parseEventOption(row: { content_id: string; metadata_json: string }, available: boolean) {
  try {
    const metadata = eventDraftMetadataSchema.parse(JSON.parse(row.metadata_json));
    return {
      id: row.content_id,
      title: metadata.title,
      occurrence: metadata.occurrence,
      location: metadata.location ?? null,
      available,
    } satisfies EventOption;
  } catch (cause) {
    throw new CorruptPersistedDataError(`event option ${row.content_id}`, cause);
  }
}

export async function listEventOptions(db: D1Database) {
  const rows = await db
    .prepare(
      `SELECT content_id, metadata_json FROM event_drafts
       WHERE trashed_at IS NULL
       ORDER BY json_extract(metadata_json, '$.title') COLLATE NOCASE ASC, content_id ASC LIMIT ?`,
    )
    .bind(ARTICLE_EVENT_OPTION_LIMIT)
    .all<{ content_id: string; metadata_json: string }>();
  if (!rows.success) throw new Error("Unable to list Event choices");
  return rows.results.map((row) => parseEventOption(row, true));
}

/** A previously-selected Event that becomes trashed is still resolved here
 * (available: false) so an open Article/Case draft never silently drops it
 * — see getArticleCaseOptions for the identical "current + historical
 * fallback" convention this mirrors. A permanently-deleted Event root has
 * no row at all and is simply omitted, never fabricated. */
export async function getEventOptions(db: D1Database, ids: readonly string[]) {
  if (!ids.length) return [];
  const placeholders = ids.map(() => "?").join(", ");
  const rows = await db
    .prepare(
      `SELECT content_id, metadata_json, trashed_at FROM event_drafts
       WHERE content_id IN (${placeholders})`,
    )
    .bind(...ids)
    .all<{ content_id: string; metadata_json: string; trashed_at: string | null }>();
  if (!rows.success) throw new Error("Unable to resolve Event options");
  const byId = new Map(
    rows.results.map((row) => [row.content_id, parseEventOption(row, row.trashed_at === null)]),
  );
  return ids.map((id) => byId.get(id)).filter((item): item is EventOption => !!item);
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

export type EventRevision = EventRevisionContent & {
  contentFingerprint: string;
  createdAt: string;
};

export async function buildEventRevision(
  draft: EventDraftRow,
  revisionId: string,
  canonicalPath: string,
  organizations: EventOrganizationSnapshot[],
  now: string,
): Promise<EventRevision> {
  const identity = { contentId: draft.contentId, revisionId };
  const value = eventRevisionContentSchema.parse({
    event: {
      type: "event",
      title: draft.metadata.title,
      ...(draft.metadata.summary ? { summary: draft.metadata.summary } : {}),
      occurrence: draft.metadata.occurrence,
      ...(draft.metadata.location ? { location: draft.metadata.location } : {}),
      ...(draft.metadata.cover ? { cover: draft.metadata.cover } : {}),
      organizationRefs: draft.metadata.organizationRefs,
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

export async function getEventRevision(db: D1Database, revisionId: string) {
  const row = await db
    .prepare(
      `SELECT content_id, event_json, document_json, organization_snapshots_json,
       content_fingerprint, created_at FROM event_revisions WHERE revision_id = ?`,
    )
    .bind(revisionId)
    .first<{
      content_id: string;
      event_json: string;
      document_json: string;
      organization_snapshots_json: string;
      content_fingerprint: string;
      created_at: string;
    }>();
  if (!row) return null;
  try {
    const value = eventRevisionContentSchema.parse({
      event: JSON.parse(row.event_json),
      document: JSON.parse(row.document_json),
      organizations: JSON.parse(row.organization_snapshots_json),
    });
    if (value.event.revision.identity.contentId !== row.content_id)
      throw new Error("Event revision identity mismatch");
    return {
      ...value,
      contentFingerprint: row.content_fingerprint,
      createdAt: row.created_at,
    } satisfies EventRevision;
  } catch (cause) {
    throw new CorruptPersistedDataError(`event_revisions.${revisionId}`, cause);
  }
}

export type EventPublicationHead = {
  contentId: string;
  revisionId: string;
  publishedAt: string;
};

export async function getEventPublicationHead(db: D1Database, contentId: string) {
  const row = await db
    .prepare(
      `SELECT content_id, revision_id, published_at FROM event_publication_head
       WHERE content_id = ?`,
    )
    .bind(contentId)
    .first<{ content_id: string; revision_id: string; published_at: string }>();
  return row
    ? { contentId: row.content_id, revisionId: row.revision_id, publishedAt: row.published_at }
    : null;
}

export type EventPublicationEvent = {
  sequence: number;
  contentId: string;
  revisionId: string;
  operation: "publish" | "withdraw";
  actor: string;
  occurredAt: string;
};

export async function listEventEvents(db: D1Database, contentId: string) {
  const rows = await db
    .prepare(
      `SELECT id, content_id, revision_id, operation, actor, occurred_at
       FROM event_publication_events WHERE content_id = ? ORDER BY id ASC`,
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

export async function getEventCanonicalPath(db: D1Database, contentId: string) {
  const row = await db
    .prepare(
      `SELECT canonical_path FROM event_canonical_urls
       WHERE content_id = ? AND is_primary = 1`,
    )
    .bind(contentId)
    .first<{ canonical_path: string }>();
  return row?.canonical_path ?? null;
}

/** Events are the fourth canonical reservation domain (alongside Article,
 * Organization and Case). Checks all three existing domains plus its own
 * table so an Event can never reserve a path any of them already owns, and
 * (per the matching edits in canonical-urls.ts/organizations.ts/cases.ts)
 * none of them can later claim a path an Event already owns either — no
 * asymmetric collision gap in either direction. */
async function reserveEventPath(
  db: D1Database,
  contentId: string,
  version: number,
  path: string,
  now: string,
) {
  if (!/^\/eventos\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path)) return "invalid" as const;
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
        .prepare("SELECT content_id FROM case_canonical_urls WHERE canonical_path IN (?, ?)")
        .bind(path, `${path}/`)
        .first(),
      db
        .prepare(
          "SELECT content_id FROM event_canonical_urls WHERE canonical_path IN (?, ?) AND content_id <> ?",
        )
        .bind(path, `${path}/`, contentId)
        .first(),
    ]);
  if (articleCollision || organizationCollision || caseCollision || eventCollision)
    return "conflict" as const;
  try {
    await db
      .prepare(
        `INSERT INTO event_canonical_urls (canonical_path, content_id, is_primary, reserved_at)
         SELECT ?, ?, 1, ? WHERE EXISTS (
           SELECT 1 FROM event_drafts
           WHERE content_id = ? AND version = ? AND trashed_at IS NULL
         ) AND NOT EXISTS (
           SELECT 1 FROM event_canonical_urls WHERE content_id = ? AND is_primary = 1
         ) AND NOT EXISTS (
           SELECT 1 FROM event_canonical_urls WHERE canonical_path IN (?, ?)
         )`,
      )
      .bind(path, contentId, now, contentId, version, contentId, path, `${path}/`)
      .run();
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/.test(error.message))
      return "conflict" as const;
    throw error;
  }
  const owned = await getEventCanonicalPath(db, contentId);
  return owned ? (owned === path ? "ok" : "conflict") : "stale";
}

export type ReserveLegacyAliasResult =
  | { ok: true; canonicalPath: string }
  | { ok: false; reason: "conflict"; ownedBy: string }
  | { ok: false; reason: "no-primary" };

/**
 * SEO Slice 4 (legacy URL migration foundation) — registers `path` as a
 * NON-primary alias (`is_primary = 0`) for an Event that already has a
 * primary canonical path. Mirrors reserveArticleLegacyAlias in
 * canonical-urls.ts exactly (same idempotency/conflict contract), against
 * event_canonical_urls instead. Deliberately accepts any safe site-relative
 * path — NOT the `/eventos/<slug>` shape reserveEventPath enforces for a
 * *primary* path. Never mutates or replaces the primary row.
 */
export async function reserveEventLegacyAlias(
  db: D1Database,
  contentId: string,
  path: string,
  now: string,
): Promise<ReserveLegacyAliasResult> {
  const canonicalPath = legacyAliasPathSchema.parse(path);
  const [ownRow, articleRow, orgRow, caseRow] = await Promise.all([
    db
      .prepare("SELECT content_id FROM event_canonical_urls WHERE canonical_path = ?")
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
      .prepare("SELECT content_id FROM case_canonical_urls WHERE canonical_path = ?")
      .bind(canonicalPath)
      .first<{ content_id: string }>(),
  ]);
  const foreignOwner =
    articleRow?.content_id ??
    orgRow?.content_id ??
    caseRow?.content_id ??
    (ownRow && ownRow.content_id !== contentId ? ownRow.content_id : undefined);
  if (foreignOwner) return { ok: false, reason: "conflict", ownedBy: foreignOwner };
  if (ownRow) return { ok: true, canonicalPath };
  try {
    await db
      .prepare(
        `INSERT INTO event_canonical_urls (canonical_path, content_id, is_primary, reserved_at)
         SELECT ?, ?, 0, ? WHERE EXISTS (
           SELECT 1 FROM event_canonical_urls WHERE content_id = ? AND is_primary = 1
         )`,
      )
      .bind(canonicalPath, contentId, now, contentId)
      .run();
  } catch (error) {
    if (!(error instanceof Error && /UNIQUE constraint failed/.test(error.message))) throw error;
  }
  const owner = await db
    .prepare("SELECT content_id FROM event_canonical_urls WHERE canonical_path = ?")
    .bind(canonicalPath)
    .first<{ content_id: string }>();
  if (!owner) return { ok: false, reason: "no-primary" };
  if (owner.content_id !== contentId)
    return { ok: false, reason: "conflict", ownedBy: owner.content_id };
  return { ok: true, canonicalPath };
}

export type EventLifecycleOutcome =
  | { ok: true; changed: boolean }
  | { ok: false; reason: "conflict" | "not-found" | "url-conflict" | "blocked"; message: string };

const lifecycleConflict = (): EventLifecycleOutcome => ({
  ok: false,
  reason: "conflict",
  message: "Este evento foi alterado em outro lugar. Recarregue antes de continuar.",
});

async function eventMediaIsReady(db: D1Database, draft: EventDraftRow) {
  const usages = eventNativeMediaUsages({
    cover: draft.metadata.cover,
    document: draft.document,
  });
  if (
    eventMediaReviewTargets({ cover: draft.metadata.cover, document: draft.document }).length !==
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
    (await listEventReviewConfirmations(db, draft.contentId)).map((item) => [item.target, item]),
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

/**
 * Publish rules deliberately differ from Case in exactly one respect: there
 * is no "exactly one primary operation-client" requirement — an Event may
 * legitimately have zero, one or many Organization relationships (see the
 * approved Event CMS spec and eventDraftMetadataSchema's doc comment).
 * Everything else — narrative non-empty, every explicit Organization
 * reference must resolve (never silently dropped), native media evidence
 * complete, canonical path safely reservable across all four domains — is
 * enforced exactly like Case.
 */
export async function publishEvent(
  db: D1Database,
  contentId: string,
  version: number,
  actor: string,
  now: string,
): Promise<EventLifecycleOutcome> {
  const draft = await getEventDraft(db, contentId);
  if (!draft) return { ok: false, reason: "not-found", message: "Evento não encontrado." };
  if (draft.trashedAt !== null)
    return { ok: false, reason: "not-found", message: "Evento não encontrado." };
  if (draft.version !== version) return lifecycleConflict();
  const head = await getEventPublicationHead(db, contentId);
  const fingerprint = await contentFingerprint({
    metadata: draft.metadata,
    document: draft.document,
  });
  if (head) {
    const current = await getEventRevision(db, head.revisionId);
    if (!current || current.event.revision.identity.contentId !== contentId)
      throw new Error("Invalid Event publication head");
    if (current.contentFingerprint === fingerprint) return { ok: true, changed: false };
  }
  if (!hasNarrative(draft.document))
    return {
      ok: false,
      reason: "blocked",
      message: "Escreva a narrativa do evento antes de publicar.",
    };
  const organizations = await resolveEventOrganizationSnapshots(
    db,
    draft.metadata.organizationRefs,
  );
  if (!organizations)
    return {
      ok: false,
      reason: "blocked",
      message: "Uma organização relacionada não está mais disponível. Revise o evento.",
    };
  if (!(await eventMediaIsReady(db, draft)))
    return {
      ok: false,
      reason: "blocked",
      message: "Revise os arquivos, descrições acessíveis e direitos de uso das imagens.",
    };
  const path = (await getEventCanonicalPath(db, contentId)) ?? `/eventos/${draft.metadata.slug}`;
  const reservation = await reserveEventPath(db, contentId, version, path, now);
  if (reservation === "stale") return lifecycleConflict();
  if (reservation !== "ok")
    return {
      ok: false,
      reason: reservation === "invalid" ? "blocked" : "url-conflict",
      message: "O endereço deste evento é inválido ou já pertence a outro conteúdo.",
    };
  const revisionId = crypto.randomUUID();
  const revision = await buildEventRevision(draft, revisionId, path, organizations, now);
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
        `INSERT INTO event_revisions
         (revision_id, content_id, event_json, document_json, organization_snapshots_json,
          content_fingerprint, created_at)
         SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (
           SELECT 1 FROM event_drafts
           WHERE content_id = ? AND version = ? AND trashed_at IS NULL
         ) AND COALESCE((SELECT revision_id FROM event_publication_head WHERE content_id = ?), '') = ?
         AND ${activeOrganizationGuard}`,
      )
      .bind(
        revisionId,
        contentId,
        JSON.stringify(revision.event),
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
        `INSERT INTO event_publication_head (content_id, revision_id, published_at)
         SELECT ?, ?, ? WHERE EXISTS (
           SELECT 1 FROM event_revisions WHERE revision_id = ? AND content_id = ?
         ) ON CONFLICT(content_id) DO UPDATE SET revision_id = excluded.revision_id,
         published_at = excluded.published_at`,
      )
      .bind(contentId, revisionId, now, revisionId, contentId),
    db
      .prepare(
        `INSERT INTO event_publication_events
         (content_id, revision_id, operation, actor, occurred_at)
         SELECT ?, ?, 'publish', ?, ? WHERE EXISTS (
           SELECT 1 FROM event_revisions WHERE revision_id = ? AND content_id = ?
         )`,
      )
      .bind(contentId, revisionId, actor, now, revisionId, contentId),
  ]);
  return Number(result[0]?.meta["changes"] ?? 0) === 1
    ? { ok: true, changed: true }
    : lifecycleConflict();
}

export async function withdrawEvent(
  db: D1Database,
  contentId: string,
  version: number,
  actor: string,
  now: string,
): Promise<EventLifecycleOutcome> {
  const draft = await getEventDraft(db, contentId);
  if (!draft) return { ok: false, reason: "not-found", message: "Evento não encontrado." };
  if (draft.trashedAt !== null)
    return { ok: false, reason: "not-found", message: "Evento não encontrado." };
  if (draft.version !== version) return lifecycleConflict();
  const head = await getEventPublicationHead(db, contentId);
  if (!head) return { ok: true, changed: false };
  const guard = `content_id = ? AND revision_id = ? AND EXISTS (
    SELECT 1 FROM event_drafts
    WHERE content_id = ? AND version = ? AND trashed_at IS NULL
  )`;
  const result = await db.batch([
    db
      .prepare(
        `INSERT INTO event_publication_events
         (content_id, revision_id, operation, actor, occurred_at)
         SELECT content_id, revision_id, 'withdraw', ?, ?
         FROM event_publication_head WHERE ${guard}`,
      )
      .bind(actor, now, contentId, head.revisionId, contentId, version),
    db
      .prepare(`DELETE FROM event_publication_head WHERE ${guard}`)
      .bind(contentId, head.revisionId, contentId, version),
  ]);
  return Number(result[0]?.meta["changes"] ?? 0) === 1
    ? { ok: true, changed: true }
    : lifecycleConflict();
}

// ============================ PUBLIC READ ============================

export type PublicEvent = {
  path: string;
  title: string;
  summary: string | null;
  occurrence: EventOccurrence;
  location: string | null;
  cover: EventCoverImage | null;
  organizations: EventOrganizationSnapshot[];
  document: EditorialDocument;
  publishedAt: string;
  updatedAt: string;
};

export type PublicEventItem = Omit<PublicEvent, "document">;

type PublicEventSelection = {
  content_id: string;
  revision_id: string;
  canonical_path: string;
  event_json: string;
  document_json: string;
  organization_snapshots_json: string;
  published_at: string;
  event_id: number;
  event_at: string;
};

function corruptEvent(): never {
  throw new CorruptPersistedDataError("active public Event", null);
}

async function verifyActiveEventSelections(db: D1Database, ids?: readonly string[]) {
  const filtered = ids?.length ? `AND content_id IN (${ids.map(() => "?").join(", ")})` : "";
  const statement = db.prepare(
    `${publicEventSelection} SELECT content_id FROM checked WHERE (${invalidEventSelection}) ${filtered} LIMIT 1`,
  );
  if (await (ids?.length ? statement.bind(...ids) : statement).first()) corruptEvent();
}

function parsePublicEvent(
  row: PublicEventSelection,
  detail: boolean,
): PublicEvent | PublicEventItem {
  try {
    const item = eventSchema.parse(JSON.parse(row.event_json));
    const organizations = eventOrganizationSnapshotSchema
      .array()
      .parse(JSON.parse(row.organization_snapshots_json));
    if (
      item.revision.identity.contentId !== row.content_id ||
      item.revision.identity.revisionId !== row.revision_id ||
      item.publicUrl?.canonicalPath !== row.canonical_path ||
      !eventOrganizationSnapshotsMatch(item.organizationRefs, organizations)
    )
      corruptEvent();
    const common = {
      path: row.canonical_path,
      title: item.title,
      summary: item.summary ?? null,
      occurrence: item.occurrence,
      location: item.location ?? null,
      cover: item.cover ?? null,
      organizations,
      publishedAt: row.published_at,
      updatedAt: row.event_at,
    };
    if (!detail) return common;
    return { ...common, document: editorialDocumentSchema.parse(JSON.parse(row.document_json)) };
  } catch {
    return corruptEvent();
  }
}

const publicEventSelection = `WITH selected AS (
 SELECT h.content_id, h.revision_id, h.published_at,
 r.content_id AS revision_content_id, r.event_json, r.document_json,
 r.organization_snapshots_json,
 (SELECT MIN(canonical_path) FROM event_canonical_urls u
  WHERE u.content_id = h.content_id AND is_primary = 1) AS canonical_path,
 (SELECT COUNT(*) FROM event_canonical_urls u
  WHERE u.content_id = h.content_id AND is_primary = 1) AS primary_count,
 (SELECT id FROM event_publication_events e
  WHERE e.content_id = h.content_id ORDER BY id DESC LIMIT 1) AS event_id,
 (SELECT operation FROM event_publication_events e
  WHERE e.content_id = h.content_id ORDER BY id DESC LIMIT 1) AS operation,
 (SELECT revision_id FROM event_publication_events e
  WHERE e.content_id = h.content_id ORDER BY id DESC LIMIT 1) AS event_revision,
 (SELECT occurred_at FROM event_publication_events e
  WHERE e.content_id = h.content_id ORDER BY id DESC LIMIT 1) AS event_at
 FROM event_publication_head h
 LEFT JOIN event_revisions r ON r.revision_id = h.revision_id AND r.content_id = h.content_id
), checked AS (SELECT *, EXISTS(
 SELECT 1 FROM event_canonical_urls other WHERE other.content_id <> selected.content_id
 AND rtrim(other.canonical_path, '/') = rtrim(selected.canonical_path, '/')
) AS ambiguous FROM selected)`;

const invalidEventSelection = `primary_count <> 1 OR ambiguous
 OR revision_content_id IS NOT content_id OR operation IS NOT 'publish'
 OR event_revision IS NOT revision_id OR event_at IS NOT published_at
 OR CASE WHEN json_valid(event_json) THEN json_extract(event_json, '$.type') END IS NOT 'event'
 OR CASE WHEN json_valid(event_json) THEN json_extract(event_json, '$.revision.identity.contentId') END IS NOT content_id
 OR CASE WHEN json_valid(event_json) THEN json_extract(event_json, '$.revision.identity.revisionId') END IS NOT revision_id
 OR CASE WHEN json_valid(event_json) THEN json_extract(event_json, '$.publicUrl.canonicalPath') END IS NOT canonical_path
 OR NOT json_valid(document_json) OR NOT json_valid(organization_snapshots_json)`;

export async function listPublicEvents(db: D1Database) {
  await verifyActiveEventSelections(db);
  const rows = await db
    .prepare(
      `${publicEventSelection} SELECT content_id, revision_id, canonical_path, event_json,
       organization_snapshots_json, published_at, event_id, event_at, '' AS document_json
       FROM checked
       ORDER BY event_id DESC, content_id ASC LIMIT ?`,
    )
    .bind(PUBLIC_EVENT_LIST_LIMIT)
    .all<PublicEventSelection>();
  if (!rows.success) throw new Error("Unable to list public Events");
  const items = rows.results.map((row) => parsePublicEvent(row, false) as PublicEventItem);
  return items.sort(compareEventOccurrence);
}

/** Sitemap-only projection: every currently public Event canonical path, with
 * NO archive/UI page-size limit (unlike listPublicEvents's
 * PUBLIC_EVENT_LIST_LIMIT above, which exists for the browsable /eventos
 * archive, not for search-engine completeness) — same discipline as
 * listAllPublicCasePaths. Selects only the path; no event/document/
 * organization JSON is ever fetched or parsed. */
export async function listAllPublicEventPaths(db: D1Database): Promise<string[]> {
  await verifyActiveEventSelections(db);
  const rows = await db
    .prepare(
      `${publicEventSelection} SELECT canonical_path FROM checked ORDER BY canonical_path ASC`,
    )
    .all<{ canonical_path: string }>();
  if (!rows.success) throw new Error("Public Event sitemap projection unavailable");
  return rows.results.map((row) => row.canonical_path);
}

export async function readPublicEvent(db: D1Database, path: string) {
  if (!/^\/eventos\/[a-z0-9]+(?:-[a-z0-9]+)*\/?$/.test(path)) return null;
  await verifyActiveEventSelections(db);
  const normalized = path.replace(/\/$/, "");
  const owners = await db
    .prepare(
      `SELECT DISTINCT content_id FROM event_canonical_urls
       WHERE canonical_path IN (?, ?) LIMIT 2`,
    )
    .bind(normalized, `${normalized}/`)
    .all<{ content_id: string }>();
  if (!owners.success) throw new Error("Public Event read unavailable");
  if (owners.results.length > 1) corruptEvent();
  const contentId = owners.results[0]?.content_id;
  if (!contentId) return null;
  const row = await db
    .prepare(`${publicEventSelection} SELECT * FROM checked WHERE content_id = ?`)
    .bind(contentId)
    .first<PublicEventSelection>();
  if (!row) return null;
  if (row.canonical_path !== normalized) return null;
  return parsePublicEvent(row, true) as PublicEvent;
}
