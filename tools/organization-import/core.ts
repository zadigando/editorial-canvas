/**
 * PHASE 2A ORGANIZATION IMPORT — server-side core, run ONLY inside the
 * temporary Worker (worker.ts) or tests against a local Miniflare D1/R2.
 *
 * READS: every request takes ONE fresh live snapshot — a single D1 `batch`
 * of 8 read-only SELECTs (one consistent transaction; no per-Organization
 * N+1), validated through the canonical draft/revision schemas — and reuses
 * it for the whole request. Nothing is cached across requests.
 *
 * WRITES go exclusively through canonical application paths:
 *   - services.organizations.drafts.create — the same persistence call and
 *     the same unclassified name+slug shell the Organization Admin `create`
 *     makes; the ONLY difference is a deterministic content ID
 *     (importContentId), which is what lets an interrupted create be proven
 *     to be this importer's own and resumed, never a look-alike human draft;
 *   - createOrganizationAdminOperations().save — the exact Admin save
 *     (validation, optimistic concurrency, genuine-asset checks, media
 *     review writes), with the one-shot actor injected;
 *   - createUploadMediaHandler() — the exact native media upload handler.
 * There is no INSERT/UPDATE SQL here and no publication call of any kind —
 * Phase 2A ends with verified drafts.
 *
 * No module-level mutable state: every request builds its own context.
 */
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";
import type { R2Bucket, R2Object } from "../../src/server/editorial/db/r2-types.ts";
import type { EditorialActor } from "../../src/server/editorial/auth/index.ts";
import {
  createEditorialServices,
  type EditorialServices,
} from "../../src/server/editorial/runtime/services.ts";
import { runWithEditorialRuntimeEnv } from "../../src/server/editorial/runtime/request-context.ts";
import { createOrganizationAdminOperations } from "../../src/server/editorial/admin/organization-operations.ts";
import { createUploadMediaHandler } from "../../src/server/editorial/admin/media-upload.ts";
import {
  mediaAssetMatchesUsage,
  mediaReviewFingerprints,
} from "../../src/server/editorial/media-review.ts";
import { mediaObjectKey } from "../../src/server/editorial/media/identity.ts";
import type { SupportedImageMimeType } from "../../src/server/editorial/media/sniff.ts";
import type { MediaAssetRow } from "../../src/server/editorial/persistence/media-assets.ts";
import {
  ORGANIZATION_LOGO_TARGET,
  organizationReviewWrites,
  proposedOrganizationSlug,
  type OrganizationPublicationEvent,
  type OrganizationPublicationHead,
  type OrganizationReviewConfirmation,
} from "../../src/server/editorial/persistence/organizations.ts";
import {
  organizationDraftRowSchema,
  type OrganizationDraftMetadata,
  type OrganizationDraftRow,
} from "../../src/server/editorial/validation/organization.ts";
import type { Organization } from "../../src/content/domain/archive.ts";
import { organizationSchema } from "../../src/content/validation/archive.ts";
import {
  CANONICAL_EMPTY_ORGANIZATION_BODY,
  emptyOrganizationBodyFingerprint,
} from "../../src/content/validation/organization-body.ts";
import { canonicalContentJson, contentFingerprint } from "../../src/content/fingerprint.ts";
import {
  BASELINE_ORGANIZATION_NAMES,
  CREATE_ROWS,
  FPT_UPDATE_RULE,
  LOCKED_CURRENT_NAMES,
  MANIFEST_PHASE,
  computeManifestSha256,
  mediaIdForRow,
  nameKey,
  type CreateRow,
} from "./manifest.ts";
import {
  baselineFingerprint,
  verifyLogoBytes,
  type BaselineSnapshotItem,
  type InspectionReport,
  type LedgerEntry,
  type PlanLine,
} from "./protocol.ts";

/** Audit identity written into media `uploaded_by` and logo review
 * `*_confirmed_by` — distinguishable from every Cloudflare Access editor. */
export const IMPORT_ACTOR_ID = "organization-import:phase-2a-one-shot";

export type ImportRuntime = {
  db: D1Database;
  bucket: R2Bucket;
  now?: () => string;
};

type Context = {
  services: EditorialServices;
  admin: ReturnType<typeof createOrganizationAdminOperations>;
  actor: EditorialActor;
  runtimeEnv: { EDITORIAL_DB: D1Database; EDITORIAL_MEDIA: R2Bucket };
  bucket: R2Bucket;
  db: D1Database;
  now: () => string;
};

function importActor(): EditorialActor {
  return Object.freeze({
    id: IMPORT_ACTOR_ID,
    issuer: "organization-import-once",
    subject: "phase-2a",
    email: "organization-import@local.invalid",
  }) as unknown as EditorialActor;
}

function buildContext(runtime: ImportRuntime): Context {
  const services = createEditorialServices(runtime.db);
  const actor = importActor();
  return {
    services,
    actor,
    admin: createOrganizationAdminOperations(async () => ({ actor, services })),
    runtimeEnv: { EDITORIAL_DB: runtime.db, EDITORIAL_MEDIA: runtime.bucket },
    bucket: runtime.bucket,
    db: runtime.db,
    now: runtime.now ?? (() => new Date().toISOString()),
  };
}

/** Deterministic content ID for a CREATE row — the importer's ownership
 * proof. A draft the Admin created by hand always has a random UUID and can
 * therefore never be mistaken for (or adopted as) an importer draft. */
export async function importContentId(row: CreateRow): Promise<string> {
  const digest = await contentFingerprint({
    phase: MANIFEST_PHASE,
    sourceBrandId: row.sourceBrandId,
  });
  return `org-import-2a-${digest.slice(0, 32)}`;
}

// ---------------------------------------------------------------------------
// One consistent live snapshot per request (read-only)
// ---------------------------------------------------------------------------

