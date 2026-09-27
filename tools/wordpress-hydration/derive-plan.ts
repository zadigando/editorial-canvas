/**
 * Builds a deterministic HYDRATION plan for exactly the CREATE-imported
 * Release drafts recorded by the WordPress archive import — never derived by
 * title/date/slug/prefix, only by joining `wordpress_archive_ledger` (the
 * import's own append-only audit trail: `phase = 'DOCUMENT' AND result =
 * 'staged'` is precisely and only the CREATE set, as opposed to `'reconciled'`
 * = RECONCILE_EXACT, `phase = 'HISTORICAL'` = Historical Pages, and anything
 * REVIEW_LIKELY/REVIEW_AMBIGUOUS/PORTFOLIO never having a DOCUMENT/staged row
 * at all) against the live current state of each Release's draft.
 *
 * Pure with respect to its `db` parameter: works identically against the
 * production read-only D1 transport (tools/release-import/wrangler-d1-readonly.ts)
 * and a local Miniflare D1 in tests — this module issues only `SELECT`s.
 *
 * Deliberately batched (5 total queries, never one-query-per-item): the
 * production read-only transport compiles each query into a fresh
 * `wrangler d1 execute` subprocess, so an N+1 query pattern over ~1,300
 * Releases would mean thousands of sequential subprocess round-trips. Every
 * table this needs (ledger, assets, drafts, canonical URLs, archive
 * documents) is instead fetched once with a `WHERE x IN (...)` over the
 * whole eligible set, and all per-item work (body/media resolution, hashing)
 * happens locally in memory afterward.
 *
 * A Release already hydrated (current draft body no longer equals the known
 * placeholder) or already drifted from what a fresh import would produce is
 * simply excluded from the generated plan, not force-included — replanning
 * is always safe to re-run and always reflects only what genuinely still
 * needs hydration at that moment.
 */
import type { EditorialBlockV2, EditorialDocument } from "../../src/content/domain/document.ts";
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";
import {
  articleDraftMetadataSchema, articleDraftRowSchema,
  type ArticleDraftMetadata, type ArticleDraftRow,
} from "../../src/server/editorial/validation/draft.ts";
import {
  buildArchiveAssetIndex,
  stripLeadingTitleDateHeader,
  transformArchivedHtmlToNativeDocument,
  type ArchiveAssetCandidate,
} from "./body-transform.ts";
import { applyDecorativeDuplicatePolicy, coverDiagnostic, resolveCover } from "./media-promotion.ts";
import {
  HYDRATION_PLAN_SCHEMA,
  PLACEHOLDER_DOCUMENT_HASH,
  fetchChunked,
  hashOf,
  planBytes,
  sha256,
  type HydrationPlan,
  type HydrationPlanItem,
} from "./core.ts";

export type PlanGenerationSkip = { contentId: string; sourceKey: string; reason: string };

export type DeriveHydrationPlanResult = {
  plan: HydrationPlan;
  bytes: Uint8Array;
  sha256: string;
  /** Eligible-by-ledger items excluded from this plan and exactly why —
   * never silently dropped. */
  skipped: PlanGenerationSkip[];
};

type LedgerRow = { target_id: string; source_key: string };
type AssetRow = {
  wordpress_media_id: number | null;
  variant_role: "source" | "full-size" | "direct" | "derived";
  source_url: string;
  sha256: string;
  byte_size: number;
  mime_type: string;
  width: number | null;
  height: number | null;
  disposition: "renderable" | "download-only" | "quarantined";
  metadata_json: string;
};
type DraftDbRow = {
  content_id: string; version: number; kind: string; metadata_json: string; document_json: string;
  created_at: string; updated_at: string; trashed_at: string | null; trashed_by: string | null;
};
type ArchiveDocRow = {
  source_key: string; target_id: string; wordpress_id: number; source_url: string;
  original_modified_at: string | null; rendered_html: string; raw_rest_json: string;
};

function assetAlt(metadataJson: string): string | null {
  try {
    const parsed = JSON.parse(metadataJson) as { alt?: unknown };
    return typeof parsed.alt === "string" && parsed.alt.trim() ? parsed.alt.trim() : null;
  } catch {
    return null;
  }
}

function parseDraftRow(row: DraftDbRow): ArticleDraftRow | null {
  const parsed = articleDraftRowSchema.safeParse({
    contentId: row.content_id, version: row.version, kind: row.kind,
    metadata: JSON.parse(row.metadata_json), document: JSON.parse(row.document_json),
    createdAt: row.created_at, updatedAt: row.updated_at, trashedAt: row.trashed_at, trashedBy: row.trashed_by,
  });
  return parsed.success ? parsed.data : null;
}

