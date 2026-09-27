/**
 * Shared types + primitives for the OVERSIZED COVER DERIVATIVE tool.
 *
 * Deliberately separate from article hydration and from Slice A's external
 * snapshot tool: this one only ever writes a `wordpress_archive_assets` row
 * with `variant_role = 'derived'` — a locally re-encoded, resized rendition
 * of an already-archived `'source'` master that exceeds
 * MAX_NATIVE_MEDIA_BYTES. It never touches `article_drafts` or any other
 * CMS table, and never touches the original `'source'` row (immutable —
 * enforced by the DB's own UPDATE/DELETE-refusing triggers).
 *
 * `sha256`/`canonicalJson`/`refuseIfPlanPathExists` are intentionally
 * redefined here rather than imported, following this codebase's own
 * stated precedent for small, stable primitives duplicated across
 * separately-owned sibling tools.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import sharp from "sharp";
import { sniffImageType, parseImageDimensions, type SupportedImageMimeType } from "../../src/server/editorial/media/sniff.ts";

export const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

export const canonicalJson = (value: unknown, indent?: number): string =>
  JSON.stringify(
    value,
    (_key, val: unknown) =>
      val && typeof val === "object" && !Array.isArray(val)
        ? Object.fromEntries(
            Object.entries(val as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
          )
        : val,
    indent,
  );

export function refuseIfPlanPathExists(outPath: string): void {
  if (!existsSync(outPath)) return;
  const existingSha256 = sha256(readFileSync(outPath));
  throw new Error(
    `refusing to overwrite existing plan at ${outPath} (existing SHA-256: ${existingSha256}) — execution plans are immutable; choose a new --out path`,
  );
}

export const OVERSIZED_COVER_DERIVATIVE_PLAN_SCHEMA = "mm-editorial.wordpress-oversized-cover-derivative-plan.v1";

/**
 * Named/versioned transform identity — bump the version suffix, never
 * silently change behavior under the same name, so a plan's own
 * `derivationMethod` string always fully determines what bytes it froze.
 *
 * MAX_LONG_EDGE_PX derivation: src/public-editorial/ArticlePage.tsx's
 * article container is `max-w-[1180px]`, and every cover renders at
 * `w-full`/`h-auto` (or `object-cover` within a CSS aspect box) inside it
 * — so 1180 CSS px is the real maximum on-screen width this asset is ever
 * asked to fill at 1x. Doubling for 2x/retina headroom (a legitimate,
 * common, non-arbitrary DPI multiplier, not a guess) gives 2360px, which
 * is what's used here — not a round "2400" picked without inspecting the
 * renderer.
 */
export const DERIVATION_METHOD = "wordpress-cover-web-v1";
export const MAX_LONG_EDGE_PX = 2360;
export const JPEG_QUALITY = 85;
export const WEBP_QUALITY = 85;

export function derivativeAssetKeyFor(wordpressMediaId: number): string {
  return `wordpress:media-derivative:${DERIVATION_METHOD}:${wordpressMediaId}`;
}

export type Toolchain = { imageProcessor: "sharp"; imageProcessorVersion: string; libvipsVersion: string };

/**
 * `DERIVATION_METHOD` names the transform's PARAMETERS (max dimension,
 * quality, format rule); it says nothing about which exact build of the
 * pixel encoder produced a given plan's frozen hashes. Two different
 * sharp/libvips builds can honor the identical `wordpress-cover-web-v1`
 * parameters and still not produce byte-identical output (see this tool's
 * own README note on cross-toolchain determinism) — so the plan must also
 * freeze the toolchain that actually ran, and apply must refuse rather
 * than silently re-derive under a mismatched build.
 */
export function currentToolchain(): Toolchain {
  const versions = sharp.versions;
  return { imageProcessor: "sharp", imageProcessorVersion: versions.sharp, libvipsVersion: versions.vips };
}

/** Never upscales (returns the source dims unchanged if already within the
 * ceiling), never crops (both dimensions scale by the same factor). */