type LiveOrganization = {
  contentId: string;
  /** null when the draft row is missing or failed canonical validation. */
  draft: OrganizationDraftRow | null;
  head: OrganizationPublicationHead | null;
  events: OrganizationPublicationEvent[];
  canonicalPath: string | null;
  /** Every canonical/alias URL row owned by this Organization. */
  urls: string[];
  reviews: OrganizationReviewConfirmation[];
};

type PublishedRevision = {
  organization: Organization;
  contentFingerprint: string;
  bodyFingerprint: string;
};

type Snapshot = {
  orgs: LiveOrganization[];
  urlOwners: Map<string, string>;
  /** Published head revision by content ID. */
  revisions: Map<string, PublishedRevision>;
  /** The 21 manifest media assets that exist, by media ID. */
  assets: Map<string, MediaAssetRow>;
  problems: string[];
};

/** Statements in the snapshot batch — exported so tests can pin the budget. */
export const SNAPSHOT_STATEMENTS = 8;

async function readSnapshot(ctx: Context): Promise<Snapshot> {
  const db = ctx.db;
  const mediaIds = CREATE_ROWS.map(mediaIdForRow);
  const results = await db.batch([
    db.prepare("SELECT content_id FROM organizations ORDER BY content_id ASC"),
    db.prepare(
      `SELECT content_id, version, metadata_json, body_json, created_at, updated_at,
       trashed_at, trashed_by FROM organization_drafts ORDER BY content_id ASC`,
    ),
    db.prepare("SELECT content_id, revision_id, published_at FROM organization_publication_head"),
    db.prepare(
      `SELECT id, content_id, revision_id, operation, actor, occurred_at
       FROM organization_publication_events ORDER BY id ASC`,
    ),
    db.prepare(
      `SELECT canonical_path, content_id, is_primary FROM organization_canonical_urls
       ORDER BY canonical_path ASC`,
    ),
    db.prepare(
      `SELECT content_id, target, media_id, rights_fingerprint, rights_confirmed_by,
       rights_confirmed_at, accessibility_fingerprint, accessibility_confirmed_by,
       accessibility_confirmed_at FROM organization_media_review_confirmations
       ORDER BY content_id ASC, target ASC`,
    ),
    db.prepare(
      `SELECT h.content_id, r.organization_json, r.content_fingerprint, r.body_fingerprint
       FROM organization_publication_head h
       JOIN organization_revisions r ON r.revision_id = h.revision_id`,
    ),
    db
      .prepare(
        `SELECT media_id, object_key, content_hash, mime_type, byte_size, width, height,
         uploaded_by, created_at FROM media_assets
         WHERE media_id IN (${mediaIds.map(() => "?").join(", ")})`,
      )
      .bind(...mediaIds),
  ]);
  if (results.length !== SNAPSHOT_STATEMENTS || results.some((result) => !result.success))
    throw new Error("Live snapshot read failed");
  const rows = <T>(index: number) => results[index]!.results as unknown as T[];
  const problems: string[] = [];

  const drafts = new Map<string, OrganizationDraftRow>();
  for (const row of rows<{
    content_id: string;
    version: number;
    metadata_json: string;
    body_json: string;
    created_at: string;
    updated_at: string;
    trashed_at: string | null;
    trashed_by: string | null;
  }>(1)) {
    try {
      drafts.set(
        row.content_id,
        organizationDraftRowSchema.parse({
          contentId: row.content_id,
          version: row.version,
          metadata: JSON.parse(row.metadata_json),
          body: JSON.parse(row.body_json),
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          trashedAt: row.trashed_at,
          trashedBy: row.trashed_by,
        }),
      );
    } catch {
      problems.push(`Organization ${row.content_id} draft failed canonical validation.`);
    }
  }

  const heads = new Map(
    rows<{ content_id: string; revision_id: string; published_at: string }>(2).map((row) => [
      row.content_id,
      { contentId: row.content_id, revisionId: row.revision_id, publishedAt: row.published_at },
    ]),
  );
  const events = new Map<string, OrganizationPublicationEvent[]>();
  for (const row of rows<{
    id: number;
    content_id: string;
    revision_id: string;
    operation: "publish" | "withdraw";
    actor: string;
    occurred_at: string;
  }>(3))
    events.set(row.content_id, [
      ...(events.get(row.content_id) ?? []),
      {
        sequence: row.id,
        contentId: row.content_id,
        revisionId: row.revision_id,
        operation: row.operation,
        actor: row.actor,
        occurredAt: row.occurred_at,
      },
    ]);
  const urlOwners = new Map<string, string>();
  const urls = new Map<string, string[]>();
  const primary = new Map<string, string>();
  for (const row of rows<{ canonical_path: string; content_id: string; is_primary: number }>(4)) {
    urlOwners.set(row.canonical_path, row.content_id);
    urls.set(row.content_id, [...(urls.get(row.content_id) ?? []), row.canonical_path]);
    if (row.is_primary === 1) primary.set(row.content_id, row.canonical_path);
  }
  const reviews = new Map<string, OrganizationReviewConfirmation[]>();
  for (const row of rows<{
    content_id: string;
    target: string;
    media_id: string;
    rights_fingerprint: string | null;
    rights_confirmed_by: string | null;
    rights_confirmed_at: string | null;
    accessibility_fingerprint: string | null;
    accessibility_confirmed_by: string | null;
    accessibility_confirmed_at: string | null;
  }>(5))
    reviews.set(row.content_id, [
      ...(reviews.get(row.content_id) ?? []),
      {
        contentId: row.content_id,
        target: row.target,
        mediaId: row.media_id,
        rightsFingerprint: row.rights_fingerprint,
        rightsConfirmedBy: row.rights_confirmed_by,
        rightsConfirmedAt: row.rights_confirmed_at,
        accessibilityFingerprint: row.accessibility_fingerprint,
        accessibilityConfirmedBy: row.accessibility_confirmed_by,
        accessibilityConfirmedAt: row.accessibility_confirmed_at,
      },
    ]);
  const revisions = new Map<string, PublishedRevision>();
  for (const row of rows<{
    content_id: string;
    organization_json: string;
    content_fingerprint: string;
    body_fingerprint: string | null;
  }>(6)) {
    try {
      revisions.set(row.content_id, {
        organization: organizationSchema.parse(JSON.parse(row.organization_json)),
        contentFingerprint: row.content_fingerprint,
        bodyFingerprint: row.body_fingerprint ?? (await emptyOrganizationBodyFingerprint()),
      });
    } catch {
      problems.push(
        `Organization ${row.content_id} published revision failed canonical validation.`,
      );
    }
  }
  const assets = new Map<string, MediaAssetRow>();
  for (const row of rows<{
    media_id: string;
    object_key: string;
    content_hash: string;
    mime_type: string;
    byte_size: number;
    width: number;
    height: number;
    uploaded_by: string;
    created_at: string;
  }>(7))
    assets.set(row.media_id, {
      mediaId: row.media_id,
      objectKey: row.object_key,
      contentHash: row.content_hash,
      mimeType: row.mime_type as SupportedImageMimeType,
      byteSize: row.byte_size,
      width: row.width,
      height: row.height,
      uploadedBy: row.uploaded_by,
      createdAt: row.created_at,
    });

  const orgs = rows<{ content_id: string }>(0).map(({ content_id: contentId }) => ({
    contentId,
    draft: drafts.get(contentId) ?? null,
    head: heads.get(contentId) ?? null,
    events: events.get(contentId) ?? [],
    canonicalPath: primary.get(contentId) ?? null,
    urls: urls.get(contentId) ?? [],
    reviews: reviews.get(contentId) ?? [],
  }));
  return { orgs, urlOwners, revisions, assets, problems };
}

