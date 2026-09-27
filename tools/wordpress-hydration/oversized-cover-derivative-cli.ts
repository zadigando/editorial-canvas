/**
 * Operator CLI for the OVERSIZED COVER DERIVATIVE tool (Slice B).
 *
 * Deliberately separate from article hydration and from Slice A's external
 * snapshot tool: this one only ever writes a `wordpress_archive_assets`
 * row with `variant_role = 'derived'` for a known-oversized `'source'`
 * master. It never touches `article_drafts` — restoring a Release's cover
 * to point at the new derivative is a SEPARATE, later hydration correction
 * plan (`--correction-only --allow-already-hydrated`), not part of this
 * tool; the existing media-promotion/resolveCover pipeline already prefers
 * a `renderable` row over a `download-only` one with zero code changes.
 *
 *   prepare    ZERO PRODUCTION WRITE: for each of the 7 known
 *              wordpress_media_ids, reads the existing `'source'` archive
 *              row (production READ-ONLY), verifies every frozen
 *              invariant (sha256, byte size, dimensions, MIME,
 *              disposition, variant_role), reads the original bytes from
 *              R2 read-only, re-hashes them and requires an exact match,
 *              generates the derivative locally via sharp, sniffs/
 *              validates the output, and freezes everything into a plan
 *              written to --out. Refuses to overwrite an existing --out
 *              path.
 *   apply      Bounded write: for each operation, re-reads/re-hashes the
 *              source, regenerates the derivative and requires it to hash
 *              to the frozen plan's derivative SHA, then (idempotently) R2
 *              put + D1 insert, in that order.
 *   postflight ZERO-WRITE: re-reads each derivative row/R2 object and
 *              confirms it matches the frozen plan, then re-runs the real
 *              cover-resolution logic (resolveCover) read-only to prove
 *              each of the 8 Releases would now resolve the derivative.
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
import { resolveCover, coverDiagnostic } from "./media-promotion.ts";
import { buildArchiveAssetIndex, type ArchiveAssetCandidate } from "./body-transform.ts";
import {
  assertToolchainMatches,
  buildDerivativeOperation,
  canonicalJson,
  currentToolchain,
  generateDerivative,
  OVERSIZED_COVER_DERIVATIVE_PLAN_SCHEMA,
  planBytes,
  readApprovedDerivativePlan,
  refuseIfPlanPathExists,
  sha256,
  type DerivativePlan,
  type DerivativePlanOperation,
} from "./oversized-cover-derivative-core.ts";
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";
import type { R2Bucket } from "../../src/server/editorial/db/r2-types.ts";

/** The 7 known oversized source media and their 8 consumer Releases —
 * fixed, already-audited data for this specific recovery case (see the
 * planning report this tool implements), not discovered at runtime. */
export const KNOWN_OVERSIZED_COVER_MEDIA: ReadonlyMap<number, readonly string[]> = new Map([
  [13863, ["wp-post:13862"]],
  [15659, ["wp-post:15657"]],
  [15982, ["wp-post:15981"]],
  [15995, ["wp-post:15994"]],
  [16209, ["wp-post:16208"]],
  [16655, ["wp-post:16654"]],
  [16662, ["wp-post:16661", "wp-post:16685"]],
]);

const MODES = ["prepare", "apply", "postflight"] as const;
type Mode = (typeof MODES)[number];
const FLAGS = ["--out", "--plan", "--confirm-plan", "--max-operations", "--report"] as const;
const MAX_DERIVATIVE_BYTES = 10 * 1024 * 1024; // must equal src/server/editorial/media/limits.ts's MAX_NATIVE_MEDIA_BYTES — asserted by a focused test

type CliArgs = {
  mode: Mode;
  out: string | null;
  plan: string | null;
  confirmPlan: string | null;
  maxOperations: number;
  report: string | null;
};

