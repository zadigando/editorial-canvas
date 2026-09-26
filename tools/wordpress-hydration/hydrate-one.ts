/**
 * Applies ONE hydration plan item. Writes only `media_assets` (zero-copy —
 * every `objectKey` already exists in R2 under the archive's own prefix, so
 * this never calls R2 at all, only D1) and `article_drafts` (via the
 * existing, already-validating `saveArticleDraft`). Never touches
 * `article_revisions`, `article_publication_head`, `canonical_urls`, or any
 * `wordpress_archive_*` table.
 *
 * Idempotent: if the draft's current body/metadata already exactly match the
 * plan's target (a prior partial run already got here), this is a no-op
 * success — decided entirely from the CMS's own current state, never from a
 * separate hydration ledger. Fails closed (never overwrites) on ANY drift
 * from what the plan froze: draft version, draft body/metadata hash,
 * canonical path, or publication state.
 */
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";
import { getArticleDraft, saveArticleDraft } from "../../src/server/editorial/persistence/article-drafts.ts";
import { createMediaAsset } from "../../src/server/editorial/persistence/media-assets.ts";
import { hashOf, type HydrationPlanItem } from "./core.ts";

export type HydrateOneResult =
  | { status: "already-applied"; contentId: string }
  | { status: "applied"; contentId: string; newVersion: number }
  | { status: "drifted"; contentId: string; detail: string };

export async function hydrateOne(
  db: D1Database,
  item: HydrationPlanItem,
  now: string,
): Promise<HydrateOneResult> {
  const draft = await getArticleDraft(db, item.contentId);
  if (!draft) return { status: "drifted", contentId: item.contentId, detail: "article_drafts row no longer exists" };

  const currentDocumentHash = hashOf(draft.document);
  const currentMetadataHash = hashOf(draft.metadata);
  if (currentDocumentHash === item.targetDocumentHash && currentMetadataHash === item.targetMetadataHash)
    return { status: "already-applied", contentId: item.contentId };

  if (draft.trashedAt !== null)
    return { status: "drifted", contentId: item.contentId, detail: "draft is trashed" };
  if (
    draft.version !== item.currentDraftVersion ||
    currentDocumentHash !== item.currentDraftDocumentHash ||
    currentMetadataHash !== item.currentDraftMetadataHash
  )
    return {
      status: "drifted",
      contentId: item.contentId,
      detail: `expected version ${item.currentDraftVersion} at doc ${item.currentDraftDocumentHash.slice(0, 12)}; found version ${draft.version} at doc ${currentDocumentHash.slice(0, 12)}`,
    };

  const canonical = await db
    .prepare(`SELECT canonical_path FROM canonical_urls WHERE content_id = ? AND is_primary = 1`)
    .bind(item.contentId)
    .first<{ canonical_path: string }>();
  if ((canonical?.canonical_path ?? null) !== item.expectedCanonicalPath)
    return { status: "drifted", contentId: item.contentId, detail: "canonical path changed since plan generation" };

  const published = await db
    .prepare(`SELECT 1 FROM article_publication_head WHERE content_id = ?`)
    .bind(item.contentId)
    .first();
  if (published) return { status: "drifted", contentId: item.contentId, detail: "Release was published since plan generation" };

  for (const asset of item.mediaAssetsToPromote) {
    await createMediaAsset(db, {
      mediaId: asset.mediaId,
      objectKey: asset.objectKey,
      contentHash: asset.contentHash,
      mimeType: asset.mimeType,
      byteSize: asset.byteSize,
      width: asset.width,
      height: asset.height,
      uploadedBy: "wordpress-hydration-import",
      now,
    });
  }

  const result = await saveArticleDraft(db, {
    contentId: item.contentId,
    expectedVersion: item.currentDraftVersion,
    metadata: item.targetMetadata,
    document: item.targetDocument,
    now,
  });
  if (!result.ok)
    return {
      status: "drifted",
      contentId: item.contentId,
      detail: result.reason === "stale-version" ? `stale-version: now ${result.currentVersion}` : "not-found at write time",
    };
  return { status: "applied", contentId: item.contentId, newVersion: result.draft.version };
}