const same = (a: unknown, b: unknown) => canonicalContentJson(a) === canonicalContentJson(b);

// ---------------------------------------------------------------------------
// Expected shapes
// ---------------------------------------------------------------------------

export function expectedCreateMetadata(row: CreateRow): OrganizationDraftMetadata {
  return {
    name: row.name,
    summary: row.summary,
    sector: row.sector,
    slug: row.slug,
    mmRelationship: { status: "historical", source: { system: "native" } },
    logo: {
      mediaId: mediaIdForRow(row),
      alt: row.logo.alt,
      sourceDimensions: { width: row.logo.width, height: row.logo.height },
    },
  };
}

/** Exactly what the canonical create leaves before the importer's first
 * save: the Admin `create` shape (name + name-derived slug, unclassified). */
export function expectedShellMetadata(row: CreateRow): OrganizationDraftMetadata {
  return {
    name: row.name,
    slug: proposedOrganizationSlug(row.name),
    mmRelationship: { status: "unclassified" },
  };
}

function logoUsage(row: CreateRow) {
  return {
    target: ORGANIZATION_LOGO_TARGET,
    mediaId: mediaIdForRow(row),
    alt: row.logo.alt,
    sourceDimensions: { width: row.logo.width, height: row.logo.height },
  };
}

export function draftFingerprint(draft: Pick<OrganizationDraftRow, "metadata" | "body">) {
  return contentFingerprint({ metadata: draft.metadata, body: draft.body });
}

function metadataDiff(actual: OrganizationDraftMetadata, expected: OrganizationDraftMetadata) {
  const keys = [...new Set([...Object.keys(actual), ...Object.keys(expected)])].sort();
  return keys.filter(
    (key) =>
      !same(
        (actual as Record<string, unknown>)[key] ?? null,
        (expected as Record<string, unknown>)[key] ?? null,
      ),
  );
}

function publicationProblems(org: LiveOrganization): string[] {
  const problems: string[] = [];
  if (org.head) problems.push("has a publication head");
  if (org.events.length) problems.push("has publication events");
  if (org.urls.length) problems.push("owns a canonical/alias URL");
  return problems;
}

/** Every reason `org` is NOT exactly this row's fully-applied importer draft. */
async function exactDraftProblems(
  row: CreateRow,
  expectedId: string,
  org: LiveOrganization,
  asset: MediaAssetRow | undefined,
): Promise<string[]> {
  const draft = org.draft;
  if (!draft) return ["has no valid draft row"];
  const problems: string[] = [];
  if (org.contentId !== expectedId) problems.push("was not created by this importer (content ID)");
  if (draft.trashedAt !== null || draft.trashedBy !== null) problems.push("is in Trash");
  const diff = metadataDiff(draft.metadata, expectedCreateMetadata(row));
  if (diff.length) problems.push(`metadata differs in: ${diff.join(", ")}`);
  if (!same(draft.body, CANONICAL_EMPTY_ORGANIZATION_BODY))
    problems.push("body is not the canonical empty body");
  problems.push(...publicationProblems(org));
  const usage = logoUsage(row);
  if (!mediaAssetMatchesUsage(asset, usage))
    problems.push("logo media asset is missing or does not match the approved asset");
  const fingerprints = await mediaReviewFingerprints(usage);
  const review = org.reviews.length === 1 ? org.reviews[0] : undefined;
  if (
    !review ||
    review.target !== ORGANIZATION_LOGO_TARGET ||
    review.mediaId !== usage.mediaId ||
    review.rightsFingerprint !== fingerprints.rights ||
    review.accessibilityFingerprint !== fingerprints.accessibility ||
    review.rightsConfirmedBy !== IMPORT_ACTOR_ID ||
    review.accessibilityConfirmedBy !== IMPORT_ACTOR_ID ||
    !review.rightsConfirmedAt ||
    !review.accessibilityConfirmedAt
  )
    problems.push("logo rights/accessibility review is not the importer's confirmed review");
  return problems;
}

