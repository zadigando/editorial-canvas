/** Bounded, trusted-only staging. No HTTP route or production invocation. */
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";
import type { R2Bucket } from "../../src/server/editorial/db/r2-types.ts";
import { sniffImageType, parseImageDimensions } from "../../src/server/editorial/media/sniff.ts";
import { buildWordpressArticleRevision, executableIndex, preflightPlan, sha256,
  type ArchiveOperation, type ArchivePlan, type WordPressPost } from "./core.ts";

export type TrustedApplyInput = {
  db: D1Database;
  r2?: R2Bucket;
  plan: ArchivePlan;
  rawPlan: Uint8Array;
  approvedPlanSha256: string;
  sourceSnapshotSha256: string;
  currentDestinationSnapshotSha256: string;
  /** See core.ts's `preflightPlan` for exactly what this requires — set only
   * by a caller (apply-driver.ts) that independently verified a
   * cryptographically-authentic legacy destination-snapshot baseline. */
  destinationBaselineVerified?: boolean;
  targetIdentity: string;
  operation: ArchiveOperation;
  /** Exactly one local source item (or asset) per invocation. */
  sourcePayload?: WordPressPost | Record<string, unknown>;
  sourceHtml?: string;
  sourceHtmlSha256?: string;
  assetBytes?: Uint8Array;
  expectedCheckpointIndex: number;
  expectedCheckpointVersion: number;
  now: string;
};

type Gate = { target_identity: string; source_snapshot_sha256: string;
  approved_plan_sha256: string; state: string };
type Ledger = { plan_sha256: string; source_fingerprint_sha256: string;
  result_fingerprint_sha256: string; target_id: string | null };

/** Read-only database gate: no production credentials = no apply. */
export async function readImportGate(db: D1Database): Promise<Gate | null> {
  return db.prepare(`SELECT target_identity, source_snapshot_sha256,
    approved_plan_sha256, state FROM wordpress_archive_gate WHERE singleton = 1`).first<Gate>();
}

const canonicalPayload = (value: unknown): string =>
  JSON.stringify(value, (_key, val: unknown) =>
    val && typeof val === "object" && !Array.isArray(val)
      ? Object.fromEntries(Object.entries(val as Record<string, unknown>)
          .sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)) : val);

function verifySource(op: ArchiveOperation, payload: unknown): string {
  const digest = sha256(canonicalPayload(payload));
  if (digest !== op.source_fingerprint_sha256)
    throw new Error("Source payload differs from approved operation fingerprint");
  return digest;
}

type PortfolioPayload = Record<string, unknown> & {
  html_path: string;
  html_sha256: string;
  legacy_url: string;
  source_type: string;
};

const titleEntities: Readonly<Record<string, string>> = {
  amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ",
  ndash: "–", mdash: "—",
};

function portfolioTitleFromHtml(html: string): string {
  const match = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) throw new Error("Portfolio HTML has no title element");
  const title = match[1]!
    .replace(/&#x([0-9a-f]+);/gi, (_m, value: string) =>
      String.fromCodePoint(Number.parseInt(value, 16)))
    .replace(/&#([0-9]+);/g, (_m, value: string) =>
      String.fromCodePoint(Number.parseInt(value, 10)))
    .replace(/&([a-z]+);/gi, (entity, name: string) =>
      titleEntities[name.toLowerCase()] ?? entity)
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return title.replace(/\s+[–—-]\s+MM Editorial\s*$/i, "").trim();
}