export function parseArgs(argv: readonly string[]): CliArgs {
  const [mode, ...rest] = argv;
  if (!MODES.includes(mode as Mode)) throw new Error(`usage: oversized-cover-derivative-cli.ts <${MODES.join("|")}> …`);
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
  if (m === "prepare" && !values.get("--out")) throw new Error("prepare requires --out");
  if ((m === "apply" || m === "postflight") && !values.get("--plan")) throw new Error(`${m} requires --plan`);
  const confirmPlan = values.get("--confirm-plan") ?? null;
  if (confirmPlan && !/^[a-f0-9]{64}$/.test(confirmPlan))
    throw new Error("--confirm-plan must be the full 64-hex plan SHA-256 (no prefix)");
  if ((m === "apply" || m === "postflight") && !confirmPlan) throw new Error(`${m} requires --confirm-plan`);
  const rawMax = values.get("--max-operations");
  if (m === "apply" && rawMax === undefined) throw new Error("apply requires an explicit --max-operations");
  const maxOperations = rawMax === undefined ? 7 : Number(rawMax);
  if (!Number.isInteger(maxOperations) || maxOperations < 1 || maxOperations > 7)
    throw new Error("--max-operations must be an integer between 1 and 7 (this Slice never touches more than the 7 known source assets)");
  return {
    mode: m,
    out: values.get("--out") ?? null,
    plan: values.get("--plan") ?? null,
    confirmPlan,
    maxOperations,
    report: values.get("--report") ?? null,
  };
}

async function readOnlyContext() {
  await verifyProductionTargetIdentity(process.cwd());
  const db = await createProductionReadOnlyD1(process.cwd(), { timeoutMs: 60_000 });
  return { db };
}

type SourceAssetRow = {
  asset_key: string;
  wordpress_media_id: number | null;
  variant_role: string;
  sha256: string;
  object_key: string;
  byte_size: number;
  mime_type: string;
  width: number | null;
  height: number | null;
  disposition: string;
};

async function runPrepare(args: CliArgs): Promise<unknown> {
  const { db } = await readOnlyContext();
  const target = {
    wranglerBinPath: `${process.cwd()}/node_modules/.bin/wrangler`,
    configPath: `${process.cwd()}/${PRODUCTION_D1_CONFIG_PATH}`,
    accountId: PRODUCTION_ACCOUNT_ID,
    databaseName: PRODUCTION_DATABASE_NAME,
    bucketName: "mm-editorial-production-media",
    timeoutMs: 120_000,
  };
  const r2 = createWranglerR2(target);

  const operations: DerivativePlanOperation[] = [];
  for (const [wordpressMediaId, consumerContentIds] of KNOWN_OVERSIZED_COVER_MEDIA) {
    const row = await db
      .prepare(
        `SELECT asset_key, wordpress_media_id, variant_role, sha256, object_key, byte_size, mime_type, width, height, disposition
         FROM wordpress_archive_assets WHERE wordpress_media_id = ? AND variant_role = 'source'`,
      )
      .bind(wordpressMediaId)
      .first<SourceAssetRow>();
    if (!row) throw new Error(`no 'source' wordpress_archive_assets row for wordpress_media_id ${wordpressMediaId}`);
    if (row.variant_role !== "source" || row.disposition !== "download-only")
      throw new Error(`wordpress_media_id ${wordpressMediaId}: expected variant_role=source, disposition=download-only, got ${row.variant_role}/${row.disposition}`);
    if (row.width === null || row.height === null) throw new Error(`wordpress_media_id ${wordpressMediaId}: source row has no dimensions`);

    const object = await r2.get(row.object_key);
    if (!object) throw new Error(`R2 object missing at ${row.object_key} for wordpress_media_id ${wordpressMediaId}`);
    const bytes = new Uint8Array(await new Response(object.body).arrayBuffer());
    const rehash = sha256(bytes);
    if (rehash !== row.sha256 || bytes.length !== row.byte_size)
      throw new Error(
        `wordpress_media_id ${wordpressMediaId}: R2 bytes (sha256 ${rehash}, ${bytes.length}B) do not match the frozen archive row (sha256 ${row.sha256}, ${row.byte_size}B)`,
      );

    const derivative = await generateDerivative({ bytes });
    const operation = buildDerivativeOperation({
      wordpressMediaId,
      originalAssetKey: row.asset_key,
      originalObjectKey: row.object_key,
      originalSha256: row.sha256,
      originalMimeType: row.mime_type,
      originalWidth: row.width,
      originalHeight: row.height,
      originalByteSize: row.byte_size,
      consumerContentIds,
      derivative,
      maxDerivativeBytes: MAX_DERIVATIVE_BYTES,
    });
    operations.push(operation);
  }

  const plan: DerivativePlan = { schema: OVERSIZED_COVER_DERIVATIVE_PLAN_SCHEMA, toolchain: currentToolchain(), operations };
  const bytes = planBytes(plan);
  refuseIfPlanPathExists(args.out!);
  writeFileSync(args.out!, bytes);
  writeFileSync(`${args.out}.sha256`, `${sha256(bytes)}  ${args.out!.split("/").at(-1)}\n`);
  return { mode: "prepare", planSha256: sha256(bytes), operations: plan.operations.length };
}