/**
 * RESUME_CREATED acceptance contract — ALL must hold, else fail closed:
 * the deterministic importer content ID; version 1; created_at == updated_at
 * (never saved); not trashed; metadata EXACTLY {name, name-derived slug,
 * unclassified} (so no summary, sector, logo, highlights or period); the
 * canonical empty body; no logo review rows; no publication head or events;
 * no canonical/alias URL owned. (URL paths owned by OTHER content are a
 * separate global blocker in inspect().)
 */
export function resumableShellProblems(
  row: CreateRow,
  expectedId: string,
  org: LiveOrganization,
): string[] {
  const draft = org.draft;
  if (!draft) return ["has no valid draft row"];
  const problems: string[] = [];
  if (org.contentId !== expectedId) problems.push("content ID is not the importer's");
  if (draft.version !== 1) problems.push(`version is ${draft.version}, not 1`);
  if (draft.createdAt !== draft.updatedAt) problems.push("has been saved since creation");
  if (draft.trashedAt !== null || draft.trashedBy !== null) problems.push("is in Trash");
  const diff = metadataDiff(draft.metadata, expectedShellMetadata(row));
  if (diff.length) problems.push(`shell metadata differs in: ${diff.join(", ")}`);
  if (!same(draft.body, CANONICAL_EMPTY_ORGANIZATION_BODY))
    problems.push("body is not the canonical empty body");
  if (org.reviews.length) problems.push("has logo review rows");
  problems.push(...publicationProblems(org));
  return problems;
}

// ---------------------------------------------------------------------------
// Baseline snapshots
// ---------------------------------------------------------------------------

function withoutSector(metadata: OrganizationDraftMetadata) {
  const { sector: _ignored, ...rest } = metadata;
  return rest;
}

async function baselineSnapshot(
  name: string,
  org: LiveOrganization,
): Promise<BaselineSnapshotItem> {
  const draft = org.draft!;
  const isFpt = name === FPT_UPDATE_RULE.name;
  return {
    name,
    contentId: org.contentId,
    slug: draft.metadata.slug,
    relationshipStatus: draft.metadata.mmRelationship.status,
    version: isFpt ? null : draft.version,
    metadataFingerprint: await contentFingerprint(
      isFpt ? withoutSector(draft.metadata) : draft.metadata,
    ),
    bodyFingerprint: await contentFingerprint(draft.body),
    reviewsFingerprint: await contentFingerprint(org.reviews),
    canonicalPath: org.canonicalPath,
    publicationRevisionId: org.head?.revisionId ?? null,
    publishedAt: org.head?.publishedAt ?? null,
    eventsFingerprint: await contentFingerprint(org.events),
  };
}

// ---------------------------------------------------------------------------
// Inspection (read-only) — the single source of truth for preflight,
// every apply-one, and postflight.
// ---------------------------------------------------------------------------

type RowState =
  | { kind: "absent" }
  | { kind: "shell"; org: LiveOrganization }
  | { kind: "exact"; org: LiveOrganization };

type FptSaveInput = {
  id: string;
  expectedVersion: number;
  name: string;
  summary: string;
  sector: string;
  slug: string;
  relationshipStatus: "historical";
  periodStart: string;
  periodEnd: string;
  logo: OrganizationDraftMetadata["logo"] | null;
  logoReview: { mediaId: string; rightsConfirmed: boolean; accessibilityConfirmed: boolean } | null;
  highlights: NonNullable<OrganizationDraftMetadata["highlights"]>;
};

type FptState =
  | { kind: "needs-update"; org: LiveOrganization; saveInput: FptSaveInput | null }
  | { kind: "applied"; org: LiveOrganization };

type Inspection = {
  report: InspectionReport;
  snapshot: Snapshot;
  ids: Map<string, string>;
  rows: Map<string, RowState>;
  /** R2 head results for the rows inspected in R2 (see InspectOptions.r2). */
  objects: Map<string, R2Object | null>;
  fpt: FptState | null;
};

type InspectOptions = {
  /** Which CREATE rows get an R2 object check: all (preflight/postflight),
   * one sourceBrandId (the apply-one target), or none (FPT apply-one). */
  r2: "all" | "none" | { only: string };
  /** Plan FPT's canonical save (needs a canonical Admin `open`). */
  planFpt: boolean;
};

/** Builds FPT's canonical Admin save input from its live draft and proves,
 * BEFORE any write, that the canonical save path would change exactly one
 * thing — the sector — and nothing else (relationship provenance, highlight
 * alt normalization, logo, and the logo review rows all round-trip). */
async function planFptSave(
  ctx: Context,
  org: LiveOrganization,
): Promise<{ ok: true; input: FptSaveInput } | { ok: false; reason: string }> {
  const draft = org.draft!;
  const metadata = draft.metadata;
  const relationship = metadata.mmRelationship;
  if (relationship.status !== "historical")
    return { ok: false, reason: "FPT Industrial is not historical." };
  if (!same(relationship.source, { system: "native" }))
    return {
      ok: false,
      reason:
        "FPT Industrial's relationship provenance is not native; the canonical save path would rewrite it — human review required.",
    };
  const highlights = metadata.highlights ?? [];
  if (highlights.some((item) => item.thumbnail.alt !== item.title.trim()))
    return {
      ok: false,
      reason:
        "FPT Industrial has highlight thumbnail alt text the canonical save path would normalize — human review required.",
    };
  const opened = await ctx.admin.open({ id: org.contentId });
  if (!opened.ok)
    return { ok: false, reason: `Unable to open FPT Industrial: ${opened.error.message}` };
  if (opened.data.version !== draft.version)
    return { ok: false, reason: "FPT Industrial changed while being inspected." };
  const input: FptSaveInput = {
    id: org.contentId,
    expectedVersion: draft.version,
    name: metadata.name,
    summary: metadata.summary ?? "",
    sector: FPT_UPDATE_RULE.targetSector,
    slug: metadata.slug,
    relationshipStatus: "historical",
    periodStart: relationship.period?.start ?? "",
    periodEnd: relationship.period?.end ?? "",
    logo: metadata.logo ?? null,
    logoReview: opened.data.logoReview,
    highlights,
  };
  const predicted = { ...metadata, sector: FPT_UPDATE_RULE.targetSector };
  const predictedReviews = await organizationReviewWrites(
    predicted,
    input.logoReview,
    org.reviews,
    IMPORT_ACTOR_ID,
    ctx.now(),
  );
  const currentReviews = org.reviews.map(({ contentId: _id, ...rest }) => rest);
  if (!same(predictedReviews, currentReviews))
    return {
      ok: false,
      reason:
        "FPT Industrial's logo review would not round-trip unchanged through the canonical save path — human review required.",
    };
  return { ok: true, input };
}

