/**
 * Operator CLI for the EXTERNAL CDN MEDIA SNAPSHOT (Slice A).
 *
 * Deliberately separate from article hydration (apply-cli.ts): this tool
 * only ever writes `wordpress_archive_assets` rows for inline images that
 * were embedded via a directly-linked external URL rather than a
 * WordPress Media Library attachment. It never touches `article_drafts`
 * or any other CMS table — restoring the missing inline images into a
 * Release's document is a SEPARATE, later hydration-correction plan, not
 * part of this tool.
 *
 *   prepare    ZERO PRODUCTION WRITE: reads the immutable
 *              wordpress_archive_documents.rendered_html for --content-id
 *              (production READ-ONLY), extracts every external <img> on
 *              the expected host in source order, fetches each one's
 *              bytes read-only over the network (bounded, strict timeout,
 *              never trusting the response's declared Content-Type or the
 *              URL's file extension), sniffs the real MIME/dimensions
 *              from those bytes, and freezes everything into a plan
 *              written to --out. Refuses to overwrite an existing --out
 *              path (see refuseIfPlanPathExists).
 *   apply      Bounded write: for each plan item, if a matching
 *              wordpress_archive_assets row already exists it is verified
 *              and treated as a safe no-op; if it exists with DIFFERENT
 *              metadata this refuses closed (never overwrites — the
 *              table's own DB triggers would refuse an UPDATE anyway);
 *              only a genuinely missing row triggers an R2 put followed
 *              by a D1 insert (R2 before D1, matching this codebase's
 *              existing archival ordering).
 *   postflight ZERO-WRITE: re-reads each row from D1 and confirms source
 *              URL, hash, size, MIME, dimensions, and disposition all
 *              match the frozen plan exactly.
 *
 * Required: --content-id + --out (prepare); --plan + --confirm-plan
 * (apply/postflight); --max-operations required for apply. No prompt, no
 * environment variable, no prefix — same confirmation discipline as
 * apply-cli.ts.
 */
import { readFileSync, writeFileSync } from "node:fs";
import {
  createProductionReadOnlyD1,
  PRODUCTION_ACCOUNT_ID,
  PRODUCTION_D1_CONFIG_PATH,
  PRODUCTION_DATABASE_NAME,
} from "../release-import/wrangler-d1-readonly.ts";
import { createWranglerD1, createWranglerR2 } from "../organization-portfolio-2026-09-24/wrangler-transport.ts";
import { verifyProductionTargetIdentity } from "../wordpress-public-archive/target-identity.ts";
import { extractExternalInlineImages, type ExternalInlineImageRef } from "./external-media-extract.ts";
import {
  buildExternalSnapshotPlan,
  canonicalJson,
  EXTERNAL_MEDIA_HOST,
  MAX_FETCH_BYTES,
  readApprovedExternalSnapshotPlan,
  refuseIfPlanPathExists,
  sha256,
  type ExternalSnapshotPlan,
  type ExternalSnapshotPlanItem,
} from "./external-media-snapshot-core.ts";
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";

const MODES = ["prepare", "apply", "postflight"] as const;
type Mode = (typeof MODES)[number];
const FLAGS = ["--content-id", "--out", "--plan", "--confirm-plan", "--max-operations", "--report", "--fetch-timeout-ms"] as const;

type CliArgs = {
  mode: Mode;
  contentId: string | null;
  out: string | null;
  plan: string | null;
  confirmPlan: string | null;
  maxOperations: number;
  report: string | null;
  fetchTimeoutMs: number;
};

