import type { Organization } from "../../../content/domain/archive.ts";
import type { EditorialDocument } from "../../../content/domain/document.ts";
import {
  articleMediaReviewTargetList,
  articleNativeMediaUsages,
} from "../../../content/article-media.ts";
import { canonicalContentJson, contentFingerprint } from "../../../content/fingerprint.ts";
import { organizationSchema, publicUrlSchema } from "../../../content/validation/archive.ts";
import {
  CANONICAL_EMPTY_ORGANIZATION_BODY,
  emptyOrganizationBodyFingerprint,
  organizationBodySchema,
} from "../../../content/validation/organization-body.ts";
import type { D1Database, D1PreparedStatement } from "../db/d1-types.ts";
import {
  organizationDraftMetadataSchema,
  organizationDraftRowSchema,
  type OrganizationDraftMetadata,
  type OrganizationDraftRow,
} from "../validation/organization.ts";
import { mediaAssetMatchesUsage, mediaReviewFingerprints } from "../media-review.ts";
import { CorruptPersistedDataError } from "./errors.ts";
import { getMediaAsset, getMediaAssets } from "./media-assets.ts";
import {
  organizationSearchIndexDeleteStatements,
  organizationSearchIndexUpsertStatements,
} from "./search-index.ts";

export const ORGANIZATION_LIST_LIMIT = 100;
export const PUBLIC_ORGANIZATION_LIST_LIMIT = 100;
export const ORGANIZATION_LOGO_TARGET = "organization.logo";

// SEO Slice 4: same generic site-relative path validator canonical-urls.ts
// uses for Article aliases — deliberately not the `/clientes/<slug>` shape
// reserveOrganizationPath enforces for a *primary* path.
const legacyAliasPathSchema = publicUrlSchema.shape.canonicalPath;

type DraftDbRow = {
  content_id: string;
  version: number;
  metadata_json: string;
  body_json: string;
  created_at: string;
  updated_at: string;
  trashed_at: string | null;
  trashed_by: string | null;
};

function parseDraft(row: DraftDbRow): OrganizationDraftRow {
  try {
    const parsed = organizationDraftRowSchema.safeParse({
      contentId: row.content_id,
      version: row.version,
      metadata: JSON.parse(row.metadata_json),
      body: JSON.parse(row.body_json),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      trashedAt: row.trashed_at,
      trashedBy: row.trashed_by,
    });
    if (!parsed.success) throw parsed.error;
    return parsed.data;
  } catch (cause) {
    throw new CorruptPersistedDataError(`organization_drafts.${row.content_id}`, cause);
  }
}

export function proposedOrganizationSlug(name: string) {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 120)
    .replace(/-$/, "");
}

export async function createOrganizationDraft(
  db: D1Database,
  input: {
    contentId: string;
    metadata: OrganizationDraftMetadata;
    /** Omitted => the canonical empty Organization body. Existing callers
     * that don't know about bodies yet keep working unchanged. */
    body?: EditorialDocument;
    now: string;
  },
) {
  const metadata = organizationDraftMetadataSchema.parse(input.metadata);
  const body = organizationBodySchema.parse(input.body ?? CANONICAL_EMPTY_ORGANIZATION_BODY);
  await db.batch([
    db
      .prepare("INSERT INTO organizations (content_id, created_at) VALUES (?, ?)")
      .bind(input.contentId, input.now),
    db
      .prepare(
        `INSERT INTO organization_drafts
         (content_id, version, metadata_json, body_json, created_at, updated_at)
         VALUES (?, 1, ?, ?, ?, ?)`,
      )
      .bind(input.contentId, JSON.stringify(metadata), JSON.stringify(body), input.now, input.now),
  ]);
  return (await getOrganizationDraft(db, input.contentId))!;
}

export async function getOrganizationDraft(db: D1Database, contentId: string) {
  const row = await db
    .prepare(
      `SELECT content_id, version, metadata_json, body_json, created_at, updated_at,
       trashed_at, trashed_by
       FROM organization_drafts WHERE content_id = ?`,
    )
    .bind(contentId)
    .first<DraftDbRow>();
  return row ? parseDraft(row) : null;
}