async function inspect(ctx: Context, options: InspectOptions): Promise<Inspection> {
  const manifestSha256 = await computeManifestSha256();
  const snapshot = await readSnapshot(ctx);
  const blockers: string[] = [...snapshot.problems];
  const plan: PlanLine[] = [];

  const ids = new Map<string, string>();
  for (const row of CREATE_ROWS) ids.set(row.sourceBrandId, await importContentId(row));

  const live: LiveOrganization[] = [];
  for (const org of snapshot.orgs) {
    if (!org.draft) {
      if (!snapshot.problems.some((problem) => problem.includes(org.contentId)))
        blockers.push(`Organization ${org.contentId} has no draft row.`);
    } else if (org.draft.trashedAt !== null)
      blockers.push(`Organization "${org.draft.metadata.name}" (${org.contentId}) is in Trash.`);
    else live.push(org);
  }

  const byName = new Map<string, LiveOrganization[]>();
  const bySlug = new Map<string, LiveOrganization[]>();
  for (const org of live) {
    const key = nameKey(org.draft!.metadata.name);
    byName.set(key, [...(byName.get(key) ?? []), org]);
    bySlug.set(org.draft!.metadata.slug, [...(bySlug.get(org.draft!.metadata.slug) ?? []), org]);
  }
  for (const [key, list] of byName)
    if (list.length > 1)
      blockers.push(`Duplicate Organization name "${key}" (${list.length} records).`);
  for (const [slug, list] of bySlug)
    if (list.length > 1)
      blockers.push(`Duplicate Organization slug "${slug}" (${list.length} records).`);

  // --- Baseline -----------------------------------------------------------
  const baseline = new Map<string, LiveOrganization>();
  const claimed = new Set<string>();
  for (const name of BASELINE_ORGANIZATION_NAMES) {
    const matches = byName.get(nameKey(name)) ?? [];
    if (matches.length !== 1) {
      blockers.push(
        `Baseline Organization "${name}" must exist exactly once (found ${matches.length}).`,
      );
      continue;
    }
    const org = matches[0]!;
    baseline.set(name, org);
    claimed.add(org.contentId);
    for (const row of CREATE_ROWS)
      if (row.slug === org.draft!.metadata.slug || nameKey(row.name) === nameKey(name))
        blockers.push(
          `Baseline Organization "${name}" collides with CREATE row ${row.sourceBrandId}.`,
        );
    // Server-side, file-independent invariant: every baseline Organization
    // is published and its draft is exactly its published revision (FPT:
    // modulo only the sector this import may set).
    const revision = snapshot.revisions.get(org.contentId);
    if (!org.head || !revision) {
      blockers.push(`Baseline Organization "${name}" is not published.`);
      continue;
    }
    const draft = org.draft!;
    const metadataMatches =
      revision.contentFingerprint === (await contentFingerprint(draft.metadata)) ||
      (name === FPT_UPDATE_RULE.name &&
        revision.contentFingerprint === (await contentFingerprint(withoutSector(draft.metadata))));
    if (!metadataMatches || revision.bodyFingerprint !== (await contentFingerprint(draft.body)))
      blockers.push(
        `Baseline Organization "${name}" has draft changes that differ from its published revision.`,
      );
  }

  for (const name of LOCKED_CURRENT_NAMES) {
    const org = baseline.get(name);
    if (!org) continue;
    if (org.draft!.metadata.mmRelationship.status !== "current")
      blockers.push(`Locked client "${name}" draft is not current.`);
    if (snapshot.revisions.get(org.contentId)?.organization.mmRelationship?.status !== "current")
      blockers.push(`Locked client "${name}" published revision is not current.`);
  }

  // --- FPT Industrial -----------------------------------------------------
  let fpt: FptState | null = null;
  const fptOrg = baseline.get(FPT_UPDATE_RULE.name);
  if (fptOrg) {
    const metadata = fptOrg.draft!.metadata;
    if (metadata.slug !== FPT_UPDATE_RULE.slug)
      blockers.push(
        `FPT Industrial slug is "${metadata.slug}", expected "${FPT_UPDATE_RULE.slug}".`,
      );
    else if (metadata.mmRelationship.status !== FPT_UPDATE_RULE.requiredRelationshipStatus)
      blockers.push(
        `FPT Industrial relationship is "${metadata.mmRelationship.status}", expected historical.`,
      );
    else if (metadata.sector === FPT_UPDATE_RULE.targetSector) {
      fpt = { kind: "applied", org: fptOrg };
      plan.push({
        action: "ALREADY_APPLIED",
        name: FPT_UPDATE_RULE.name,
        contentId: fptOrg.contentId,
        detail: `sector already "${FPT_UPDATE_RULE.targetSector}"`,
      });
    } else if (metadata.sector === undefined) {
      let saveInput: FptSaveInput | null = null;
      if (options.planFpt) {
        const planned = await planFptSave(ctx, fptOrg);
        if (!planned.ok) blockers.push(planned.reason);
        else saveInput = planned.input;
      }
      fpt = { kind: "needs-update", org: fptOrg, saveInput };
      plan.push({
        action: "UPDATE_EXISTING",
        name: FPT_UPDATE_RULE.name,
        contentId: fptOrg.contentId,
        detail: `sector "" -> "${FPT_UPDATE_RULE.targetSector}" (version ${fptOrg.draft!.version})`,
      });
    } else
      blockers.push(
        `FPT Industrial already has a different sector ("${metadata.sector}") — human review required.`,
      );
  }

  for (const name of BASELINE_ORGANIZATION_NAMES) {
    const org = baseline.get(name);
    if (!org || name === FPT_UPDATE_RULE.name) continue;
    plan.push({
      action: "NO_OP_BASELINE",
      name,
      contentId: org.contentId,
      detail: org.draft!.metadata.mmRelationship.status,
    });
  }

  // --- Everything else must be exactly one CREATE row's draft -------------
  const assigned = new Map<string, LiveOrganization>();
  for (const org of live) {
    if (claimed.has(org.contentId)) continue;
    const metadata = org.draft!.metadata;
    const candidates = CREATE_ROWS.filter(
      (row) =>
        nameKey(row.name) === nameKey(metadata.name) ||
        row.slug === metadata.slug ||
        ids.get(row.sourceBrandId) === org.contentId,
    );
    if (candidates.length === 0) {
      blockers.push(
        `Unknown Organization "${metadata.name}" (${metadata.slug}, ${org.contentId}) is outside the approved baseline and manifest.`,
      );
      continue;
    }
    if (candidates.length > 1) {
      blockers.push(
        `Organization "${metadata.name}" (${org.contentId}) ambiguously matches ${candidates.map((row) => row.sourceBrandId).join(", ")}.`,
      );
      continue;
    }
    const row = candidates[0]!;
    if (assigned.has(row.sourceBrandId)) {
      blockers.push(`More than one live Organization matches CREATE row ${row.sourceBrandId}.`);
      continue;
    }
    assigned.set(row.sourceBrandId, org);
  }

  // --- Per-row state + media ----------------------------------------------
  const rows = new Map<string, RowState>();
  const objects = new Map<string, R2Object | null>();
  for (const row of CREATE_ROWS) {
    const expectedId = ids.get(row.sourceBrandId)!;
    const mediaId = mediaIdForRow(row);
    const asset = snapshot.assets.get(mediaId);
    const path = `/clientes/${row.slug}`;
    const pathOwner = snapshot.urlOwners.get(path);
    if (pathOwner !== undefined)
      blockers.push(
        `${row.sourceBrandId}: URL ${path} is already reserved by content ${pathOwner} — Phase 2A drafts must not own URLs.`,
      );

    const checkR2 =
      options.r2 === "all" ||
      (typeof options.r2 === "object" && options.r2.only === row.sourceBrandId);
    const object = checkR2 ? await ctx.bucket.head(mediaObjectKey(mediaId)) : undefined;
    if (object !== undefined) objects.set(row.sourceBrandId, object);
    let mediaLine: PlanLine | null = null;
    if (asset) {
      if (!mediaAssetMatchesUsage(asset, logoUsage(row)))
        blockers.push(
          `${row.sourceBrandId}: existing media asset ${mediaId} does not match the approved logo.`,
        );
      else if (checkR2 && (!object || object.size !== row.logo.byteSize))
        blockers.push(`${row.sourceBrandId}: media asset ${mediaId} has no matching R2 object.`);
      else mediaLine = { action: "REUSE_MEDIA", sourceBrandId: row.sourceBrandId, mediaId };
    } else if (object && object.size !== row.logo.byteSize) {
      blockers.push(
        `${row.sourceBrandId}: R2 already holds a DIFFERENT object at ${mediaId} — never overwritten.`,
      );
    } else mediaLine = { action: "UPLOAD_MEDIA", sourceBrandId: row.sourceBrandId, mediaId };

    const org = assigned.get(row.sourceBrandId);
    if (!org) {
      rows.set(row.sourceBrandId, { kind: "absent" });
      plan.push({ action: "CREATE", sourceBrandId: row.sourceBrandId, name: row.name });
    } else {
      const exact = await exactDraftProblems(row, expectedId, org, asset);
      const shell = resumableShellProblems(row, expectedId, org);
      if (exact.length === 0) {
        rows.set(row.sourceBrandId, { kind: "exact", org });
        plan.push({
          action: "RECONCILED",
          sourceBrandId: row.sourceBrandId,
          name: row.name,
          contentId: org.contentId,
        });
      } else if (shell.length === 0) {
        rows.set(row.sourceBrandId, { kind: "shell", org });
        plan.push({
          action: "RESUME_CREATED",
          sourceBrandId: row.sourceBrandId,
          name: row.name,
          contentId: org.contentId,
        });
      } else
        blockers.push(
          `Existing Organization ${org.contentId} matching ${row.sourceBrandId} is neither an exact importer draft (${exact.join("; ")}) nor a resumable importer create (${shell.join("; ")}).`,
        );
    }
    if (mediaLine) plan.push(mediaLine);
  }

  const snapshots: BaselineSnapshotItem[] = [];
  for (const name of BASELINE_ORGANIZATION_NAMES) {
    const org = baseline.get(name);
    if (org) snapshots.push(await baselineSnapshot(name, org));
  }

  return {
    report: {
      manifestSha256,
      plan,
      blockers,
      baseline: snapshots,
      baselineFingerprint: await baselineFingerprint(snapshots),
    },
    snapshot,
    ids,
    rows,
    objects,
    fpt,
  };
}