export function parseArgs(argv: readonly string[]): CliArgs {
  const [mode, ...rest] = argv;
  if (!MODES.includes(mode as Mode)) throw new Error(`usage: external-media-snapshot-cli.ts <${MODES.join("|")}> …`);
  const values = new Map<string, string>();
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i]!;
    if (!FLAGS.includes(flag as (typeof FLAGS)[number])) throw new Error(`Unknown flag ${flag}`);
    const value = rest[++i];
    if (value === undefined || value.startsWith("--")) throw new Error(`${flag} requires a value`);
    if (values.has(flag)) throw new Error(`${flag} given twice`);
    values.set(flag, value);
  }
  const m = mode as Mode;
  if (m === "prepare" && !values.get("--content-id")) throw new Error("prepare requires --content-id");
  if (m === "prepare" && !values.get("--out")) throw new Error("prepare requires --out");
  if ((m === "apply" || m === "postflight") && !values.get("--plan")) throw new Error(`${m} requires --plan`);
  const confirmPlan = values.get("--confirm-plan") ?? null;
  if (confirmPlan && !/^[a-f0-9]{64}$/.test(confirmPlan))
    throw new Error("--confirm-plan must be the full 64-hex plan SHA-256 (no prefix)");
  if ((m === "apply" || m === "postflight") && !confirmPlan) throw new Error(`${m} requires --confirm-plan`);
  const rawMax = values.get("--max-operations");
  if (m === "apply" && rawMax === undefined) throw new Error("apply requires an explicit --max-operations");
  const maxOperations = rawMax === undefined ? 4 : Number(rawMax);
  if (!Number.isInteger(maxOperations) || maxOperations < 1 || maxOperations > 4)
    throw new Error("--max-operations must be an integer between 1 and 4 (this Slice never touches more than the 4 known items)");
  const fetchTimeoutMs = Number(values.get("--fetch-timeout-ms") ?? "15000");
  if (!Number.isInteger(fetchTimeoutMs) || fetchTimeoutMs < 1000 || fetchTimeoutMs > 60_000)
    throw new Error("--fetch-timeout-ms must be an integer between 1000 and 60000");
  return {
    mode: m,
    contentId: values.get("--content-id") ?? null,
    out: values.get("--out") ?? null,
    plan: values.get("--plan") ?? null,
    confirmPlan,
    maxOperations,
    report: values.get("--report") ?? null,
    fetchTimeoutMs,
  };
}

async function readOnlyContext() {
  await verifyProductionTargetIdentity(process.cwd());
  const db = await createProductionReadOnlyD1(process.cwd(), { timeoutMs: 60_000 });
  return { db };
}

/**
 * Bounded, read-only fetch: HEAD preflight, then a GET capped at
 * MAX_FETCH_BYTES (aborts mid-stream rather than trusting Content-Length
 * alone — a server can lie about that header), a strict per-request
 * timeout, and `redirect: "error"` so a redirected URL is refused rather
 * than silently followed somewhere else. Content-Type is read for
 * diagnostics only — sniffing the real bytes is the only thing this tool
 * trusts (see external-media-snapshot-core.ts's buildExternalSnapshotPlan).
 */
async function fetchBoundedBytes(url: string, timeoutMs: number): Promise<Uint8Array> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const head = await fetch(url, { method: "HEAD", redirect: "error", signal: controller.signal });
    if (!head.ok) throw new Error(`HEAD ${url} returned ${head.status}`);
    const declaredLength = head.headers.get("content-length");
    if (declaredLength && Number(declaredLength) > MAX_FETCH_BYTES)
      throw new Error(`${url} declares Content-Length ${declaredLength}, over the ${MAX_FETCH_BYTES}-byte ceiling`);

    const response = await fetch(url, { method: "GET", redirect: "error", signal: controller.signal });
    if (!response.ok) throw new Error(`GET ${url} returned ${response.status}`);
    if (!response.body) throw new Error(`GET ${url} returned no body`);
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_FETCH_BYTES) {
        await reader.cancel();
        throw new Error(`${url} exceeded the ${MAX_FETCH_BYTES}-byte ceiling mid-download`);
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return bytes;
  } finally {
    clearTimeout(timer);
  }
}

async function runPrepare(args: CliArgs): Promise<unknown> {
  const contentId = args.contentId!;
  const { db } = await readOnlyContext();
  const row = await db
    .prepare(`SELECT rendered_html FROM wordpress_archive_documents WHERE target_kind = 'article' AND target_id = ?`)
    .bind(contentId)
    .first<{ rendered_html: string }>();
  if (!row) throw new Error(`no wordpress_archive_documents row for ${contentId}`);
  const renderedHtml = row.rendered_html;
  const refs: ExternalInlineImageRef[] = extractExternalInlineImages(renderedHtml, EXTERNAL_MEDIA_HOST);
  if (refs.length !== 4)
    throw new Error(`expected exactly 4 external images on ${EXTERNAL_MEDIA_HOST} for ${contentId}, found ${refs.length}`);
  const ordinals = refs.map((r) => r.ordinal);
  if (JSON.stringify(ordinals) !== JSON.stringify([1, 2, 3, 4]))
    throw new Error(`external image ordinals for ${contentId} are not exactly [1,2,3,4]: ${JSON.stringify(ordinals)}`);

  const images = [];
  for (const ref of refs) {
    const bytes = await fetchBoundedBytes(ref.url, args.fetchTimeoutMs);
    images.push({ ordinal: ref.ordinal, url: ref.url, host: ref.host, caption: ref.caption, bytes });
  }
  const plan: ExternalSnapshotPlan = buildExternalSnapshotPlan({
    contentId,
    sourceArchiveRenderedHtmlHash: sha256(renderedHtml),
    images,
  });
  const bytes = new TextEncoder().encode(canonicalJson(plan, 2) + "\n");
  refuseIfPlanPathExists(args.out!);
  writeFileSync(args.out!, bytes);
  writeFileSync(`${args.out}.sha256`, `${sha256(bytes)}  ${args.out!.split("/").at(-1)}\n`);
  return { mode: "prepare", contentId, planSha256: sha256(bytes), items: plan.items.length };
}