export async function deriveHydrationPlan(input: {
  db: D1Database;
  targetIdentity: string;
  sourceArchivePlanSha256: string;
  /**
   * Explicit, narrow re-hydration escape hatch — content IDs named here are
   * planned from their CURRENT draft state even when that state is no
   * longer the known placeholder (i.e., a prior hydration already ran, and
   * the transformer has since been fixed). This never applies implicitly:
   * every other already-hydrated/edited draft is still excluded exactly as
   * before. `hydrateOne`'s own drift check is unaffected — it only ever
   * compares against whatever hash THIS plan froze as "current", whatever
   * that state actually was, so no other code path needed to change for a
   * corrected re-hydration to be safe.
   */
  allowAlreadyHydrated?: readonly string[];
  /**
   * When true, the plan contains ONLY the ids named in `allowAlreadyHydrated`
   * — never unioned with the normal still-placeholder eligible set. This
   * exists because the additive default (every ordinary pending Release PLUS
   * the named already-hydrated ones) is easy to misuse operationally: an
   * `apply --max-operations N` against an additive plan selects the first N
   * "pending" items in ledger order across the WHOLE union, which only
   * happens to equal the intended correction set when every named id's
   * ledger `plan_position` sorts before every ordinary pending id — true for
   * this corpus (the already-hydrated ids are all early WordPress posts) but
   * not a safe assumption to build an operator workflow on. A true
   * correction-only plan makes `--max-operations` (or no `--only-ids` at
   * all) inherently safe to run against it: there is nothing else in the
   * plan for it to select. `false`/omitted preserves the original additive
   * behavior every existing caller and test already relies on.
   */
  correctionOnly?: boolean;
}): Promise<DeriveHydrationPlanResult> {
  const allowAlreadyHydrated = new Set(input.allowAlreadyHydrated ?? []);
  if (input.correctionOnly && allowAlreadyHydrated.size === 0)
    throw new Error("correctionOnly requires at least one id in allowAlreadyHydrated — nothing to plan otherwise");
  const ledger = await input.db
    .prepare(
      `SELECT target_id, source_key FROM wordpress_archive_ledger
       WHERE phase = 'DOCUMENT' AND result = 'staged' AND plan_sha256 = ?
       ORDER BY plan_position`,
    )
    .bind(input.sourceArchivePlanSha256)
    .all<LedgerRow>();
  if (!ledger.success) throw new Error("Unable to read wordpress_archive_ledger");
  const allLedgerIds = ledger.results.map((r) => r.target_id);
  if (new Set(allLedgerIds).size !== allLedgerIds.length)
    throw new Error("Ledger returned a duplicate target_id for the CREATE phase — refusing to plan");
  const sourceKeyByContentId = new Map(ledger.results.map((r) => [r.target_id, r.source_key]));
  if (input.correctionOnly) {
    const unknown = [...allowAlreadyHydrated].filter((id) => !sourceKeyByContentId.has(id));
    if (unknown.length)
      throw new Error(`correctionOnly: id(s) not part of the CREATE ledger, refusing to plan: ${unknown.join(", ")}`);
  }
  // Preserves the ledger's own plan_position order either way: a plain
  // filter over allLedgerIds, never a separate re-sort of allowAlreadyHydrated.
  const contentIds = input.correctionOnly ? allLedgerIds.filter((id) => allowAlreadyHydrated.has(id)) : allLedgerIds;

  const assets = await input.db
    .prepare(
      `SELECT wordpress_media_id, variant_role, source_url, sha256, byte_size, mime_type, width, height, disposition, metadata_json
       FROM wordpress_archive_assets`,
    )
    .all<AssetRow>();
  if (!assets.success) throw new Error("Unable to read wordpress_archive_assets");
  const assetIndex = buildArchiveAssetIndex(
    assets.results.map(
      (row): ArchiveAssetCandidate => ({
        wordpressMediaId: row.wordpress_media_id,
        variantRole: row.variant_role,
        sourceUrl: row.source_url,
        sha256: row.sha256,
        byteSize: row.byte_size,
        mimeType: row.mime_type,
        width: row.width,
        height: row.height,
        disposition: row.disposition,
        metadataAlt: assetAlt(row.metadata_json),
      }),
    ),
  );

  const items: HydrationPlanItem[] = [];
  const skipped: PlanGenerationSkip[] = [];
  if (contentIds.length === 0) {
    const plan: HydrationPlan = {
      schema: HYDRATION_PLAN_SCHEMA, targetIdentity: input.targetIdentity,
      sourceArchivePlanSha256: input.sourceArchivePlanSha256, items: [],
    };
    const bytes = planBytes(plan);
    return { plan, bytes, sha256: sha256(bytes), skipped };
  }

  // article_drafts.document_json is the placeholder for every eligible row
  // at this point (small), but chunked anyway: nothing here guarantees that
  // stays true, and a mixed-size batch degrading gracefully is cheap.
  //
  // Only indexes are built from these chunked results, never anything order-
  // sensitive (`items`/`skipped` are always emitted in the single, stable
  // `for (const contentId of contentIds)` pass below, itself ordered by the
  // ledger's own `plan_position`) — a chunked IN-list query's row order is
  // not guaranteed to match `contentIds`, or to be stable run to run, so
  // building visible plan output directly from it would have been a latent
  // determinism bug even though today's data never exercises the invalid-row
  // branch that would have exposed it.
  const draftDbRows = await fetchChunked<DraftDbRow>(
    input.db, contentIds, 200,
    (idList) => `SELECT content_id, version, kind, metadata_json, document_json, created_at, updated_at, trashed_at, trashed_by
                 FROM article_drafts WHERE content_id IN (${idList})`,
  );
  const draftsById = new Map<string, ArticleDraftRow>();
  const invalidDraftIds = new Set<string>();
  for (const row of draftDbRows) {
    const parsed = parseDraftRow(row);
    if (parsed) draftsById.set(row.content_id, parsed);
    else invalidDraftIds.add(row.content_id);
  }

  const canonicalRows = await fetchChunked<{ content_id: string; canonical_path: string }>(
    input.db, contentIds, 500,
    (idList) => `SELECT content_id, canonical_path FROM canonical_urls WHERE content_id IN (${idList}) AND is_primary = 1`,
  );
  const canonicalByContentId = new Map(canonicalRows.map((r) => [r.content_id, r.canonical_path]));

  // rendered_html makes this the largest payload by far (~5-8KB/row) — the
  // one query that must be chunked small enough to stay well under the
  // transport's 16MiB subprocess-output cap.
  const archiveDocRows = await fetchChunked<ArchiveDocRow>(
    input.db, contentIds, 80,
    (idList) => `SELECT source_key, target_id, wordpress_id, source_url, original_modified_at, rendered_html, raw_rest_json
                 FROM wordpress_archive_documents WHERE target_kind = 'article' AND target_id IN (${idList})`,
  );
  const archiveDocByContentId = new Map(archiveDocRows.map((r) => [r.target_id, r]));

  for (const contentId of contentIds) {
    const sourceKey = sourceKeyByContentId.get(contentId)!;
    if (invalidDraftIds.has(contentId)) {
      skipped.push({ contentId, sourceKey, reason: "article_drafts row failed schema validation" });
      continue;
    }
    const draft = draftsById.get(contentId);
    if (!draft) {
      skipped.push({ contentId, sourceKey, reason: "no article_drafts row for a ledger-recorded target_id" });
      continue;
    }
    if (draft.trashedAt !== null) {
      skipped.push({ contentId, sourceKey, reason: "draft is trashed" });
      continue;
    }
    const currentDraftDocumentHash = hashOf(draft.document);
    if (currentDraftDocumentHash !== PLACEHOLDER_DOCUMENT_HASH && !allowAlreadyHydrated.has(contentId)) {
      skipped.push({ contentId, sourceKey, reason: "current draft body is no longer the known placeholder (already hydrated or edited)" });
      continue;
    }

    const archiveDoc = archiveDocByContentId.get(contentId);
    if (!archiveDoc || archiveDoc.source_key !== sourceKey) {
      skipped.push({ contentId, sourceKey, reason: "no matching wordpress_archive_documents row for this ledger source_key" });
      continue;
    }

    let featuredMediaId = 0;
    try {
      const raw = JSON.parse(archiveDoc.raw_rest_json) as { featured_media?: unknown };
      featuredMediaId = typeof raw.featured_media === "number" && raw.featured_media > 0 ? raw.featured_media : 0;
    } catch {
      skipped.push({ contentId, sourceKey, reason: "raw_rest_json is not parseable JSON" });
      continue;
    }

    const bodyResult = transformArchivedHtmlToNativeDocument({
      sourceKey,
      postId: archiveDoc.wordpress_id,
      sourceUrl: archiveDoc.source_url,
      sourceRevision: archiveDoc.original_modified_at ?? draft.createdAt,
      html: archiveDoc.rendered_html,
      assetIndex,
    });
    if (bodyResult.status === "blocked") {
      skipped.push({
        contentId,
        sourceKey,
        reason: `body normalization blocked: ${bodyResult.normalizationDiagnostics
          .filter((d) => d.severity === "error")
          .map((d) => d.code)
          .join(",")}`,
      });
      continue;
    }

    const initialCoverDecision = resolveCover({
      featuredMediaId,
      titleFallback: draft.metadata.title,
      candidates: featuredMediaId ? assetIndex.byWordpressMediaId(featuredMediaId) : [],
    });
    // Decorative-duplicate policy (see media-promotion.ts): a featured image
    // that is ALSO the very first block of the body is this agency's known
    // "client logo as both cover and lead image" convention for text-only
    // releases, not a meaningful editorial cover — suppressed from both
    // roles rather than shown twice or guessed at further.
    const { coverDecision, document: decorativeSuppressedDocument, suppressed } = applyDecorativeDuplicatePolicy(
      initialCoverDecision,
      bodyResult.document,
    );

    // Leading title+date "letterhead" header (see body-transform.ts): must
    // run AFTER decorative-image suppression above — in the real source
    // structure this agency used, the header paragraphs sit right after the
    // (now-removed) leading logo image, so they only become blocks[0]/[1]
    // once that image is gone.
    const { blocks: headerStrippedBlocks, removed: removedDateText } = stripLeadingTitleDateHeader(
      decorativeSuppressedDocument.blocks as EditorialBlockV2[],
      draft.metadata.title,
      draft.metadata.editorialDate ?? null,
    );
    const targetDocument: EditorialDocument = { version: 2, blocks: headerStrippedBlocks };

    // Deduplicated by mediaId: the featured image and an inline image
    // frequently resolve to the very same archived asset (as real production
    // data confirmed), and createMediaAsset is idempotent either way, but a
    // plan should never list the identical promotion twice. A suppressed
    // leading decorative image is never promoted at all — its block no
    // longer exists in `targetDocument`, and (when it was also the cover
    // candidate) it is not used as a cover either — no media_assets row is
    // ever created for pure branding/logo clutter. The suppressed asset's
    // mediaId comes from the ORIGINAL first block (before suppression), not
    // from initialCoverDecision: a too-small cover candidate that is a
    // DIFFERENT asset from a too-small leading image must exclude the
    // leading image's own id, not the (already-excluded) cover's.
    const suppressedFirstBlock = bodyResult.document.blocks[0] as EditorialBlockV2 | undefined;
    const suppressedMediaId = suppressed && suppressedFirstBlock?.type === "image" ? suppressedFirstBlock.media.mediaId : null;
    const mediaAssetsToPromote = [...new Map(
      [...bodyResult.mediaAssetsToPromote, ...(coverDecision.decision === "cover" ? [coverDecision.asset] : [])]
        .map((asset) => [asset.mediaId, asset]),
    ).values()].filter((asset) => asset.mediaId !== suppressedMediaId);

    // `cover` is never carried forward from the baseline metadata by default:
    // for a fresh placeholder-origin item there never was one, but for a
    // RE-hydration of an already-hydrated item (see allowAlreadyHydrated),
    // draft.metadata CAN already carry a stale cover from the prior run —
    // omitting it here first means a fresh "no-cover" decision always wins,
    // never silently inherits old cover state.
    const { cover: _staleCover, ...metadataWithoutCover } = draft.metadata;
    const targetMetadata: ArticleDraftMetadata = articleDraftMetadataSchema.parse({
      ...metadataWithoutCover,
      ...(coverDecision.decision === "cover"
        ? {
            cover: {
              mediaId: coverDecision.asset.mediaId,
              alt: coverDecision.alt,
              sourceDimensions: { width: coverDecision.asset.width, height: coverDecision.asset.height },
            },
          }
        : {}),
    });

    const diagnostics = [...bodyResult.diagnostics, coverDiagnostic(coverDecision)];
    if (suppressedMediaId)
      diagnostics.push({ code: "INLINE_MEDIA_SUPPRESSED_DECORATIVE_DUPLICATE", detail: suppressedMediaId });
    if (removedDateText) diagnostics.push({ code: "TITLE_DATE_HEADER_REMOVED", detail: removedDateText });
    const canonicalPath = canonicalByContentId.get(contentId) ?? null;

    items.push({
      sourceKey,
      wordpressPostId: archiveDoc.wordpress_id,
      contentId,
      currentDraftVersion: draft.version,
      currentDraftDocumentHash,
      currentDraftMetadataHash: hashOf(draft.metadata),
      expectedTitle: draft.metadata.title,
      expectedEditorialDate: draft.metadata.editorialDate ?? null,
      expectedCanonicalPath: canonicalPath,
      sourceArchiveRenderedHtmlHash: sha256(archiveDoc.rendered_html),
      inlineMediaMappingHash: hashOf(bodyResult.mediaAssetsToPromote),
      featuredImageDecisionHash: hashOf(coverDecision),
      targetDocumentHash: hashOf(targetDocument),
      targetMetadataHash: hashOf(targetMetadata),
      targetDocument,
      targetMetadata,
      mediaAssetsToPromote,
      diagnostics,
    });
  }

  const plan: HydrationPlan = {
    schema: HYDRATION_PLAN_SCHEMA,
    targetIdentity: input.targetIdentity,
    sourceArchivePlanSha256: input.sourceArchivePlanSha256,
    items,
  };
  const bytes = planBytes(plan);
  return { plan, bytes, sha256: sha256(bytes), skipped };
}