// ---------------------------------------------------------------------------
// Public operations
// ---------------------------------------------------------------------------

export type Outcome<T> =
  { ok: true; value: T } | { ok: false; reason: string; blockers?: string[] };

export async function runPreflight(runtime: ImportRuntime): Promise<InspectionReport> {
  return (await inspect(buildContext(runtime), { r2: "all", planFpt: true })).report;
}

async function freshInspection(
  ctx: Context,
  expectedBaselineFingerprint: string,
  options: InspectOptions,
): Promise<Outcome<Inspection>> {
  const inspection = await inspect(ctx, options);
  if (inspection.report.blockers.length)
    return {
      ok: false,
      reason: "Fresh preflight found blockers — nothing was written.",
      blockers: inspection.report.blockers,
    };
  if (inspection.report.baselineFingerprint !== expectedBaselineFingerprint)
    return {
      ok: false,
      reason:
        "Baseline Organizations changed since this apply run's preflight — nothing was written.",
    };
  return { ok: true, value: inspection };
}

async function ledgerEntry(
  ctx: Context,
  sourceBrandId: string,
  action: LedgerEntry["action"],
  draft: OrganizationDraftRow,
  mediaId: string | null,
): Promise<LedgerEntry> {
  return {
    sourceBrandId,
    action,
    contentId: draft.contentId,
    draftVersion: draft.version,
    mediaId,
    draftFingerprint: await draftFingerprint(draft),
    manifestSha256: await computeManifestSha256(),
    recordedAt: ctx.now(),
  };
}