export type ItemOutcome = { assetKey: string; ordinal: number; outcome: "no-op" | "written" };

type ArchiveAssetRow = {
  wordpress_media_id: number | null;
  variant_role: string;
  source_url: string;
  sha256: string;
  object_key: string;
  byte_size: number;
  mime_type: string;
  width: number | null;
  height: number | null;
  disposition: string;
};

/**
 * The actual write logic, parameterized over `db`/`r2` so it's directly
 * unit-testable against a real local D1+R2 pair (tests/helpers/local-media.ts)
 * with no wrangler subprocess involved — the CLI's `runApply` below is a
 * thin wrapper supplying the real production-backed transports.
 */
export async function applyExternalSnapshotPlan(
  db: D1Database,
  r2: import("../../src/server/editorial/db/r2-types.ts").R2Bucket,
  plan: ExternalSnapshotPlan,
  options: { maxOperations: number; fetchTimeoutMs: number; fetchBytes?: (url: string, timeoutMs: number) => Promise<Uint8Array> },
): Promise<{ mode: "apply"; contentId: string; results: ItemOutcome[] }> {
  if (plan.items.length > options.maxOperations)
    throw new Error(`plan has ${plan.items.length} items, over --max-operations ${options.maxOperations}`);
  const fetchBytes = options.fetchBytes ?? fetchBoundedBytes;

  const results: ItemOutcome[] = [];
  for (const item of plan.items) {
    const existing = await db
      .prepare(
        `SELECT wordpress_media_id, variant_role, source_url, sha256, object_key, byte_size, mime_type, width, height, disposition
         FROM wordpress_archive_assets WHERE asset_key = ?`,
      )
      .bind(item.assetKey)
      .first<ArchiveAssetRow>();

    if (existing) {
      const mismatch =
        existing.wordpress_media_id !== null ||
        existing.variant_role !== "direct" ||
        existing.source_url !== item.sourceUrl ||
        existing.sha256 !== item.sha256 ||
        existing.object_key !== item.objectKey ||
        existing.byte_size !== item.byteSize ||
        existing.mime_type !== item.mimeType ||
        existing.width !== item.width ||
        existing.height !== item.height ||
        existing.disposition !== item.disposition;
      if (mismatch)
        throw new Error(
          `REFUSED: asset_key ${item.assetKey} already exists with conflicting metadata — refusing to overwrite (immutable archive row)`,
        );
      results.push({ assetKey: item.assetKey, ordinal: item.ordinal, outcome: "no-op" });
      continue;
    }

    // R2 before D1 — matches this codebase's existing archival ordering
    // (tools/wordpress-public-archive/apply-one.ts's ensureAsset): a D1
    // row must never claim bytes exist when the R2 write didn't happen.
    const bytes = await fetchBytes(item.sourceUrl, options.fetchTimeoutMs);
    const rehash = sha256(bytes);
    if (rehash !== item.sha256)
      throw new Error(
        `REFUSED: re-fetched bytes for ${item.sourceUrl} hash to ${rehash}, not the frozen plan's ${item.sha256} — the external source changed since prepare`,
      );
    const old = await r2.get(item.objectKey);
    if (old) {
      const existingBytes = new Uint8Array(await new Response(old.body).arrayBuffer());
      if (sha256(existingBytes) !== item.sha256 || existingBytes.length !== item.byteSize)
        throw new Error(`REFUSED: existing R2 object at ${item.objectKey} has conflicting bytes`);
    } else {
      await r2.put(item.objectKey, bytes, { httpMetadata: { contentType: item.mimeType } });
    }

    const now = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO wordpress_archive_assets
           (asset_key, wordpress_media_id, variant_role, source_url, original_filename,
            sha256, object_key, byte_size, mime_type, width, height, disposition,
            metadata_json, imported_at)
         VALUES (?, NULL, 'direct', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        item.assetKey,
        item.sourceUrl,
        item.sourceUrl.split("/").at(-1) ?? item.assetKey,
        item.sha256,
        item.objectKey,
        item.byteSize,
        item.mimeType,
        item.width,
        item.height,
        item.disposition,
        JSON.stringify({
          sourceContentId: plan.contentId,
          ordinal: item.ordinal,
          externalOriginHost: item.host,
          caption: item.caption,
          provenance: `snapshot of external source URL ${item.sourceUrl}, never a WordPress Media Library attachment`,
        }),
        now,
      )
      .run();
    results.push({ assetKey: item.assetKey, ordinal: item.ordinal, outcome: "written" });
  }
  return { mode: "apply", contentId: plan.contentId, results };
}