function verifyPortfolioSource(input: TrustedApplyInput, op: ArchiveOperation) {
  const payload = input.sourcePayload as PortfolioPayload | undefined;
  if (!payload ||
      payload.source_type !== "sitemap-html" ||
      typeof payload.legacy_url !== "string" ||
      typeof payload.html_sha256 !== "string" ||
      typeof payload.html_path !== "string")
    throw new Error("Portfolio source payload missing");

  verifySource(op, payload);

  if (payload.legacy_url !== op.source_url)
    throw new Error("Portfolio source URL differs from approved operation");

  const match = payload.legacy_url.match(
    /^https:\/\/mmeditorial\.com\.br\/portfolio_page\/([a-z0-9]+(?:-[a-z0-9]+)*)\/$/,
  );
  if (!match) throw new Error("Portfolio legacy URL has unexpected shape");

  const slug = match[1]!;
  if (typeof op.portfolio_slug === "string" && op.portfolio_slug !== slug)
    throw new Error("Portfolio slug differs from approved operation");

  const html = input.sourceHtml;
  const expectedHtmlSha = String(op.original_html_sha256 ?? "");

  if (!html ||
      !/^[a-f0-9]{64}$/.test(expectedHtmlSha) ||
      payload.html_sha256 !== expectedHtmlSha ||
      input.sourceHtmlSha256 !== expectedHtmlSha ||
      sha256(new TextEncoder().encode(html)) !== expectedHtmlSha)
    throw new Error("Portfolio HTML differs from frozen source bytes");

  if (typeof op.title === "string" && portfolioTitleFromHtml(html) !== op.title)
    throw new Error("Portfolio HTML title differs from reviewed title");

  return { payload, html, slug, sourceUrl: payload.legacy_url };
}

function expectedResultFingerprint(op: ArchiveOperation): string {
  return sha256(`${op.operation_id}\n${op.source_fingerprint_sha256}\n${String(op.target_id ?? "")}`);
}

async function readExisting(db: D1Database, op: ArchiveOperation): Promise<Ledger | null> {
  return db.prepare(`SELECT plan_sha256, source_fingerprint_sha256,
      result_fingerprint_sha256, target_id FROM wordpress_archive_ledger
    WHERE operation_id = ?`).bind(op.operation_id).first<Ledger>();
}

type Condition = { sql: string; values: unknown[] };

function ledgerInsert(input: TrustedApplyInput, targetId: string | null,
  result: "staged" | "reconciled" = "staged", destination?: Condition) {
  const op = input.operation;
  // The INSERT runs first in db.batch. Every later INSERT checks for this
  // precise ledger identity, so stale gate/checkpoint (or, for a reconcile,
  // a moved destination revision) makes the whole unit a no-op rather than
  // partially creating source or destination rows.
  return input.db.prepare(`INSERT INTO wordpress_archive_ledger
    (operation_id, source_key, plan_sha256, source_fingerprint_sha256, target_identity,
     phase, plan_position, result, target_id, revision_id, result_fingerprint_sha256, occurred_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    WHERE EXISTS (SELECT 1 FROM wordpress_archive_gate
      WHERE singleton = 1 AND state = 'enabled' AND target_identity = ?
        AND approved_plan_sha256 = ? AND source_snapshot_sha256 = ?)
    AND EXISTS (SELECT 1 FROM wordpress_archive_checkpoint
      WHERE plan_sha256 = ? AND phase = ? AND next_index = ? AND version = ?)
    ${destination ? `AND ${destination.sql}` : ""}`)
    .bind(op.operation_id, op.source_key, input.approvedPlanSha256,
      op.source_fingerprint_sha256, input.targetIdentity, String(op.phase),
      input.expectedCheckpointIndex, result, targetId,
      op.operation === "CREATE" && op.source_key.startsWith("wordpress:post:")
        ? String(op.revision_id)
        : op.operation === "RECONCILE_EXACT" ? String(op.expected_head_revision_id) : null,
      expectedResultFingerprint(op), input.now, input.targetIdentity,
      input.approvedPlanSha256, input.sourceSnapshotSha256,
      input.approvedPlanSha256, String(op.phase), input.expectedCheckpointIndex,
      input.expectedCheckpointVersion, ...(destination?.values ?? []));
}

/** Unresolved dependencies stay explicit on the document: 404 assets,
 * non-public featured media and unmatched inline URLs are recorded, never
 * substituted, and never a reason to drop the document. */
function relationshipsJson(op: ArchiveOperation): string {
  return JSON.stringify({urls:op.referenced_media_urls,
    assetKeys:op.referenced_asset_source_keys,failedAssetKeys:op.failed_asset_source_keys,
    missingUrls:op.unresolved_media_urls,
    pendingFeaturedMediaId:op.source_access_pending_featured_media_id});
}