/** Stores the approved logo through the canonical upload handler (R2 put,
 * then the content-addressed media_assets row). Only called when the fresh
 * snapshot has no asset for it; an existing same-size R2 object at the
 * content-addressed key can only hold these same bytes, and a different-size
 * one was already a blocker. */
async function uploadMedia(
  ctx: Context,
  row: CreateRow,
  bytes: Uint8Array,
): Promise<Outcome<null>> {
  const upload = createUploadMediaHandler(async () => ctx.actor);
  const response = await runWithEditorialRuntimeEnv(ctx.runtimeEnv, () =>
    upload(
      new Request("https://organization-import.local/api/admin-media-upload", {
        method: "POST",
        headers: { "content-type": row.logo.mimeType },
        body: bytes as BodyInit,
      }),
    ),
  );
  const payload = (await response.json().catch(() => null)) as {
    mediaId?: string;
    width?: number;
    height?: number;
  } | null;
  if (
    !response.ok ||
    payload?.mediaId !== mediaIdForRow(row) ||
    payload.width !== row.logo.width ||
    payload.height !== row.logo.height
  )
    return { ok: false, reason: `Media upload failed (HTTP ${response.status}).` };
  return { ok: true, value: null };
}

export async function applyCreate(
  runtime: ImportRuntime,
  input: { sourceBrandId: string; logoBytes: Uint8Array; baselineFingerprint: string },
): Promise<Outcome<LedgerEntry>> {
  const ctx = buildContext(runtime);
  const row = CREATE_ROWS.find((candidate) => candidate.sourceBrandId === input.sourceBrandId);
  if (!row) return { ok: false, reason: `"${input.sourceBrandId}" is not an approved CREATE row.` };

  // 1. Byte-level re-verification inside the Worker — never trusts the client.
  const verified = await verifyLogoBytes(row, input.logoBytes);
  if (!verified.ok) return { ok: false, reason: verified.reason };

  // 2. One fresh consistent snapshot; any blocker or baseline drift stops here.
  const fresh = await freshInspection(ctx, input.baselineFingerprint, {
    r2: { only: row.sourceBrandId },
    planFpt: false,
  });
  if (!fresh.ok) return fresh;
  const state = fresh.value.rows.get(row.sourceBrandId)!;
  const contentId = fresh.value.ids.get(row.sourceBrandId)!;
  const mediaId = mediaIdForRow(row);

  // 3. Already exactly applied (e.g. a lost response) — no writes at all.
  if (state.kind === "exact")
    return {
      ok: true,
      value: await ledgerEntry(ctx, row.sourceBrandId, "RECONCILED", state.org.draft!, mediaId),
    };

  // 4. Media first: an interruption after this leaves only a reusable,
  //    content-addressed asset, never an Organization without its logo.
  if (!fresh.value.snapshot.assets.has(mediaId)) {
    const uploaded = await uploadMedia(ctx, row, verified.logo.bytes);
    if (!uploaded.ok) return uploaded;
  }

  // 5. Create only if absent — with the deterministic importer content ID
  //    (a duplicate insert of that ID is impossible: organizations PK). A
  //    proven resumable importer shell is reused, never duplicated.
  if (state.kind === "absent")
    await ctx.services.organizations.drafts.create({
      contentId,
      metadata: expectedShellMetadata(row),
      now: ctx.now(),
    });

  // 6. Canonical Admin save of the exact approved values; optimistic
  //    concurrency on version 1 (the only version a shell may have).
  const saved = await ctx.admin.save({
    id: contentId,
    expectedVersion: 1,
    name: row.name,
    summary: row.summary,
    sector: row.sector,
    slug: row.slug,
    relationshipStatus: "historical",
    periodStart: "",
    periodEnd: "",
    body: CANONICAL_EMPTY_ORGANIZATION_BODY,
    logo: expectedCreateMetadata(row).logo!,
    logoReview: { mediaId, rightsConfirmed: true, accessibilityConfirmed: true },
    highlights: [],
  });
  if (!saved.ok)
    return { ok: false, reason: `Save failed for ${contentId}: ${saved.error.message}` };
  if (!saved.data.saved)
    return {
      ok: false,
      reason: `Save conflict for ${contentId} — the draft changed concurrently.`,
    };

  // 7. Re-read (one fresh snapshot) and verify the exact resulting draft.
  const after = await readSnapshot(ctx);
  const org = after.orgs.find((candidate) => candidate.contentId === contentId);
  const problems = org
    ? await exactDraftProblems(row, contentId, org, after.assets.get(mediaId))
    : ["vanished after save"];
  if (problems.length)
    return {
      ok: false,
      reason: `Draft ${contentId} failed post-save verification: ${problems.join("; ")}`,
    };
  return {
    ok: true,
    value: await ledgerEntry(
      ctx,
      row.sourceBrandId,
      state.kind === "shell" ? "RESUMED" : "CREATED",
      org!.draft!,
      mediaId,
    ),
  };
}