export type PostflightCheck = { assetKey: string; ordinal: number; exists: boolean; rowMatch: boolean; r2BytesMatch: boolean | null };

/**
 * ZERO-WRITE: re-reads each row from D1 and its bytes from R2, confirming
 * everything matches the frozen plan exactly. Parameterized the same way
 * as applyExternalSnapshotPlan for the same reason — direct testability
 * against a real local D1+R2 pair.
 */
export async function postflightExternalSnapshotPlan(
  db: D1Database,
  r2: import("../../src/server/editorial/db/r2-types.ts").R2Bucket,
  plan: ExternalSnapshotPlan,
): Promise<{ mode: "postflight"; contentId: string; totalItems: number; allMatch: boolean; checks: PostflightCheck[] }> {
  const checks: PostflightCheck[] = [];
  for (const item of plan.items) {
    const row = await db
      .prepare(
        `SELECT wordpress_media_id, variant_role, source_url, sha256, object_key, byte_size, mime_type, width, height, disposition
         FROM wordpress_archive_assets WHERE asset_key = ?`,
      )
      .bind(item.assetKey)
      .first<ArchiveAssetRow>();
    const rowMatch =
      !!row &&
      row.wordpress_media_id === null &&
      row.variant_role === "direct" &&
      row.source_url === item.sourceUrl &&
      row.sha256 === item.sha256 &&
      row.object_key === item.objectKey &&
      row.byte_size === item.byteSize &&
      row.mime_type === item.mimeType &&
      row.width === item.width &&
      row.height === item.height &&
      row.disposition === "renderable";
    let r2BytesMatch: boolean | null = null;
    if (rowMatch) {
      const object = await r2.get(item.objectKey);
      r2BytesMatch = !!object && sha256(new Uint8Array(await new Response(object.body).arrayBuffer())) === item.sha256;
    }
    checks.push({ assetKey: item.assetKey, ordinal: item.ordinal, exists: !!row, rowMatch, r2BytesMatch });
  }
  const allMatch = checks.every((c) => c.rowMatch && c.r2BytesMatch === true);
  return { mode: "postflight", contentId: plan.contentId, totalItems: plan.items.length, allMatch, checks };
}

async function runApply(args: CliArgs): Promise<unknown> {
  const planBytesRaw = readFileSync(args.plan!);
  const plan = readApprovedExternalSnapshotPlan(planBytesRaw, args.confirmPlan!);
  const target = {
    wranglerBinPath: `${process.cwd()}/node_modules/.bin/wrangler`,
    configPath: `${process.cwd()}/${PRODUCTION_D1_CONFIG_PATH}`,
    accountId: PRODUCTION_ACCOUNT_ID,
    databaseName: PRODUCTION_DATABASE_NAME,
    bucketName: "mm-editorial-production-media",
    timeoutMs: 120_000,
  };
  return applyExternalSnapshotPlan(createWranglerD1(target), createWranglerR2(target), plan, {
    maxOperations: args.maxOperations,
    fetchTimeoutMs: args.fetchTimeoutMs,
  });
}

async function runPostflight(args: CliArgs): Promise<unknown> {
  const planBytesRaw = readFileSync(args.plan!);
  const plan = readApprovedExternalSnapshotPlan(planBytesRaw, args.confirmPlan!);
  const { db } = await readOnlyContext();
  const target = {
    wranglerBinPath: `${process.cwd()}/node_modules/.bin/wrangler`,
    configPath: `${process.cwd()}/${PRODUCTION_D1_CONFIG_PATH}`,
    accountId: PRODUCTION_ACCOUNT_ID,
    databaseName: PRODUCTION_DATABASE_NAME,
    bucketName: "mm-editorial-production-media",
    timeoutMs: 120_000,
  };
  return postflightExternalSnapshotPlan(db, createWranglerR2(target), plan);
}

async function main(argv: readonly string[]): Promise<number> {
  const args = parseArgs(argv);
  const report =
    args.mode === "prepare" ? await runPrepare(args) : args.mode === "apply" ? await runApply(args) : await runPostflight(args);
  const text = JSON.stringify(report, null, 2) + "\n";
  if (args.report) writeFileSync(args.report, text);
  process.stdout.write(text);
  return 0;
}

if (process.argv[1] && process.argv[1].endsWith("external-media-snapshot-cli.ts"))
  process.exitCode = await main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(`REFUSED: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  });