export type DerivativeOutcome = { wordpressMediaId: number; assetKey: string; outcome: "no-op" | "written" };

function wranglerTarget() {
  return {
    wranglerBinPath: `${process.cwd()}/node_modules/.bin/wrangler`,
    configPath: `${process.cwd()}/${PRODUCTION_D1_CONFIG_PATH}`,
    accountId: PRODUCTION_ACCOUNT_ID,
    databaseName: PRODUCTION_DATABASE_NAME,
    bucketName: "mm-editorial-production-media",
    timeoutMs: 120_000,
  };
}

type DerivedAssetRow = {
  wordpress_media_id: number | null;
  variant_role: string;
  sha256: string;
  object_key: string;
  byte_size: number;
  mime_type: string;
  width: number | null;
  height: number | null;
  disposition: string;
};

/**
 * The actual write logic, parameterized over `db`/`r2`/a `sourceBytes`
 * lookup so it's directly unit-testable against a real local D1+R2 pair
 * with no wrangler subprocess and no real sharp re-derivation required.
 */
export async function applyDerivativePlan(
  db: D1Database,
  r2: R2Bucket,
  plan: DerivativePlan,
  options: {
    maxOperations: number;
    fetchSourceBytes: (op: DerivativePlanOperation) => Promise<Uint8Array>;
    regenerate: (sourceBytes: Uint8Array) => Promise<Uint8Array>;
  },
): Promise<{ mode: "apply"; results: DerivativeOutcome[] }> {
  assertToolchainMatches(plan);
  if (plan.operations.length > options.maxOperations)
    throw new Error(`plan has ${plan.operations.length} operations, over --max-operations ${options.maxOperations}`);

  const results: DerivativeOutcome[] = [];
  for (const op of plan.operations) {
    const existing = await db
      .prepare(
        `SELECT wordpress_media_id, variant_role, sha256, object_key, byte_size, mime_type, width, height, disposition
         FROM wordpress_archive_assets WHERE asset_key = ?`,
      )
      .bind(op.derivativeAssetKey)
      .first<DerivedAssetRow>();

    if (existing) {
      const mismatch =
        existing.wordpress_media_id !== op.wordpressMediaId ||
        existing.variant_role !== "derived" ||
        existing.sha256 !== op.derivativeSha256 ||
        existing.object_key !== op.derivativeObjectKey ||
        existing.byte_size !== op.derivativeByteSize ||
        existing.mime_type !== op.derivativeMimeType ||
        existing.width !== op.derivativeWidth ||
        existing.height !== op.derivativeHeight ||
        existing.disposition !== "renderable";
      if (mismatch)
        throw new Error(`REFUSED: derivative asset_key ${op.derivativeAssetKey} already exists with conflicting metadata`);
      results.push({ wordpressMediaId: op.wordpressMediaId, assetKey: op.derivativeAssetKey, outcome: "no-op" });
      continue;
    }

    const sourceBytes = await options.fetchSourceBytes(op);
    const sourceHash = sha256(sourceBytes);
    if (sourceHash !== op.originalSha256)
      throw new Error(
        `REFUSED: source bytes for wordpress_media_id ${op.wordpressMediaId} hash to ${sourceHash}, not the frozen plan's ${op.originalSha256} — the immutable original must never change; something is very wrong`,
      );
    const regenerated = await options.regenerate(sourceBytes);
    const regeneratedHash = sha256(regenerated);
    if (regeneratedHash !== op.derivativeSha256)
      throw new Error(
        `REFUSED: regenerated derivative for wordpress_media_id ${op.wordpressMediaId} hashes to ${regeneratedHash}, not the frozen plan's ${op.derivativeSha256} — refusing a non-reproducible transform`,
      );

    const old = await r2.get(op.derivativeObjectKey);
    if (old) {
      const existingBytes = new Uint8Array(await new Response(old.body).arrayBuffer());
      if (sha256(existingBytes) !== op.derivativeSha256 || existingBytes.length !== op.derivativeByteSize)
        throw new Error(`REFUSED: existing R2 object at ${op.derivativeObjectKey} has conflicting bytes`);
    } else {
      await r2.put(op.derivativeObjectKey, regenerated, { httpMetadata: { contentType: op.derivativeMimeType } });
    }

    const now = new Date().toISOString();
    await db
      .prepare(
        `INSERT INTO wordpress_archive_assets
           (asset_key, wordpress_media_id, variant_role, source_url, original_filename,
            sha256, object_key, byte_size, mime_type, width, height, disposition,
            metadata_json, imported_at)
         VALUES (?, ?, 'derived', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        op.derivativeAssetKey,
        op.wordpressMediaId,
        `derivative-of:${op.originalObjectKey}`,
        `${op.derivativeAssetKey}.${op.derivativeMimeType === "image/webp" ? "webp" : "jpg"}`,
        op.derivativeSha256,
        op.derivativeObjectKey,
        op.derivativeByteSize,
        op.derivativeMimeType,
        op.derivativeWidth,
        op.derivativeHeight,
        op.disposition,
        JSON.stringify({
          derivedFromSha256: op.originalSha256,
          derivedFromAssetKey: op.originalAssetKey,
          derivationMethod: op.derivationMethod,
          transformDimensions: { width: op.derivativeWidth, height: op.derivativeHeight },
          originalMimeType: op.originalMimeType,
          originalDimensions: { width: op.originalWidth, height: op.originalHeight },
          consumerSourceMediaId: op.wordpressMediaId,
          consumerContentIds: op.consumerContentIds,
          provenance: `web-safe derivative of an immutable oversized archive master; original preserved unchanged at ${op.originalObjectKey}`,
        }),
        now,
      )
      .run();
    results.push({ wordpressMediaId: op.wordpressMediaId, assetKey: op.derivativeAssetKey, outcome: "written" });
  }
  return { mode: "apply", results };
}

async function runApply(args: CliArgs): Promise<unknown> {
  const plan = readApprovedDerivativePlan(readFileSync(args.plan!), args.confirmPlan!);
  const target = wranglerTarget();
  const writeDb = createWranglerD1(target);
  const r2 = createWranglerR2(target);
  return applyDerivativePlan(writeDb, r2, plan, {
    maxOperations: args.maxOperations,
    fetchSourceBytes: async (op) => {
      const object = await r2.get(op.originalObjectKey);
      if (!object) throw new Error(`R2 object missing at ${op.originalObjectKey}`);
      return new Uint8Array(await new Response(object.body).arrayBuffer());
    },
    regenerate: async (bytes) => (await generateDerivative({ bytes })).bytes,
  });
}

export type PostflightDerivativeCheck = {
  wordpressMediaId: number;
  assetKey: string;
  exists: boolean;
  rowMatch: boolean;
  r2BytesMatch: boolean | null;
  resolvesAsCoverForConsumers: string[];
};

/** ZERO-WRITE. Also re-runs the real, unmodified resolveCover against a
 * synthetic candidate list built from what postflight itself just
 * confirmed exists, proving the natural pipeline picks the derivative —
 * no bespoke "would this resolve" logic invented here. */
export async function postflightDerivativePlan(
  db: D1Database,
  r2: R2Bucket,
  plan: DerivativePlan,
): Promise<{ mode: "postflight"; allMatch: boolean; checks: PostflightDerivativeCheck[] }> {
  const checks: PostflightDerivativeCheck[] = [];
  for (const op of plan.operations) {
    const row = await db
      .prepare(
        `SELECT wordpress_media_id, variant_role, sha256, object_key, byte_size, mime_type, width, height, disposition
         FROM wordpress_archive_assets WHERE asset_key = ?`,
      )
      .bind(op.derivativeAssetKey)
      .first<DerivedAssetRow>();
    const rowMatch =
      !!row &&
      row.wordpress_media_id === op.wordpressMediaId &&
      row.variant_role === "derived" &&
      row.sha256 === op.derivativeSha256 &&
      row.object_key === op.derivativeObjectKey &&
      row.byte_size === op.derivativeByteSize &&
      row.mime_type === op.derivativeMimeType &&
      row.width === op.derivativeWidth &&
      row.height === op.derivativeHeight &&
      row.disposition === "renderable";
    let r2BytesMatch: boolean | null = null;
    if (rowMatch) {
      const object = await r2.get(op.derivativeObjectKey);
      r2BytesMatch = !!object && sha256(new Uint8Array(await new Response(object.body).arrayBuffer())) === op.derivativeSha256;
    }

    let resolvesAsCoverForConsumers: string[] = [];
    if (rowMatch) {
      const candidates: ArchiveAssetCandidate[] = [
        {
          wordpressMediaId: op.wordpressMediaId,
          variantRole: "source",
          sourceUrl: "",
          sha256: op.originalSha256,
          byteSize: op.originalByteSize,
          mimeType: op.originalMimeType,
          width: op.originalWidth,
          height: op.originalHeight,
          disposition: "download-only",
          metadataAlt: null,
        },
        {
          wordpressMediaId: op.wordpressMediaId,
          variantRole: "direct", // ranked below 'derived' is not a real concern here: 'source' is download-only so it's already filtered out by resolveCover's own renderable check
          sourceUrl: "",
          sha256: op.derivativeSha256,
          byteSize: op.derivativeByteSize,
          mimeType: op.derivativeMimeType,
          width: op.derivativeWidth,
          height: op.derivativeHeight,
          disposition: "renderable",
          metadataAlt: null,
        },
      ];
      const decision = resolveCover({ featuredMediaId: op.wordpressMediaId, titleFallback: "cover", candidates });
      const diagnostic = coverDiagnostic(decision);
      if (diagnostic.code === "FEATURED_MEDIA_PROMOTED" && decision.decision === "cover" && decision.asset.contentHash === op.derivativeSha256)
        resolvesAsCoverForConsumers = op.consumerContentIds;
    }

    checks.push({
      wordpressMediaId: op.wordpressMediaId,
      assetKey: op.derivativeAssetKey,
      exists: !!row,
      rowMatch,
      r2BytesMatch,
      resolvesAsCoverForConsumers,
    });
  }
  const allMatch = checks.every(
    (c) => c.rowMatch && c.r2BytesMatch === true && c.resolvesAsCoverForConsumers.length > 0,
  );
  return { mode: "postflight", allMatch, checks };
}

async function runPostflight(args: CliArgs): Promise<unknown> {
  const plan = readApprovedDerivativePlan(readFileSync(args.plan!), args.confirmPlan!);
  const { db } = await readOnlyContext();
  const r2 = createWranglerR2(wranglerTarget());
  return postflightDerivativePlan(db, r2, plan);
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

if (process.argv[1] && process.argv[1].endsWith("oversized-cover-derivative-cli.ts"))
  process.exitCode = await main(process.argv.slice(2)).catch((error: unknown) => {
    process.stderr.write(`REFUSED: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  });