export async function applyFptUpdate(
  runtime: ImportRuntime,
  input: { baselineFingerprint: string },
): Promise<Outcome<LedgerEntry>> {
  const ctx = buildContext(runtime);
  const fresh = await freshInspection(ctx, input.baselineFingerprint, {
    r2: "none",
    planFpt: true,
  });
  if (!fresh.ok) return fresh;
  const fpt = fresh.value.fpt!;
  if (fpt.kind === "applied")
    return {
      ok: true,
      value: await ledgerEntry(
        ctx,
        FPT_UPDATE_RULE.sourceBrandId,
        "ALREADY_APPLIED",
        fpt.org.draft!,
        null,
      ),
    };
  if (!fpt.saveInput) return { ok: false, reason: "FPT save could not be planned." };

  const before = fpt.org;
  const saved = await ctx.admin.save(fpt.saveInput);
  if (!saved.ok) return { ok: false, reason: `FPT save failed: ${saved.error.message}` };
  if (!saved.data.saved)
    return { ok: false, reason: "FPT save conflict — the draft changed concurrently." };

  const after = (await readSnapshot(ctx)).orgs.find((org) => org.contentId === before.contentId);
  const problems: string[] = [];
  if (
    !after?.draft ||
    !same(after.draft.metadata, { ...before.draft!.metadata, sector: FPT_UPDATE_RULE.targetSector })
  )
    problems.push("metadata changed beyond the sector");
  if (!same(after?.draft?.body, before.draft!.body)) problems.push("body changed");
  if (!same(after?.reviews, before.reviews)) problems.push("logo review changed");
  if (!same(after?.head, before.head) || !same(after?.events, before.events))
    problems.push("publication state changed");
  if (!same(after?.urls, before.urls) || after?.canonicalPath !== before.canonicalPath)
    problems.push("canonical URL changed");
  if (problems.length || !after?.draft)
    return {
      ok: false,
      reason: `FPT Industrial post-save verification FAILED (${problems.join("; ")}) — human review required.`,
    };
  return {
    ok: true,
    value: await ledgerEntry(ctx, FPT_UPDATE_RULE.sourceBrandId, "UPDATED", after.draft, null),
  };
}

/** Read-only. Proves the final Phase 2A state against live data and the
 * pre-apply baseline captured before the first write. There is no mode
 * that accepts the current live baseline as "correct". */
export async function runPostflight(
  runtime: ImportRuntime,
  input: { baseline: readonly BaselineSnapshotItem[]; ledger: readonly LedgerEntry[] },
): Promise<
  Outcome<{
    verified: { sourceBrandId: string; contentId: string; mediaId: string | null }[];
    notes: string[];
  }>
> {
  const ctx = buildContext(runtime);
  const inspection = await inspect(ctx, { r2: "all", planFpt: false });
  const problems = [...inspection.report.blockers];
  const verified: { sourceBrandId: string; contentId: string; mediaId: string | null }[] = [];
  const notes: string[] = [];
  const live = new Map<string, LiveOrganization>();

  for (const row of CREATE_ROWS) {
    const state = inspection.rows.get(row.sourceBrandId);
    if (state?.kind !== "exact") {
      problems.push(
        `${row.sourceBrandId} is ${state?.kind ?? "unknown"}, not an exact verified draft.`,
      );
      continue;
    }
    const object = inspection.objects.get(row.sourceBrandId);
    if (!object || object.size !== row.logo.byteSize)
      problems.push(`${row.sourceBrandId}: R2 object for its logo is missing or wrong-sized.`);
    live.set(row.sourceBrandId, state.org);
    verified.push({
      sourceBrandId: row.sourceBrandId,
      contentId: state.org.contentId,
      mediaId: mediaIdForRow(row),
    });
  }
  if (inspection.fpt?.kind !== "applied")
    problems.push(`FPT Industrial sector is not "${FPT_UPDATE_RULE.targetSector}".`);
  else {
    live.set(FPT_UPDATE_RULE.sourceBrandId, inspection.fpt.org);
    verified.push({
      sourceBrandId: FPT_UPDATE_RULE.sourceBrandId,
      contentId: inspection.fpt.org.contentId,
      mediaId: null,
    });
  }

  const names = input.baseline.map((item) => item.name).sort();
  if (!same(names, [...BASELINE_ORGANIZATION_NAMES].sort()))
    problems.push(
      `Pre-apply baseline must list exactly the ${BASELINE_ORGANIZATION_NAMES.length} baseline Organizations.`,
    );
  for (const expected of input.baseline) {
    const actual = inspection.report.baseline.find((item) => item.name === expected.name);
    if (!actual || !same(actual, expected))
      problems.push(
        `Baseline Organization "${expected.name}" changed since the pre-apply baseline.`,
      );
  }

  for (const entry of input.ledger) {
    const org = live.get(entry.sourceBrandId);
    if (!org?.draft)
      problems.push(`Ledger entry ${entry.sourceBrandId} has no verified live counterpart.`);
    else if (org.contentId !== entry.contentId)
      problems.push(
        `Ledger entry ${entry.sourceBrandId} names ${entry.contentId}, live is ${org.contentId}.`,
      );
    else if (entry.draftFingerprint !== (await draftFingerprint(org.draft)))
      problems.push(`Ledger entry ${entry.sourceBrandId} fingerprint does not match live state.`);
  }
  const ledgered = new Set(input.ledger.map((entry) => entry.sourceBrandId));
  const missing = [...live.keys()].filter((id) => !ledgered.has(id));
  if (missing.length)
    notes.push(`No local ledger entry for: ${missing.join(", ")} (live state verified anyway).`);

  return problems.length
    ? { ok: false, reason: "Postflight verification failed.", blockers: problems }
    : { ok: true, value: { verified, notes } };
}