function checkpointAdvance(input: TrustedApplyInput) {
  return input.db.prepare(`UPDATE wordpress_archive_checkpoint
    SET next_index = next_index + 1, version = version + 1, updated_at = ?
    WHERE plan_sha256 = ? AND phase = ? AND next_index = ? AND version = ?
      AND EXISTS (SELECT 1 FROM wordpress_archive_ledger WHERE operation_id = ?)`)
    .bind(input.now, input.approvedPlanSha256, String(input.operation.phase),
      input.expectedCheckpointIndex, input.expectedCheckpointVersion,
      input.operation.operation_id);
}

function allowedMediaMime(bytes: Uint8Array, declared: string): string {
  const image = sniffImageType(bytes);
  if (image) {
    const accepted = declared === image ||
      (image === "image/jpeg" && declared === "image/jpg");
    if (!accepted) throw new Error("Image MIME mismatches verified binary");
    return image;
  }
  const prefix = (pattern: number[]) => pattern.every((byte,i) => bytes[i] === byte);
  if (prefix([0x25,0x50,0x44,0x46,0x2d]) && declared === "application/pdf") return declared;
  if (prefix([0x50,0x4b,0x03,0x04]) &&
      declared === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return declared;
  if (prefix([0xd0,0xcf,0x11,0xe0]) && declared === "application/msword") return declared;
  if (bytes.length > 12 && String.fromCharCode(...bytes.subarray(4,8)) === "ftyp" &&
      declared === "video/mp4") return declared;
  if (prefix([0x00,0x00,0x01,0x00]) && declared === "image/x-icon") return declared;
  // JavaScript is archive-only; never trust server-supplied JS MIME as app code.
  if (declared === "application/javascript" || declared === "text/javascript")
    return "application/octet-stream";
  throw new Error("Unsupported or mismatched historical attachment MIME");
}

async function ensureAsset(input: TrustedApplyInput): Promise<{ objectKey: string; mime: string;
  disposition: string; width: number | null; height: number | null }> {
  const op = input.operation;
  const bytes = input.assetBytes;
  if (!input.r2 || !bytes || !bytes.length) throw new Error("Missing R2 binding or one asset binary");
  if (sha256(bytes) !== op.sha256 || bytes.length !== op.byte_size)
    throw new Error("Media SHA-256 or byte size differs from approved plan");
  const declared = String(op.mime_type);
  const mime = allowedMediaMime(bytes, declared);
  const dims = sniffImageType(bytes) ? parseImageDimensions(bytes, sniffImageType(bytes)!) : null;
  if (dims && (op.width !== dims.width || op.height !== dims.height))
    throw new Error("Media intrinsic dimensions changed since download");
  const disposition = mime === "application/octet-stream" ? "quarantined"
    : (mime.startsWith("image/") && bytes.length <= 10 * 1024 * 1024
       ? "renderable" : "download-only");
  const objectKey = `wordpress-public-archive/sha256/${op.sha256}`;
  const old = await input.r2.get(objectKey);
  if (old) {
    const data = new Uint8Array(await new Response(old.body).arrayBuffer());
    if (sha256(data) !== op.sha256 || data.length !== bytes.length)
      throw new Error("Existing R2 object has conflicting bytes");
  } else {
    await input.r2.put(objectKey, bytes, { httpMetadata: { contentType: mime } });
  }
  return {objectKey,mime,disposition,width:dims?.width ?? null,height:dims?.height ?? null};
}

/** One bounded operation. No publish pointer/event is ever written. */
export async function applyOne(input: TrustedApplyInput): Promise<{status:"applied"|"already-applied";
  operationId:string}> {
  const op = input.operation;
  const check = preflightPlan({plan: input.plan, rawPlan: input.rawPlan,
    approvedSha256: input.approvedPlanSha256,
    sourceSnapshotSha256: input.sourceSnapshotSha256,
    currentDestinationSnapshotSha256: input.currentDestinationSnapshotSha256,
    ...(input.destinationBaselineVerified !== undefined
      ? { destinationBaselineVerified: input.destinationBaselineVerified } : {}),
    targetIdentity: input.targetIdentity,
    assets: new Set(input.assetBytes ? [op.source_key] : [])});
  if (check.blockers.some(b => !b.sourceKey || b.sourceKey === op.source_key))
    throw new Error("Preflight failed for this operation: " +
      check.blockers.filter(b => !b.sourceKey || b.sourceKey === op.source_key)
        .map(b=>b.code).join(","));
  if (!input.plan.operations.some(x => x.operation_id === op.operation_id &&
    x.source_key === op.source_key && x.source_fingerprint_sha256 === op.source_fingerprint_sha256))
    throw new Error("Operation absent from approved plan");
  if (!["MEDIA_UPLOAD", "ASSET_ARCHIVE", "HISTORICAL_PAGE_IMPORT", "CREATE",
        "RECONCILE_EXACT", "CREATE_CASE", "RECONCILE_CASE"].includes(op.operation))
    throw new Error("Operation requires human review or separate phase");
  // The checkpoint is a position, not a counter: resume always continues at
  // the next executable operation of the phase, in plan order.
  if (executableIndex(input.plan, op) !== input.expectedCheckpointIndex)
    throw new Error("Stale or missing optimistic checkpoint");
  const gate = await readImportGate(input.db);
  if (!gate || gate.state !== "enabled" || gate.target_identity !== input.targetIdentity ||
      gate.approved_plan_sha256 !== input.approvedPlanSha256 ||
      gate.source_snapshot_sha256 !== input.sourceSnapshotSha256)
    throw new Error("Trusted import gate absent, stale or disabled");
  const existing = await readExisting(input.db, op);
  if (existing) {
    if (existing.plan_sha256 !== input.approvedPlanSha256 ||
        existing.source_fingerprint_sha256 !== op.source_fingerprint_sha256 ||
        existing.result_fingerprint_sha256 !== expectedResultFingerprint(op))
      throw new Error("Conflicting idempotency ledger entry");
    return {status:"already-applied", operationId:op.operation_id};
  }
  const checkpoint = await input.db.prepare(`SELECT next_index, version
    FROM wordpress_archive_checkpoint WHERE plan_sha256 = ? AND phase = ?`)
    .bind(input.approvedPlanSha256, String(op.phase))
    .first<{next_index:number;version:number}>();
  if (checkpoint?.next_index !== input.expectedCheckpointIndex ||
      checkpoint.version !== input.expectedCheckpointVersion)
    throw new Error("Stale or missing optimistic checkpoint");
  const guard = `EXISTS (SELECT 1 FROM wordpress_archive_ledger WHERE operation_id = ?)`;
  const targetId = typeof op.target_id === "string" ? op.target_id : null;
  // A reconcile attaches provenance to the CURRENT approved CMS identity only
  // while that identity is exactly what the plan froze: same primary path
  // owner, same published head revision, same draft version, not trashed.
  // RECONCILE_CASE is provenance-only in a different, looser sense: it never
  // requires the existing Case's content/draft-version/head-revision to
  // match anything frozen at plan time — only that the target Case is still
  // published, not trashed, and still owns the approved primary path. See
  // apply-driver.ts's reconcileCaseTargetChange for the equivalent
  // pre-apply live guard.
  const statements = [
    op.operation === "RECONCILE_EXACT"
      ? ledgerInsert(input, targetId, "reconciled", {sql: `EXISTS (SELECT 1
          FROM article_publication_head h
          JOIN article_drafts d ON d.content_id = h.content_id
          JOIN canonical_urls u ON u.content_id = h.content_id
          WHERE h.content_id = ? AND h.revision_id = ? AND d.version = ?
            AND d.trashed_at IS NULL AND u.canonical_path = ? AND u.is_primary = 1)`,
        values: [targetId, op.expected_head_revision_id, op.expected_draft_version, op.target_path]})
      : op.operation === "RECONCILE_CASE"
        ? ledgerInsert(input, targetId, "reconciled", {sql: `EXISTS (SELECT 1
            FROM case_publication_head h
            JOIN case_drafts d ON d.content_id = h.content_id
            JOIN case_canonical_urls u
              ON u.content_id = h.content_id AND u.is_primary = 1
            WHERE h.content_id = ?
              AND d.trashed_at IS NULL
              AND u.canonical_path = ?)`,
          values: [targetId, op.target_path]})
        : op.operation === "CREATE_CASE"
          ? ledgerInsert(input, targetId, "staged", {sql: `NOT EXISTS (
              SELECT 1 FROM cases WHERE content_id = ?
            ) AND NOT EXISTS (
              SELECT 1 FROM canonical_urls WHERE canonical_path IN (?, ?)
            ) AND NOT EXISTS (
              SELECT 1 FROM organization_canonical_urls WHERE canonical_path IN (?, ?)
            ) AND NOT EXISTS (
              SELECT 1 FROM case_canonical_urls WHERE canonical_path IN (?, ?)
            ) AND NOT EXISTS (
              SELECT 1 FROM event_canonical_urls WHERE canonical_path IN (?, ?)
            ) AND NOT EXISTS (
              SELECT 1 FROM wordpress_historical_pages WHERE proposed_archive_path IN (?, ?)
            )`,
            values: [targetId,
              op.target_path, `${String(op.target_path)}/`,
              op.target_path, `${String(op.target_path)}/`,
              op.target_path, `${String(op.target_path)}/`,
              op.target_path, `${String(op.target_path)}/`,
              op.target_path, `${String(op.target_path)}/`]})
          : ledgerInsert(input, targetId),
  ];
  if (op.operation === "MEDIA_UPLOAD" || op.operation === "ASSET_ARCHIVE") {
    const asset = await ensureAsset(input);
    statements.push(input.db.prepare(`INSERT INTO wordpress_archive_assets
      (asset_key, wordpress_media_id, variant_role, source_url, original_filename,
       sha256, object_key, byte_size, mime_type, width, height, disposition,
       metadata_json, imported_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard}`)
      .bind(op.source_key, op.wordpress_attachment_id ?? null,
        op.variant_role ?? "direct", String(op.url), String(op.filename),
        op.sha256, asset.objectKey, op.byte_size, asset.mime,
        asset.width, asset.height, asset.disposition,
        JSON.stringify(op.metadata ?? {}), input.now, op.operation_id));
  } else if (op.operation === "HISTORICAL_PAGE_IMPORT") {
    if (op.source_key.startsWith("wordpress:portfolio:")) {
      const portfolio = verifyPortfolioSource(input, op);
      statements.push(input.db.prepare(`INSERT INTO wordpress_archive_documents
        (source_key, source_type, wordpress_id, source_url, original_slug,
         original_published_at, original_modified_at, extracted_at,
         source_fingerprint_sha256, snapshot_fingerprint_sha256,
         raw_rest_json, rendered_html, media_relationships_json,
         target_kind, target_id, imported_at)
        SELECT ?, 'portfolio_page', NULL, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?,
          'historical-page', ?, ? WHERE ${guard}`)
        .bind(op.source_key,portfolio.sourceUrl,portfolio.slug,op.extracted_at,
          op.source_fingerprint_sha256,input.plan.new_source_fingerprint_sha256,
          JSON.stringify(portfolio.payload),portfolio.html,relationshipsJson(op),
          op.target_id,input.now,op.operation_id));
      statements.push(input.db.prepare(`INSERT INTO wordpress_historical_pages
        (source_key, legacy_url, title, proposed_archive_path, created_at)
        SELECT ?, ?, ?, ?, ? WHERE ${guard}`)
        .bind(op.source_key,portfolio.sourceUrl,op.title,op.target_path,
          input.now,op.operation_id));
      statements.push(input.db.prepare(`INSERT INTO wordpress_archive_url_sources
        (legacy_url, source_key, target_kind, target_id, imported_at)
        SELECT ?, ?, 'historical-page', ?, ? WHERE ${guard}`)
        .bind(portfolio.sourceUrl,op.source_key,op.target_id,input.now,
          op.operation_id));
    } else {
      const page = input.sourcePayload as (Record<string,unknown> & {
        id:number;type:string;link:string;slug:string;date_gmt:string;
        modified_gmt:string;content:{rendered:string}
      }) | undefined;
      if (!page || page.type!=="page")
        throw new Error("Historical Page source missing");
      verifySource(op, page);
      const sourceUrl = String(page.link);
      statements.push(input.db.prepare(`INSERT INTO wordpress_archive_documents
        (source_key, source_type, wordpress_id, source_url, original_slug,
         original_published_at, original_modified_at, extracted_at,
         source_fingerprint_sha256, snapshot_fingerprint_sha256,
         raw_rest_json, rendered_html, media_relationships_json,
         target_kind, target_id, imported_at)
        SELECT ?, 'page', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          'historical-page', ?, ? WHERE ${guard}`)
        .bind(op.source_key,page.id,sourceUrl,page.slug,page.date_gmt,
          page.modified_gmt,op.extracted_at,op.source_fingerprint_sha256,
          input.plan.new_source_fingerprint_sha256,JSON.stringify(page),
          page.content.rendered,relationshipsJson(op),op.target_id,
          input.now,op.operation_id));
      statements.push(input.db.prepare(`INSERT INTO wordpress_historical_pages
        (source_key, legacy_url, title, proposed_archive_path, created_at)
        SELECT ?, ?, ?, ?, ? WHERE ${guard}`)
        .bind(op.source_key,sourceUrl,op.title,op.target_path,input.now,
          op.operation_id));
      statements.push(input.db.prepare(`INSERT INTO wordpress_archive_url_sources
        (legacy_url, source_key, target_kind, target_id, imported_at)
        SELECT ?, ?, 'historical-page', ?, ? WHERE ${guard}`)
        .bind(sourceUrl,op.source_key,op.target_id,input.now,op.operation_id));
    }
  } else if (op.operation === "CREATE_CASE") {
    const portfolio = verifyPortfolioSource(input, op);
    const slug = String(op.case_slug);
    const title = String(op.title);
    if (portfolio.slug !== slug ||
        op.target_path !== `/cases/${slug}` ||
        targetId !== `wp-portfolio-case:${slug}`)
      throw new Error("Portfolio Case identity differs from approved plan");

    const metadata = {
      title,
      slug,
      organizationRefs: [],
      eventIds: [],
    };
    const document = { version: 2, blocks: [] };

    statements.push(input.db.prepare(`INSERT INTO cases
      (content_id, created_at)
      SELECT ?, ? WHERE ${guard}`)
      .bind(targetId,input.now,op.operation_id));
    statements.push(input.db.prepare(`INSERT INTO case_drafts
      (content_id, version, metadata_json, document_json, created_at, updated_at)
      SELECT ?, 1, ?, ?, ?, ? WHERE ${guard}`)
      .bind(targetId,JSON.stringify(metadata),JSON.stringify(document),
        input.now,input.now,op.operation_id));
    statements.push(input.db.prepare(`INSERT INTO case_canonical_urls
      (canonical_path, content_id, is_primary, reserved_at)
      SELECT ?, ?, 1, ? WHERE ${guard}`)
      .bind(op.target_path,targetId,input.now,op.operation_id));
    statements.push(input.db.prepare(`INSERT INTO wordpress_archive_documents
      (source_key, source_type, wordpress_id, source_url, original_slug,
       original_published_at, original_modified_at, extracted_at,
       source_fingerprint_sha256, snapshot_fingerprint_sha256,
       raw_rest_json, rendered_html, media_relationships_json,
       target_kind, target_id, imported_at)
      SELECT ?, 'portfolio_page', NULL, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?,
        'case', ?, ? WHERE ${guard}`)
      .bind(op.source_key,portfolio.sourceUrl,portfolio.slug,op.extracted_at,
        op.source_fingerprint_sha256,input.plan.new_source_fingerprint_sha256,
        JSON.stringify(portfolio.payload),portfolio.html,relationshipsJson(op),
        targetId,input.now,op.operation_id));
    statements.push(input.db.prepare(`INSERT INTO wordpress_archive_url_sources
      (legacy_url, source_key, target_kind, target_id, imported_at)
      SELECT ?, ?, 'case', ?, ? WHERE ${guard}`)
      .bind(portfolio.sourceUrl,op.source_key,targetId,input.now,
        op.operation_id));
  } else if (op.operation === "CREATE" && op.entity === "taxonomy") {
    const term = input.sourcePayload as (Record<string,unknown> & {id:number;
      name:string;slug:string;link:string;count:number}) | undefined;
    if (!term) throw new Error("Taxonomy source missing");
    verifySource(op, term);
    statements.push(input.db.prepare(`INSERT INTO wordpress_archive_terms
      (taxonomy, wordpress_term_id, name, slug, source_url, source_count,
       source_fingerprint_sha256, metadata_json)
      SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard}`)
      .bind(op.taxonomy,term.id,term.name,term.slug,term.link,term.count,
       op.source_fingerprint_sha256, JSON.stringify(term), op.operation_id));
  } else if (op.operation === "CREATE" && op.entity === "release") {
    const post = input.sourcePayload as WordPressPost | undefined;
    if (!post || post.type !== "post") throw new Error("WordPress post source missing");
    verifySource(op, post);
    if (op.target_path !== `/releases/${post.slug}`)
      throw new Error("Unapproved or rewritten WordPress release path");
    const targetId = String(op.target_id);
    const relationships = relationshipsJson(op);
    const rev = await buildWordpressArticleRevision({post, contentId:targetId,
      revisionId:String(op.revision_id),plainTitle:String(op.plain_title),
      sourceFingerprint:op.source_fingerprint_sha256,
      snapshotFingerprint:input.plan.new_source_fingerprint_sha256,
      extractedAt:String(op.extracted_at)});
    const draftMeta = {title:rev.article.title,editorialDate:rev.article.editorialDate,
      organizationRefs:[],caseIds:[],eventIds:[],taxonomyRefs:[]};
    statements.push(input.db.prepare(`INSERT INTO articles(content_id,kind,created_at)
      SELECT ?, 'release', ? WHERE ${guard}`).bind(targetId,input.now,op.operation_id));
    statements.push(input.db.prepare(`INSERT INTO canonical_urls
      (canonical_path, content_id, is_primary, reserved_at)
      SELECT ?, ?, 1, ? WHERE ${guard}`)
      .bind(op.target_path,targetId,input.now,op.operation_id));
    statements.push(input.db.prepare(`INSERT INTO article_drafts
      (content_id,version,kind,metadata_json,document_json,created_at,updated_at)
      SELECT ?, 1, 'release', ?, ?, ?, ? WHERE ${guard}`)
      .bind(targetId,JSON.stringify(draftMeta),JSON.stringify(rev.body.document),
        input.now,input.now,op.operation_id));
    statements.push(input.db.prepare(`INSERT INTO article_revisions
      (revision_id, content_id, article_json, document_json, trace_json,
       binding_json, normalization_status, metadata_fingerprint, body_fingerprint, created_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard}`)
      .bind(op.revision_id,targetId,JSON.stringify(rev.article),JSON.stringify(rev.body.document),
        JSON.stringify(rev.body.trace),JSON.stringify(rev.binding),
        rev.body.normalizationStatus,rev.binding.metadataFingerprint,
        rev.binding.bodyFingerprint,input.now,op.operation_id));
    statements.push(input.db.prepare(`INSERT INTO wordpress_archive_documents
      (source_key, source_type, wordpress_id, source_url, original_slug,
       original_published_at, original_modified_at, extracted_at,
       source_fingerprint_sha256, snapshot_fingerprint_sha256,
       raw_rest_json, rendered_html, media_relationships_json, target_kind, target_id, imported_at)
      SELECT ?, 'post', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'article', ?, ?
      WHERE ${guard}`).bind(op.source_key,post.id,post.link,post.slug,
        post.date_gmt,post.modified_gmt,op.extracted_at,op.source_fingerprint_sha256,
        input.plan.new_source_fingerprint_sha256,JSON.stringify(post),
        post.content.rendered,relationships,targetId,input.now,op.operation_id));
    statements.push(input.db.prepare(`INSERT INTO wordpress_archive_url_sources
      (legacy_url, source_key, target_kind, target_id, imported_at)
      SELECT ?, ?, 'article', ?, ? WHERE ${guard}`)
      .bind(post.link,op.source_key,targetId,input.now,op.operation_id));
    for (const category of post.categories)
      statements.push(input.db.prepare(`INSERT INTO wordpress_archive_document_terms
        (source_key,taxonomy,wordpress_term_id)
        SELECT ?, 'category', ? WHERE ${guard}`)
        .bind(op.source_key,category,op.operation_id));
    for (const tag of post.tags)
      statements.push(input.db.prepare(`INSERT INTO wordpress_archive_document_terms
        (source_key,taxonomy,wordpress_term_id)
        SELECT ?, 'post_tag', ? WHERE ${guard}`)
        .bind(op.source_key,tag,op.operation_id));
  } else if (op.operation === "RECONCILE_EXACT") {
    // Provenance only. The approved CMS article, its drafts, revisions, URL
    // and publication pointer are never written: richer/newer CMS content is
    // not overwritten to mirror old WordPress HTML, and nothing is duplicated.
    const post = input.sourcePayload as WordPressPost | undefined;
    if (!post || post.type !== "post") throw new Error("WordPress post source missing");
    verifySource(op, post);
    if (post.link !== op.source_url || post.slug !== op.slug)
      throw new Error("WordPress source identity differs from approved reconcile");
    statements.push(input.db.prepare(`INSERT INTO wordpress_archive_documents
      (source_key, source_type, wordpress_id, source_url, original_slug,
       original_published_at, original_modified_at, extracted_at,
       source_fingerprint_sha256, snapshot_fingerprint_sha256,
       raw_rest_json, rendered_html, media_relationships_json, target_kind, target_id, imported_at)
      SELECT ?, 'post', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'article', ?, ?
      WHERE ${guard}`).bind(op.source_key,post.id,post.link,post.slug,
        post.date_gmt,post.modified_gmt,op.extracted_at,op.source_fingerprint_sha256,
        input.plan.new_source_fingerprint_sha256,JSON.stringify(post),
        post.content.rendered,relationshipsJson(op),targetId,input.now,op.operation_id));
    statements.push(input.db.prepare(`INSERT INTO wordpress_archive_url_sources
      (legacy_url, source_key, target_kind, target_id, imported_at)
      SELECT ?, ?, 'article', ?, ? WHERE ${guard}`)
      .bind(post.link,op.source_key,targetId,input.now,op.operation_id));
    for (const [taxonomy, ids] of [["category", post.categories], ["post_tag", post.tags]] as const)
      for (const id of ids)
        statements.push(input.db.prepare(`INSERT INTO wordpress_archive_document_terms
          (source_key,taxonomy,wordpress_term_id)
          SELECT ?, ?, ? WHERE ${guard}`)
          .bind(op.source_key,taxonomy,id,op.operation_id));
  } else if (op.operation === "RECONCILE_CASE") {
    const portfolio = verifyPortfolioSource(input, op);
    statements.push(input.db.prepare(`INSERT INTO wordpress_archive_documents
      (source_key, source_type, wordpress_id, source_url, original_slug,
       original_published_at, original_modified_at, extracted_at,
       source_fingerprint_sha256, snapshot_fingerprint_sha256,
       raw_rest_json, rendered_html, media_relationships_json,
       target_kind, target_id, imported_at)
      SELECT ?, 'portfolio_page', NULL, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?,
        'case', ?, ? WHERE ${guard}`)
      .bind(op.source_key,portfolio.sourceUrl,portfolio.slug,op.extracted_at,
        op.source_fingerprint_sha256,input.plan.new_source_fingerprint_sha256,
        JSON.stringify(portfolio.payload),portfolio.html,relationshipsJson(op),
        targetId,input.now,op.operation_id));
    statements.push(input.db.prepare(`INSERT INTO wordpress_archive_url_sources
      (legacy_url, source_key, target_kind, target_id, imported_at)
      SELECT ?, ?, 'case', ?, ? WHERE ${guard}`)
      .bind(portfolio.sourceUrl,op.source_key,targetId,input.now,
        op.operation_id));
  } else throw new Error("Unsupported import operation");
  statements.push(checkpointAdvance(input));
  await input.db.batch(statements);
  const result = await readExisting(input.db,op);
  if (!result || result.result_fingerprint_sha256 !== expectedResultFingerprint(op))
    throw new Error("Optimistic gate rejected mutation; no ledger entry created");
  // Publication is separate: never insert article_publication_head/events.
  return {status:"applied",operationId:op.operation_id};
}