export type OrganizationReviewConfirmation = {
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

export async function listOrganizationReviewConfirmations(db: D1Database, contentId: string) {
  const rows = await db
    .prepare(
      `SELECT content_id, target, media_id, rights_fingerprint, rights_confirmed_by,
       rights_confirmed_at, accessibility_fingerprint, accessibility_confirmed_by,
       accessibility_confirmed_at FROM organization_media_review_confirmations
       WHERE content_id = ?`,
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

export type OrganizationReviewWrite = Omit<OrganizationReviewConfirmation, "contentId">;

function reviewReplacementStatements(
  db: D1Database,
  contentId: string,
  generation: string,
  confirmations: readonly OrganizationReviewWrite[],
): D1PreparedStatement[] {
  const guard =
    "EXISTS (SELECT 1 FROM organization_drafts WHERE content_id = ? AND media_review_generation = ?)";
  return [
    db
      .prepare(
        `DELETE FROM organization_media_review_confirmations WHERE content_id = ? AND ${guard}`,
      )
      .bind(contentId, contentId, generation),
    ...confirmations.map((item) =>
      db
        .prepare(
          `INSERT INTO organization_media_review_confirmations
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

export async function saveOrganizationDraft(
  db: D1Database,
  input: {
    contentId: string;
    expectedVersion: number;
    metadata: OrganizationDraftMetadata;
    /** Omitted => the draft's existing body is preserved untouched (bound as
     * NULL, and `COALESCE(?, body_json)` below keeps the stored value) —
     * never reset to empty. Provided => validated by organizationBodySchema
     * and replaces the stored body. The current admin caller does not know
     * about bodies yet and always omits this, so this slice cannot change
     * its behavior. */
    body?: EditorialDocument;
    confirmations: readonly OrganizationReviewWrite[];
    now: string;
  },
): Promise<
  | { ok: true; draft: OrganizationDraftRow }
  | { ok: false; reason: "not-found" | "stale-version"; currentVersion?: number }
> {
  const metadata = organizationDraftMetadataSchema.parse(input.metadata);
  const body = input.body !== undefined ? organizationBodySchema.parse(input.body) : null;
  const generation = crypto.randomUUID();
  const result = await db.batch([
    db
      .prepare(
        `UPDATE organization_drafts SET version = version + 1, metadata_json = ?,
         body_json = COALESCE(?, body_json), updated_at = ?, media_review_generation = ?
         WHERE content_id = ? AND version = ? AND trashed_at IS NULL`,
      )
      .bind(
        JSON.stringify(metadata),
        body ? JSON.stringify(body) : null,
        input.now,
        generation,
        input.contentId,
        input.expectedVersion,
      ),
    ...reviewReplacementStatements(db, input.contentId, generation, input.confirmations),
    db
      .prepare(
        `UPDATE organization_drafts SET media_review_generation = NULL
         WHERE content_id = ? AND media_review_generation = ?`,
      )
      .bind(input.contentId, generation),
  ]);
  if (Number(result[0]?.meta["changes"] ?? 0) === 1)
    return { ok: true, draft: (await getOrganizationDraft(db, input.contentId))! };
  const current = await getOrganizationDraft(db, input.contentId);
  return current
    ? { ok: false, reason: "stale-version", currentVersion: current.version }
    : { ok: false, reason: "not-found" };
}

export function organizationLogoUsage(metadata: OrganizationDraftMetadata) {
  return metadata.logo
    ? {
        target: ORGANIZATION_LOGO_TARGET,
        mediaId: metadata.logo.mediaId,
        alt: metadata.logo.alt,
        sourceDimensions: metadata.logo.sourceDimensions,
      }
    : null;
}

/** Intentionally positional, same convention as article-media.ts's
 * bodyMediaReviewTarget: moving a highlight (OrganizationHighlightsEditor's
 * "Mover para cima/baixo") changes its target and requires reconfirmation
 * — accepted, not a bug, matching how reordering a body image block
 * already behaves elsewhere in this codebase. */
export const organizationHighlightTarget = (index: number) => `organization.highlights.${index}`;

export function organizationHighlightUsages(metadata: OrganizationDraftMetadata) {
  return (metadata.highlights ?? []).map((item, index) => ({
    target: organizationHighlightTarget(index),
    mediaId: item.thumbnail.mediaId,
    alt: item.thumbnail.alt,
    sourceDimensions: item.thumbnail.sourceDimensions,
  }));
}

/** Per-highlight counterpart to organizationReviewWrites — same fingerprint
 * carry-forward logic, generalized to an array the same way
 * cases.ts's caseReviewWrites generalizes the single-cover case. A
 * `requested` entry whose target/mediaId doesn't match any current
 * highlight usage is a client bug, not a legitimate "nothing to review"
 * state — rejected the same way caseReviewWrites rejects it. An omitted
 * entry for a real usage is NOT an error: it simply yields an unconfirmed
 * (null-fingerprint) row for that highlight, the same honest default
 * every highlight has always had before this capability existed. */
export async function organizationHighlightsReviewWrites(
  metadata: OrganizationDraftMetadata,
  requested: readonly {
    target: string;
    mediaId: string;
    rightsConfirmed: boolean;
    accessibilityConfirmed: boolean;
  }[],
  previous: readonly OrganizationReviewConfirmation[],
  actor: string,
  now: string,
): Promise<OrganizationReviewWrite[]> {
  const usages = organizationHighlightUsages(metadata);
  const byTarget = new Map(requested.map((item) => [item.target, item]));
  if (
    byTarget.size !== requested.length ||
    requested.some(
      (item) =>
        !usages.some((usage) => usage.target === item.target && usage.mediaId === item.mediaId),
    )
  )
    throw new Error("Invalid Organization highlight media review request");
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

/** Body-image counterpart to organizationHighlightsReviewWrites — same
 * fingerprint carry-forward logic, generalized over the body's native image
 * usages (reusing article-media.ts's articleNativeMediaUsages/
 * bodyMediaReviewTarget, the same targeting convention Article/Case/Event
 * body images already use) rather than a parallel Organization-only
 * targeting scheme. There is no "cover" for an Organization body, so
 * articleNativeMediaUsages is called with `cover` omitted. */
export async function organizationBodyReviewWrites(
  document: EditorialDocument,
  requested: readonly {
    target: string;
    mediaId: string;
    rightsConfirmed: boolean;
    accessibilityConfirmed: boolean;
  }[],
  previous: readonly OrganizationReviewConfirmation[],
  actor: string,
  now: string,
): Promise<OrganizationReviewWrite[]> {
  const usages = articleNativeMediaUsages({ document });
  const byTarget = new Map(requested.map((item) => [item.target, item]));
  if (
    byTarget.size !== requested.length ||
    requested.some(
      (item) =>
        !usages.some((usage) => usage.target === item.target && usage.mediaId === item.mediaId),
    )
  )
    throw new Error("Invalid Organization body media review request");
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

/** Publish-time readiness gate for Organization body native images — same
 * contract as caseMediaIsReady/eventMediaIsReady: every current body-image
 * usage must have a genuine media_assets row and a confirmation whose
 * fingerprints match the usage exactly (so any file/alt swap invalidates a
 * stale confirmation). An Organization body with zero images is vacuously
 * ready. */
async function organizationBodyMediaIsReady(db: D1Database, draft: OrganizationDraftRow) {
  const usages = articleNativeMediaUsages({ document: draft.body });
  if (articleMediaReviewTargetList({ document: draft.body }).length !== usages.length) return false;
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
    (await listOrganizationReviewConfirmations(db, draft.contentId)).map((item) => [
      item.target,
      item,
    ]),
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

export async function organizationReviewWrites(
  metadata: OrganizationDraftMetadata,
  requested: { rightsConfirmed: boolean; accessibilityConfirmed: boolean } | null,
  previous: readonly OrganizationReviewConfirmation[],
  actor: string,
  now: string,
): Promise<OrganizationReviewWrite[]> {
  const usage = organizationLogoUsage(metadata);
  if (!usage) return [];
  const fingerprints = await mediaReviewFingerprints(usage);
  const prior = previous.find(
    (item) => item.target === ORGANIZATION_LOGO_TARGET && item.mediaId === usage.mediaId,
  );
  const keepRights = prior?.rightsFingerprint === fingerprints.rights;
  const keepAccessibility = prior?.accessibilityFingerprint === fingerprints.accessibility;
  return [
    {
      target: ORGANIZATION_LOGO_TARGET,
      mediaId: usage.mediaId,
      rightsFingerprint: requested?.rightsConfirmed ? fingerprints.rights : null,
      rightsConfirmedBy: requested?.rightsConfirmed
        ? keepRights
          ? (prior?.rightsConfirmedBy ?? actor)
          : actor
        : null,
      rightsConfirmedAt: requested?.rightsConfirmed
        ? keepRights
          ? (prior?.rightsConfirmedAt ?? now)
          : now
        : null,
      accessibilityFingerprint: requested?.accessibilityConfirmed
        ? fingerprints.accessibility
        : null,
      accessibilityConfirmedBy: requested?.accessibilityConfirmed
        ? keepAccessibility
          ? (prior?.accessibilityConfirmedBy ?? actor)
          : actor
        : null,
      accessibilityConfirmedAt: requested?.accessibilityConfirmed
        ? keepAccessibility
          ? (prior?.accessibilityConfirmedAt ?? now)
          : now
        : null,
    },
  ];
}

export type OrganizationRevision = {
  organization: Organization;
  /** The immutable revision's own body snapshot — never re-read from the
   * mutable draft. See migration 0010 / content/validation/organization-body.ts. */
  body: EditorialDocument;
  contentFingerprint: string;
  bodyFingerprint: string;
  createdAt: string;
};

export async function buildOrganizationRevision(
  draft: OrganizationDraftRow,
  revisionId: string,
  canonicalPath: string,
  now: string,
): Promise<OrganizationRevision> {
  const identity = { contentId: draft.contentId, revisionId };
  const organization = organizationSchema.parse({
    type: "organization",
    name: draft.metadata.name,
    ...(draft.metadata.summary ? { summary: draft.metadata.summary } : {}),
    ...(draft.metadata.sector ? { sector: draft.metadata.sector } : {}),
    mmRelationship: draft.metadata.mmRelationship,
    ...(draft.metadata.logo ? { logo: draft.metadata.logo } : {}),
    ...(draft.metadata.highlights ? { highlights: draft.metadata.highlights } : {}),
    publicUrl: { canonicalPath, slug: draft.metadata.slug },
    revision: {
      identity,
      provenance: { system: "native" },
      availability: "active",
      authorization: { ...identity, approvedAt: now, publishAt: now },
    },
  });
  return {
    organization,
    body: draft.body,
    contentFingerprint: await contentFingerprint(draft.metadata),
    bodyFingerprint: await contentFingerprint(draft.body),
    createdAt: now,
  };
}

export async function getOrganizationRevision(db: D1Database, revisionId: string) {
  const row = await db
    .prepare(
      `SELECT organization_json, body_json, content_fingerprint, body_fingerprint, created_at
       FROM organization_revisions WHERE revision_id = ?`,
    )
    .bind(revisionId)
    .first<{
      organization_json: string;
      body_json: string;
      content_fingerprint: string;
      body_fingerprint: string | null;
      created_at: string;
    }>();
  if (!row) return null;
  try {
    return {
      organization: organizationSchema.parse(JSON.parse(row.organization_json)),
      body: organizationBodySchema.parse(JSON.parse(row.body_json)),
      contentFingerprint: row.content_fingerprint,
      // NULL only on revisions created before migration 0010 — those never
      // had a body, so they are the canonical empty body by construction
      // (body_json's own literal SQL default already reflects this; this is
      // the same interpretation applied to the fingerprint column, which
      // cannot carry a SQL-literal default because it's a SHA-256 digest).
      bodyFingerprint: row.body_fingerprint ?? (await emptyOrganizationBodyFingerprint()),
      createdAt: row.created_at,
    } satisfies OrganizationRevision;
  } catch (cause) {
    throw new CorruptPersistedDataError(`organization_revisions.${revisionId}`, cause);
  }
}

export type OrganizationPublicationHead = {
  contentId: string;
  revisionId: string;
  publishedAt: string;
};

export async function getOrganizationPublicationHead(db: D1Database, contentId: string) {
  const row = await db
    .prepare(
      `SELECT content_id, revision_id, published_at FROM organization_publication_head
       WHERE content_id = ?`,
    )
    .bind(contentId)
    .first<{ content_id: string; revision_id: string; published_at: string }>();
  return row
    ? { contentId: row.content_id, revisionId: row.revision_id, publishedAt: row.published_at }
    : null;
}

export type OrganizationPublicationEvent = {
  sequence: number;
  contentId: string;
  revisionId: string;
  operation: "publish" | "withdraw";
  actor: string;
  occurredAt: string;
};

export async function listOrganizationEvents(db: D1Database, contentId: string) {
  const rows = await db
    .prepare(
      `SELECT id, content_id, revision_id, operation, actor, occurred_at
       FROM organization_publication_events WHERE content_id = ? ORDER BY id ASC`,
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

export async function getOrganizationCanonicalPath(db: D1Database, contentId: string) {
  const row = await db
    .prepare(
      `SELECT canonical_path FROM organization_canonical_urls
       WHERE content_id = ? AND is_primary = 1`,
    )
    .bind(contentId)
    .first<{ canonical_path: string }>();
  return row?.canonical_path ?? null;
}

async function reserveOrganizationPath(
  db: D1Database,
  contentId: string,
  version: number,
  path: string,
  now: string,
) {
  if (!/^\/clientes\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path)) return "invalid" as const;
  const [articleCollision, eventCollision] = await Promise.all([
    db
      .prepare("SELECT content_id FROM canonical_urls WHERE canonical_path IN (?, ?)")
      .bind(path, `${path}/`)
      .first(),
    // Events are a fourth canonical reservation domain — an Organization must
    // never be able to claim a path an Event already reserved, symmetric
    // with the Event-side check against organization_canonical_urls in
    // events.ts's reserveEventPath.
    db
      .prepare("SELECT content_id FROM event_canonical_urls WHERE canonical_path IN (?, ?)")
      .bind(path, `${path}/`)
      .first(),
  ]);
  if (articleCollision || eventCollision) return "conflict" as const;
  try {
    await db
      .prepare(
        `INSERT INTO organization_canonical_urls
         (canonical_path, content_id, is_primary, reserved_at)
         SELECT ?, ?, 1, ? WHERE EXISTS
           (SELECT 1 FROM organization_drafts
            WHERE content_id = ? AND version = ? AND trashed_at IS NULL)
         AND NOT EXISTS (
           SELECT 1 FROM organization_canonical_urls WHERE content_id = ? AND is_primary = 1
         ) AND NOT EXISTS (
           SELECT 1 FROM organization_canonical_urls WHERE canonical_path = ?
         )`,
      )
      .bind(path, contentId, now, contentId, version, contentId, `${path}/`)
      .run();
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/.test(error.message))
      return "conflict" as const;
    throw error;
  }
  const owned = await getOrganizationCanonicalPath(db, contentId);
  return owned ? (owned === path ? "ok" : "conflict") : "stale";
}

export type ReserveLegacyAliasResult =
  | { ok: true; canonicalPath: string }
  | { ok: false; reason: "conflict"; ownedBy: string }
  | { ok: false; reason: "no-primary" };

/**
 * SEO Slice 4 (legacy URL migration foundation) — registers `path` as a
 * NON-primary alias (`is_primary = 0`) for an Organization that already
 * has a primary canonical path. Mirrors reserveArticleLegacyAlias in
 * canonical-urls.ts exactly (same idempotency/conflict contract), against
 * organization_canonical_urls instead. Deliberately accepts any safe
 * site-relative path — NOT the `/clientes/<slug>` shape reserveOrganizationPath
 * enforces for a *primary* path — since a legacy WordPress path being
 * preserved here is typically root-level (see docs/SEO_MIGRATION.md).
 * Never mutates or replaces the primary row.
 */
export async function reserveOrganizationLegacyAlias(
  db: D1Database,
  contentId: string,
  path: string,
  now: string,
): Promise<ReserveLegacyAliasResult> {
  const canonicalPath = legacyAliasPathSchema.parse(path);
  const [ownRow, articleRow, caseRow, eventRow] = await Promise.all([
    db
      .prepare("SELECT content_id FROM organization_canonical_urls WHERE canonical_path = ?")
      .bind(canonicalPath)
      .first<{ content_id: string }>(),
    db
      .prepare("SELECT content_id FROM canonical_urls WHERE canonical_path = ?")
      .bind(canonicalPath)
      .first<{ content_id: string }>(),
    db
      .prepare("SELECT content_id FROM case_canonical_urls WHERE canonical_path = ?")
      .bind(canonicalPath)
      .first<{ content_id: string }>(),
    db
      .prepare("SELECT content_id FROM event_canonical_urls WHERE canonical_path = ?")
      .bind(canonicalPath)
      .first<{ content_id: string }>(),
  ]);
  const foreignOwner =
    articleRow?.content_id ??
    caseRow?.content_id ??
    eventRow?.content_id ??
    (ownRow && ownRow.content_id !== contentId ? ownRow.content_id : undefined);
  if (foreignOwner) return { ok: false, reason: "conflict", ownedBy: foreignOwner };
  if (ownRow) return { ok: true, canonicalPath };
  try {
    await db
      .prepare(
        `INSERT INTO organization_canonical_urls (canonical_path, content_id, is_primary, reserved_at)
         SELECT ?, ?, 0, ? WHERE EXISTS (
           SELECT 1 FROM organization_canonical_urls WHERE content_id = ? AND is_primary = 1
         )`,
      )
      .bind(canonicalPath, contentId, now, contentId)
      .run();
  } catch (error) {
    if (!(error instanceof Error && /UNIQUE constraint failed/.test(error.message))) throw error;
  }
  const owner = await db
    .prepare("SELECT content_id FROM organization_canonical_urls WHERE canonical_path = ?")
    .bind(canonicalPath)
    .first<{ content_id: string }>();
  if (!owner) return { ok: false, reason: "no-primary" };
  if (owner.content_id !== contentId)
    return { ok: false, reason: "conflict", ownedBy: owner.content_id };
  return { ok: true, canonicalPath };
}

export type OrganizationLifecycleOutcome =
  | { ok: true; changed: boolean }
  | { ok: false; reason: "conflict" | "not-found" | "url-conflict" | "blocked"; message: string };

const lifecycleConflict = (): OrganizationLifecycleOutcome => ({
  ok: false,
  reason: "conflict",
  message: "Esta organização foi alterada em outro lugar. Recarregue antes de continuar.",
});

export async function publishOrganization(
  db: D1Database,
  contentId: string,
  version: number,
  actor: string,
  now: string,
): Promise<OrganizationLifecycleOutcome> {
  const draft = await getOrganizationDraft(db, contentId);
  if (!draft) return { ok: false, reason: "not-found", message: "Organização não encontrada." };
  if (draft.trashedAt !== null)
    return { ok: false, reason: "not-found", message: "Organização não encontrada." };
  if (draft.version !== version) return lifecycleConflict();
  const head = await getOrganizationPublicationHead(db, contentId);
  if (head) {
    const current = await getOrganizationRevision(db, head.revisionId);
    if (!current || current.organization.revision.identity.contentId !== contentId)
      throw new Error("Invalid Organization publication head");
    // Same metadata AND same body => truly nothing changed, no new
    // revision. Either one changing (or both) must fall through and create
    // a new immutable revision, exactly like a metadata-only change today.
    if (
      current.contentFingerprint === (await contentFingerprint(draft.metadata)) &&
      current.bodyFingerprint === (await contentFingerprint(draft.body))
    )
      return { ok: true, changed: false };
  }
  const path =
    (await getOrganizationCanonicalPath(db, contentId)) ?? `/clientes/${draft.metadata.slug}`;
  const usage = organizationLogoUsage(draft.metadata);
  if (usage) {
    const asset = await getMediaAsset(db, usage.mediaId);
    const confirmation = (await listOrganizationReviewConfirmations(db, contentId))[0];
    const fingerprints = await mediaReviewFingerprints(usage);
    if (
      !mediaAssetMatchesUsage(asset ?? undefined, usage) ||
      confirmation?.mediaId !== usage.mediaId ||
      confirmation.rightsFingerprint !== fingerprints.rights ||
      confirmation.accessibilityFingerprint !== fingerprints.accessibility ||
      !confirmation.rightsConfirmedBy ||
      !confirmation.rightsConfirmedAt ||
      !confirmation.accessibilityConfirmedBy ||
      !confirmation.accessibilityConfirmedAt
    )
      return {
        ok: false,
        reason: "blocked",
        message: "Revise o arquivo, a descrição acessível e o direito de uso do logotipo.",
      };
  }
  if (!(await organizationBodyMediaIsReady(db, draft)))
    return {
      ok: false,
      reason: "blocked",
      message:
        "Revise os arquivos, descrições acessíveis e direitos de uso das imagens do conteúdo da página.",
    };
  const reservation = await reserveOrganizationPath(db, contentId, version, path, now);
  if (reservation === "stale") return lifecycleConflict();
  if (reservation !== "ok")
    return {
      ok: false,
      reason: reservation === "invalid" ? "blocked" : "url-conflict",
      message: "O endereço desta organização é inválido ou já pertence a outro conteúdo.",
    };
  const revisionId = crypto.randomUUID();
  const revision = await buildOrganizationRevision(draft, revisionId, path, now);
  const result = await db.batch([
    db
      .prepare(
        `INSERT INTO organization_revisions
         (revision_id, content_id, organization_json, body_json, content_fingerprint,
          body_fingerprint, created_at)
         SELECT ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (
           SELECT 1 FROM organization_drafts
           WHERE content_id = ? AND version = ? AND trashed_at IS NULL
         ) AND COALESCE((SELECT revision_id FROM organization_publication_head WHERE content_id = ?), '') = ?`,
      )
      .bind(
        revisionId,
        contentId,
        JSON.stringify(revision.organization),
        JSON.stringify(revision.body),
        revision.contentFingerprint,
        revision.bodyFingerprint,
        now,
        contentId,
        version,
        contentId,
        head?.revisionId ?? "",
      ),
    db
      .prepare(
        `INSERT INTO organization_publication_head (content_id, revision_id, published_at)
         SELECT ?, ?, ? WHERE EXISTS (
           SELECT 1 FROM organization_revisions WHERE revision_id = ?
         ) ON CONFLICT(content_id) DO UPDATE SET revision_id = excluded.revision_id,
         published_at = excluded.published_at`,
      )
      .bind(contentId, revisionId, now, revisionId),
    db
      .prepare(
        `INSERT INTO organization_publication_events
         (content_id, revision_id, operation, actor, occurred_at)
         SELECT ?, ?, 'publish', ?, ? WHERE EXISTS (
           SELECT 1 FROM organization_revisions WHERE revision_id = ?
         )`,
      )
      .bind(contentId, revisionId, actor, now, revisionId),
    ...organizationSearchIndexUpsertStatements(
      db,
      {
        contentId,
        name: revision.organization.name,
        summary: revision.organization.summary,
        document: revision.body,
        updatedAt: now,
      },
      revisionId,
    ),
  ]);
  return Number(result[0]?.meta["changes"] ?? 0) === 1
    ? { ok: true, changed: true }
    : lifecycleConflict();
}

export async function withdrawOrganization(
  db: D1Database,
  contentId: string,
  version: number,
  actor: string,
  now: string,
): Promise<OrganizationLifecycleOutcome> {
  const draft = await getOrganizationDraft(db, contentId);
  if (!draft) return { ok: false, reason: "not-found", message: "Organização não encontrada." };
  if (draft.trashedAt !== null)
    return { ok: false, reason: "not-found", message: "Organização não encontrada." };
  if (draft.version !== version) return lifecycleConflict();
  const head = await getOrganizationPublicationHead(db, contentId);
  if (!head) return { ok: true, changed: false };
  const guard = `content_id = ? AND revision_id = ? AND EXISTS (
    SELECT 1 FROM organization_drafts
    WHERE content_id = ? AND version = ? AND trashed_at IS NULL
  )`;
  const result = await db.batch([
    db
      .prepare(
        `INSERT INTO organization_publication_events
         (content_id, revision_id, operation, actor, occurred_at)
         SELECT content_id, revision_id, 'withdraw', ?, ?
         FROM organization_publication_head WHERE ${guard}`,
      )
      .bind(actor, now, contentId, head.revisionId, contentId, version),
    ...organizationSearchIndexDeleteStatements(db, contentId, guard, [
      contentId,
      head.revisionId,
      contentId,
      version,
    ]),
    db
      .prepare(`DELETE FROM organization_publication_head WHERE ${guard}`)
      .bind(contentId, head.revisionId, contentId, version),
  ]);
  return Number(result[0]?.meta["changes"] ?? 0) === 1
    ? { ok: true, changed: true }
    : lifecycleConflict();
}

/** List-projection shape only — never the long-form body. Used by the
 * lightweight /clientes archive and the sitemap. See PublicOrganization
 * below for the detail-read shape that DOES carry the body. */
export type PublicOrganizationItem = {
  path: string;
  name: string;
  summary: string | null;
  sector: string | null;
  mmRelationship: NonNullable<Organization["mmRelationship"]>;
  logo: NonNullable<Organization["logo"]> | null;
  highlights: NonNullable<Organization["highlights"]> | null;
  publishedAt: string;
  updatedAt: string;
};

/** Single-Organization DETAIL read shape — the currently selected
 * PUBLISHED IMMUTABLE REVISION's own body snapshot, never the mutable
 * draft. A body-only draft save that is never published cannot change
 * this: it only reads organization_revisions (via readPublicOrganization
 * below), which a save never writes to — only publishOrganization does. */
export type PublicOrganization = PublicOrganizationItem & { body: EditorialDocument };

type PublicRow = {
  canonical_path: string;
  organization_json: string;
  published_at: string;
  event_at: string;
};
type PublicDetailRow = PublicRow & { body_json: string };

function parsePublic(row: PublicRow): PublicOrganizationItem {
  try {
    const organization = organizationSchema.parse(JSON.parse(row.organization_json));
    if (organization.publicUrl?.canonicalPath !== row.canonical_path)
      throw new Error("Organization revision URL does not match its reservation");
    return {
      path: row.canonical_path,
      name: organization.name,
      summary: organization.summary ?? null,
      sector: organization.sector ?? null,
      mmRelationship: organization.mmRelationship ?? { status: "unclassified" },
      logo: organization.logo ?? null,
      highlights: organization.highlights ?? null,
      publishedAt: row.published_at,
      updatedAt: row.event_at,
    };
  } catch (cause) {
    throw new CorruptPersistedDataError("public organization", cause);
  }
}

/** Fails closed like every other corrupt-persisted-data path in this file —
 * an active published revision whose body_json cannot be validated by the
 * same organizationBodySchema every write already went through is an
 * integrity error, never a silent fallback to the mutable draft or to an
 * empty body. */
function parsePublicDetail(row: PublicDetailRow): PublicOrganization {
  const item = parsePublic(row);
  try {
    return { ...item, body: organizationBodySchema.parse(JSON.parse(row.body_json)) };
  } catch (cause) {
    throw new CorruptPersistedDataError("public organization detail", cause);
  }
}

const publicJoin = `FROM organization_publication_head h
  JOIN organization_revisions r ON r.revision_id = h.revision_id AND r.content_id = h.content_id
  JOIN organization_canonical_urls u ON u.content_id = h.content_id AND u.is_primary = 1
  WHERE EXISTS (
    SELECT 1 FROM organization_publication_events e WHERE e.content_id = h.content_id
    AND e.revision_id = h.revision_id AND e.operation = 'publish'
  )`;
const publicEventAt = `(SELECT occurred_at FROM organization_publication_events e
   WHERE e.content_id = h.content_id ORDER BY id DESC LIMIT 1) AS event_at`;
/** List projection — never selects body_json. Used unmodified by
 * listPublicOrganizations/listAllPublicOrganizationPaths so the /clientes
 * archive and sitemap stay lightweight, per product requirement. */
const publicSelection = `SELECT u.canonical_path, r.organization_json, h.published_at,
  ${publicEventAt} ${publicJoin}`;
/** Detail-specific projection — the only query in this file that selects
 * body_json. Shares the identical JOIN/WHERE as publicSelection above
 * (never a hand-duplicated copy), only the SELECT list differs. */
const publicDetailSelection = `SELECT u.canonical_path, r.organization_json, r.body_json,
  h.published_at, ${publicEventAt} ${publicJoin}`;

async function assertPublicOrganizationIntegrity(db: D1Database) {
  const corrupt = await db
    .prepare(
      `SELECT h.content_id FROM organization_publication_head h
       LEFT JOIN organization_revisions r
         ON r.revision_id = h.revision_id AND r.content_id = h.content_id
       LEFT JOIN organization_canonical_urls u
         ON u.content_id = h.content_id AND u.is_primary = 1
       WHERE r.revision_id IS NULL OR u.canonical_path IS NULL OR NOT EXISTS (
         SELECT 1 FROM organization_publication_events e
         WHERE e.content_id = h.content_id AND e.revision_id = h.revision_id
           AND e.operation = 'publish'
       ) LIMIT 1`,
    )
    .first<{ content_id: string }>();
  if (corrupt)
    throw new CorruptPersistedDataError(
      "active public organization",
      new Error("Publication head is missing its immutable revision, URL, or publication evidence"),
    );
}

/** Bounded `content_id IN (...)` hydration for scoped public search (see
 * search.ts): the search index/FTS query already did the expensive
 * filtering/ranking over the full Organization set and returns a small,
 * already-ranked list of ids — this fetches their real, integrity-checked
 * public projection so rendering never trusts a second, duplicated copy of
 * that data. No separate LIMIT: the result is naturally bounded by `ids`'
 * own (already-capped) size. Returns `{contentId, item}` pairs rather than
 * a bare item list — PublicOrganizationItem itself carries no id, and the
 * caller needs it to re-associate each item with the search ranking it
 * came from. May return fewer entries than `ids` if an id was withdrawn
 * between the search query and this read. */
export async function getPublicOrganizationsByIds(
  db: D1Database,
  ids: readonly string[],
): Promise<{ contentId: string; item: PublicOrganizationItem }[]> {
  if (!ids.length) return [];
  await assertPublicOrganizationIntegrity(db);
  const placeholders = ids.map(() => "?").join(", ");
  const rows = await db
    .prepare(
      `SELECT h.content_id, u.canonical_path, r.organization_json, h.published_at, ${publicEventAt}
       ${publicJoin} AND h.content_id IN (${placeholders})`,
    )
    .bind(...ids)
    .all<PublicRow & { content_id: string }>();
  if (!rows.success) throw new Error("Unable to resolve public Organizations");
  return rows.results.map((row) => ({ contentId: row.content_id, item: parsePublic(row) }));
}

export async function listPublicOrganizations(db: D1Database) {
  await assertPublicOrganizationIntegrity(db);
  const rows = await db
    .prepare(
      `${publicSelection} ORDER BY
       CASE json_extract(r.organization_json, '$.mmRelationship.status')
         WHEN 'current' THEN 0 WHEN 'historical' THEN 1 ELSE 2 END,
       json_extract(r.organization_json, '$.name') COLLATE NOCASE ASC,
       h.content_id ASC LIMIT ?`,
    )
    .bind(PUBLIC_ORGANIZATION_LIST_LIMIT)
    .all<PublicRow>();
  if (!rows.success) throw new Error("Unable to list public Organizations");
  return rows.results.map(parsePublic);
}

/** Sitemap-only projection: every currently public Organization canonical
 * path, with NO archive/UI page-size limit (unlike listPublicOrganizations's
 * PUBLIC_ORGANIZATION_LIST_LIMIT above, which exists for the browsable
 * /clientes archive, not for search-engine completeness). Wraps the exact
 * same `publicSelection`/`assertPublicOrganizationIntegrity` query every
 * other public Organization read already uses — never a hand-duplicated
 * copy of its JOIN/WHERE — and re-projects only the path column it already
 * selects first; no organization JSON is parsed here. */
export async function listAllPublicOrganizationPaths(db: D1Database): Promise<string[]> {
  await assertPublicOrganizationIntegrity(db);
  const rows = await db
    .prepare(`SELECT canonical_path FROM (${publicSelection}) ORDER BY canonical_path ASC`)
    .all<{ canonical_path: string }>();
  if (!rows.success) throw new Error("Public Organization sitemap projection unavailable");
  return rows.results.map((row) => row.canonical_path);
}

export async function readPublicOrganization(db: D1Database, path: string) {
  if (!/^\/clientes\/[a-z0-9]+(?:-[a-z0-9]+)*\/?$/.test(path)) return null;
  await assertPublicOrganizationIntegrity(db);
  const normalized = path.endsWith("/") ? path.slice(0, -1) : path;
  const row = await db
    .prepare(`${publicDetailSelection} AND u.canonical_path = ? LIMIT 1`)
    .bind(normalized)
    .first<PublicDetailRow>();
  if (row) return parsePublicDetail(row);
  const reserved = await db
    .prepare(
      `SELECT u.content_id, h.content_id AS active_content_id
       FROM organization_canonical_urls u
       LEFT JOIN organization_publication_head h ON h.content_id = u.content_id
       WHERE u.canonical_path = ? AND u.is_primary = 1 LIMIT 1`,
    )
    .bind(normalized)
    .first<{ content_id: string; active_content_id: string | null }>();
  if (reserved?.active_content_id)
    throw new CorruptPersistedDataError(
      "active public organization",
      new Error("Reserved active Organization could not be reconstructed"),
    );
  return null;
}

export type OrganizationAdminItem = {
  id: string;
  name: string;
  summary: string;
  situation: "draft" | "published" | "changes" | "withdrawn";
  lastActivity: string;
};

/** `published` vs `changes` compares BOTH the metadata and body fingerprint
 * of the currently selected publication revision against the current
 * draft's own metadata/body — same metadata AND same body is required for
 * `published`; either differing (or both) is `changes`. A NULL
 * `body_fingerprint` (a revision created before migration 0010) is
 * interpreted as the canonical empty body's fingerprint, never as
 * "always changed" — see emptyOrganizationBodyFingerprint(). No extra
 * per-row query: everything needed is already in the one joined SELECT. */
export async function organizationSituation(row: {
  revision_id: string | null;
  content_fingerprint: string | null;
  body_fingerprint: string | null;
  last_operation: "publish" | "withdraw" | null;
  metadata: OrganizationDraftMetadata;
  body: EditorialDocument;
}): Promise<OrganizationAdminItem["situation"]> {
  if (!row.revision_id) return row.last_operation === "withdraw" ? "withdrawn" : "draft";
  const metadataMatches = row.content_fingerprint === (await contentFingerprint(row.metadata));
  const publishedBodyFingerprint =
    row.body_fingerprint ?? (await emptyOrganizationBodyFingerprint());
  const bodyMatches = publishedBodyFingerprint === (await contentFingerprint(row.body));
  return metadataMatches && bodyMatches ? "published" : "changes";
}

export async function listAdminOrganizations(db: D1Database) {
  const rows = await db
    .prepare(
      `SELECT d.content_id, d.metadata_json, d.body_json, d.updated_at, h.revision_id,
       r.content_fingerprint, r.body_fingerprint,
       (SELECT operation FROM organization_publication_events e
        WHERE e.content_id = d.content_id ORDER BY id DESC LIMIT 1) AS last_operation,
       (SELECT occurred_at FROM organization_publication_events e
        WHERE e.content_id = d.content_id ORDER BY id DESC LIMIT 1) AS event_at,
       COUNT(*) OVER() AS total
       FROM organization_drafts d
       LEFT JOIN organization_publication_head h ON h.content_id = d.content_id
       LEFT JOIN organization_revisions r ON r.revision_id = h.revision_id
       WHERE d.trashed_at IS NULL
       ORDER BY MAX(d.updated_at, COALESCE(event_at, '')) DESC, d.content_id ASC LIMIT ?`,
    )
    .bind(ORGANIZATION_LIST_LIMIT)
    .all<{
      content_id: string;
      metadata_json: string;
      body_json: string;
      updated_at: string;
      revision_id: string | null;
      content_fingerprint: string | null;
      body_fingerprint: string | null;
      last_operation: "publish" | "withdraw" | null;
      event_at: string | null;
      total: number;
    }>();
  const items = await Promise.all(
    rows.results.map(async (row) => {
      const metadata = organizationDraftMetadataSchema.parse(JSON.parse(row.metadata_json));
      const body = organizationBodySchema.parse(JSON.parse(row.body_json));
      const situation = await organizationSituation({ ...row, metadata, body });
      return {
        id: row.content_id,
        name: metadata.name,
        summary: metadata.summary ?? "",
        situation,
        lastActivity: row.event_at && row.event_at > row.updated_at ? row.event_at : row.updated_at,
      } satisfies OrganizationAdminItem;
    }),
  );
  return { items, total: rows.results[0]?.total ?? 0, limit: ORGANIZATION_LIST_LIMIT };
}