export function computeTargetDimensions(
  width: number,
  height: number,
  maxLongEdge: number,
): { width: number; height: number } {
  const longEdge = Math.max(width, height);
  if (longEdge <= maxLongEdge) return { width, height };
  const scale = maxLongEdge / longEdge;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export type GeneratedDerivative = {
  bytes: Uint8Array;
  format: "image/jpeg" | "image/webp";
  width: number;
  height: number;
};

/**
 * Pure(-ish) transform: sharp is a local/tooling-only devDependency (see
 * this tool's own README note) — never imported from src/**, never bundled
 * into the Cloudflare Worker. Deterministic for identical input bytes +
 * DERIVATION_METHOD's fixed parameters (sharp/libvips pinned via
 * package-lock.json).
 *
 * - `.rotate()` with no argument auto-orients from EXIF (a real photo
 *   shot in portrait must not come out sideways) and, since
 *   `.withMetadata()` is never called, the output carries no EXIF/ICC/GPS
 *   metadata at all — visual orientation is preserved, the metadata that
 *   encoded it is not.
 * - `fit: "inside"` + `withoutEnlargement: true`: never crops, never
 *   upscales; both dimensions are pre-scaled by computeTargetDimensions
 *   using the SAME factor, so aspect ratio is preserved by construction.
 * - Format: real alpha (sniffed from the decoded pixels via sharp's own
 *   metadata, not guessed from the source MIME) keeps a
 *   transparency-capable format (WebP); otherwise re-encodes as JPEG,
 *   flattening onto white first (a fully opaque PNG has no meaningful
 *   pixels to flatten, so this is a no-op for the real oversized-cover
 *   case, but never silently mangles a genuinely transparent asset).
 */
export async function generateDerivative(input: { bytes: Uint8Array }): Promise<GeneratedDerivative> {
  const image = sharp(Buffer.from(input.bytes), { failOn: "error" });
  const meta = await image.metadata();
  if (!meta.width || !meta.height) throw new Error("unable to read source dimensions");
  const target = computeTargetDimensions(meta.width, meta.height, MAX_LONG_EDGE_PX);
  const resized = image
    .clone()
    .rotate()
    .resize({ width: target.width, height: target.height, fit: "inside", withoutEnlargement: true });

  if (meta.hasAlpha) {
    const bytes = await resized.webp({ quality: WEBP_QUALITY }).toBuffer();
    return { bytes: new Uint8Array(bytes), format: "image/webp", width: target.width, height: target.height };
  }
  const bytes = await resized
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
    .toBuffer();
  return { bytes: new Uint8Array(bytes), format: "image/jpeg", width: target.width, height: target.height };
}

export type DerivativePlanOperation = {
  wordpressMediaId: number;
  originalAssetKey: string;
  originalObjectKey: string;
  originalSha256: string;
  originalMimeType: string;
  originalWidth: number;
  originalHeight: number;
  originalByteSize: number;
  derivationMethod: typeof DERIVATION_METHOD;
  derivativeMimeType: SupportedImageMimeType;
  derivativeWidth: number;
  derivativeHeight: number;
  derivativeByteSize: number;
  derivativeSha256: string;
  derivativeObjectKey: string;
  derivativeAssetKey: string;
  disposition: "renderable";
  variantRole: "derived";
  /** Every Release expected to consume this derivative once the (separate,
   * later) hydration correction plan runs — informational provenance only,
   * this tool never touches article_drafts. */
  consumerContentIds: string[];
};

export type DerivativePlan = {
  schema: typeof OVERSIZED_COVER_DERIVATIVE_PLAN_SCHEMA;
  /** One block, not duplicated per operation: every operation in a single
   * plan was generated by the same prepare run, hence the same toolchain. */
  toolchain: Toolchain;
  operations: DerivativePlanOperation[];
};

/**
 * Pure: sniffs + validates already-derived bytes and assembles the frozen
 * operation. No I/O, no sharp call here — the caller does generation, this
 * only freezes/validates the result the same way buildExternalSnapshotPlan
 * does for Slice A.
 */
export function buildDerivativeOperation(input: {
  wordpressMediaId: number;
  originalAssetKey: string;
  originalObjectKey: string;
  originalSha256: string;
  originalMimeType: string;
  originalWidth: number;
  originalHeight: number;
  originalByteSize: number;
  consumerContentIds: readonly string[];
  derivative: GeneratedDerivative;
  maxDerivativeBytes: number;
}): DerivativePlanOperation {
  if (input.derivative.bytes.length >= input.maxDerivativeBytes)
    throw new Error(
      `derivative for wordpress_media_id ${input.wordpressMediaId} is ${input.derivative.bytes.length} bytes, not below the ${input.maxDerivativeBytes}-byte ceiling`,
    );
  const mimeType = sniffImageType(input.derivative.bytes);
  if (!mimeType) throw new Error(`derivative for wordpress_media_id ${input.wordpressMediaId} did not sniff as a supported image format`);
  if (mimeType !== input.derivative.format)
    throw new Error(
      `derivative for wordpress_media_id ${input.wordpressMediaId}: sniffed MIME ${mimeType} does not match the encoder's own format ${input.derivative.format}`,
    );
  const dims = parseImageDimensions(input.derivative.bytes, mimeType);
  if (!dims) throw new Error(`derivative for wordpress_media_id ${input.wordpressMediaId} has unparsable dimensions`);
  if (dims.width !== input.derivative.width || dims.height !== input.derivative.height)
    throw new Error(
      `derivative for wordpress_media_id ${input.wordpressMediaId}: sniffed dimensions ${dims.width}x${dims.height} do not match the encoder's own reported ${input.derivative.width}x${input.derivative.height}`,
    );
  if (dims.width > input.originalWidth || dims.height > input.originalHeight)
    throw new Error(`derivative for wordpress_media_id ${input.wordpressMediaId} is larger than its source — refusing an upscale`);
  const hash = sha256(input.derivative.bytes);
  const consumerContentIds = [...new Set(input.consumerContentIds)].sort();
  return {
    wordpressMediaId: input.wordpressMediaId,
    originalAssetKey: input.originalAssetKey,
    originalObjectKey: input.originalObjectKey,
    originalSha256: input.originalSha256,
    originalMimeType: input.originalMimeType,
    originalWidth: input.originalWidth,
    originalHeight: input.originalHeight,
    originalByteSize: input.originalByteSize,
    derivationMethod: DERIVATION_METHOD,
    derivativeMimeType: mimeType,
    derivativeWidth: dims.width,
    derivativeHeight: dims.height,
    derivativeByteSize: input.derivative.bytes.length,
    derivativeSha256: hash,
    derivativeObjectKey: `wordpress-public-archive/sha256/${hash}`,
    derivativeAssetKey: derivativeAssetKeyFor(input.wordpressMediaId),
    disposition: "renderable",
    variantRole: "derived",
    consumerContentIds,
  };
}

export function planBytes(plan: DerivativePlan): Uint8Array {
  return new TextEncoder().encode(canonicalJson(plan, 2) + "\n");
}

export function readApprovedDerivativePlan(rawBytes: Uint8Array, approvedSha256: string): DerivativePlan {
  if (!/^[a-f0-9]{64}$/.test(approvedSha256) || sha256(rawBytes) !== approvedSha256)
    throw new Error("Stale or unapproved oversized cover derivative plan SHA-256");
  const plan = JSON.parse(new TextDecoder().decode(rawBytes)) as DerivativePlan;
  if (plan.schema !== OVERSIZED_COVER_DERIVATIVE_PLAN_SCHEMA)
    throw new Error(`Unsupported or superseded derivative plan schema: ${String(plan.schema)}`);
  if (!plan.toolchain || plan.toolchain.imageProcessor !== "sharp" || !plan.toolchain.imageProcessorVersion || !plan.toolchain.libvipsVersion)
    throw new Error("Derivative plan is missing a frozen toolchain block");
  const ids = plan.operations.map((o) => o.wordpressMediaId);
  if (new Set(ids).size !== ids.length) throw new Error("Duplicate wordpressMediaId in derivative plan");
  return plan;
}

/**
 * Apply-time fail-closed gate: refuses if the LOCAL sharp/libvips build
 * differs from the exact toolchain the plan was frozen against. Different
 * builds honoring the identical DERIVATION_METHOD parameters are not
 * guaranteed to produce byte-identical output (see this tool's own
 * cross-toolchain-determinism note) — silently re-deriving under a
 * mismatched build would defeat the whole point of freezing a SHA.
 */
export function assertToolchainMatches(plan: DerivativePlan): void {
  const local = currentToolchain();
  if (local.imageProcessor !== plan.toolchain.imageProcessor || local.imageProcessorVersion !== plan.toolchain.imageProcessorVersion || local.libvipsVersion !== plan.toolchain.libvipsVersion)
    throw new Error(
      `REFUSED: local toolchain (${local.imageProcessor}@${local.imageProcessorVersion}, libvips ${local.libvipsVersion}) differs from the plan's frozen toolchain (${plan.toolchain.imageProcessor}@${plan.toolchain.imageProcessorVersion}, libvips ${plan.toolchain.libvipsVersion}) — refusing to re-derive under a different image-processing build`,
    );
}
