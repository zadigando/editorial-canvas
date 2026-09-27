/**
 * Shared types + primitives for the EXTERNAL CDN MEDIA SNAPSHOT tool.
 *
 * Deliberately separate from the article-hydration pipeline
 * (tools/wordpress-hydration/core.ts, apply-cli.ts): this tool only ever
 * touches `wordpress_archive_assets` (an additive, immutable archive row —
 * see the DB migration's UPDATE/DELETE-refusing triggers) for media that
 * was originally embedded via a directly-linked external URL rather than a
 * WordPress Media Library attachment (`wordpress_media_id IS NULL`,
 * `variant_role = 'direct'` — the existing, already-consumed role; see
 * this tool's own investigation notes for why no schema change was
 * needed). It never touches `article_drafts`, `article_revisions`,
 * `article_publication_head`, or `canonical_urls`.
 *
 * `sha256`/`canonicalJson`/the plan-immutability guard are intentionally
 * redefined here rather than imported from wordpress-hydration/core.ts,
 * following that file's own stated precedent ("this tool must not create a
 * load-bearing dependency on it") — small, stable primitives duplicated
 * across sibling, separately-owned tools rather than a cross-tool import.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { sniffImageType, parseImageDimensions, type SupportedImageMimeType } from "../../src/server/editorial/media/sniff.ts";

export const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");

/** Deterministic JSON: object keys sorted recursively, arrays left in order. */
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

/**
 * Refuses to let plan generation silently overwrite an existing --out path.
 * Execution plans are immutable audit artifacts (see the hydration tool's
 * own hardening — this mirrors that fix for this separate tool). No
 * --force escape hatch by design.
 */
export function refuseIfPlanPathExists(outPath: string): void {
  if (!existsSync(outPath)) return;
  const existingSha256 = sha256(readFileSync(outPath));
  throw new Error(
    `refusing to overwrite existing plan at ${outPath} (existing SHA-256: ${existingSha256}) — execution plans are immutable; choose a new --out path`,
  );
}

export const EXTERNAL_SNAPSHOT_PLAN_SCHEMA = "mm-editorial.wordpress-external-media-snapshot-plan.v1";
export const EXTERNAL_MEDIA_HOST = "files.pressmanager.net";

/** MAX_NATIVE_MEDIA_BYTES's own value, redefined here for the same reason
 * as the other primitives above — see src/server/editorial/media/limits.ts
 * for the authoritative constant this must always match. A focused test
 * asserts the two stay equal. */
export const MAX_FETCH_BYTES = 10 * 1024 * 1024;

export type ExternalSnapshotPlanItem = {
  contentId: string;
  ordinal: number;
  sourceUrl: string;
  host: string;
  caption: string;
  assetKey: string;
  sha256: string;
  byteSize: number;
  mimeType: SupportedImageMimeType;
  width: number;
  height: number;
  objectKey: string;
  disposition: "renderable" | "download-only";
};

/**
 * Deliberately carries no fetch/generation timestamp: this exact object is
 * what gets canonically serialized and SHA-256'd into the production
 * confirmation token, so two independent generations against the same
 * frozen byte inputs must produce byte-identical output.
 */
export type ExternalSnapshotPlan = {
  schema: typeof EXTERNAL_SNAPSHOT_PLAN_SCHEMA;
  contentId: string;
  sourceArchiveRenderedHtmlHash: string;
  items: ExternalSnapshotPlanItem[];
};

export function assetKeyFor(contentId: string, ordinal: number): string {
  return `wordpress:external-media:${contentId}:${ordinal}`;
}

/**
 * Pure: sniffs + hashes already-fetched bytes and assembles the frozen
 * plan. No I/O here — the caller (the CLI's `prepare` mode) is responsible
 * for actually fetching `bytes` read-only beforehand. Fails closed:
 * - refuses a mime the sniffer doesn't recognize as one of the three
 *   supported image types (never trusts the fetch response's declared
 *   Content-Type, and never guesses from the URL's file extension);
 * - refuses bytes over MAX_FETCH_BYTES;
 * - refuses unparsable/implausible dimensions.
 */
export function buildExternalSnapshotPlan(input: {
  contentId: string;
  sourceArchiveRenderedHtmlHash: string;
  images: readonly { ordinal: number; url: string; host: string; caption: string; bytes: Uint8Array }[];
}): ExternalSnapshotPlan {
  const items = input.images.map((image) => {
    if (image.bytes.length > MAX_FETCH_BYTES)
      throw new Error(
        `external image #${image.ordinal} (${image.url}) is ${image.bytes.length} bytes, over the ${MAX_FETCH_BYTES}-byte ceiling`,
      );
    const mimeType = sniffImageType(image.bytes);
    if (!mimeType)
      throw new Error(`external image #${image.ordinal} (${image.url}) is not a recognized image format from its own bytes`);
    const dims = parseImageDimensions(image.bytes, mimeType);
    if (!dims)
      throw new Error(`external image #${image.ordinal} (${image.url}) has unparsable/implausible dimensions`);
    const hash = sha256(image.bytes);
    const item: ExternalSnapshotPlanItem = {
      contentId: input.contentId,
      ordinal: image.ordinal,
      sourceUrl: image.url,
      host: image.host,
      caption: image.caption,
      assetKey: assetKeyFor(input.contentId, image.ordinal),
      sha256: hash,
      byteSize: image.bytes.length,
      mimeType,
      width: dims.width,
      height: dims.height,
      objectKey: `wordpress-public-archive/sha256/${hash}`,
      disposition: "renderable",
    };
    return item;
  });
  const ordinals = items.map((i) => i.ordinal);
  if (new Set(ordinals).size !== ordinals.length) throw new Error("Duplicate ordinal in external snapshot plan");
  return {
    schema: EXTERNAL_SNAPSHOT_PLAN_SCHEMA,
    contentId: input.contentId,
    sourceArchiveRenderedHtmlHash: input.sourceArchiveRenderedHtmlHash,
    items,
  };
}

export function planBytes(plan: ExternalSnapshotPlan): Uint8Array {
  return new TextEncoder().encode(canonicalJson(plan, 2) + "\n");
}

export function readApprovedExternalSnapshotPlan(rawBytes: Uint8Array, approvedSha256: string): ExternalSnapshotPlan {
  if (!/^[a-f0-9]{64}$/.test(approvedSha256) || sha256(rawBytes) !== approvedSha256)
    throw new Error("Stale or unapproved external media snapshot plan SHA-256");
  const plan = JSON.parse(new TextDecoder().decode(rawBytes)) as ExternalSnapshotPlan;
  if (plan.schema !== EXTERNAL_SNAPSHOT_PLAN_SCHEMA)
    throw new Error(`Unsupported or superseded external media snapshot plan schema: ${String(plan.schema)}`);
  const ordinals = plan.items.map((i) => i.ordinal);
  if (new Set(ordinals).size !== ordinals.length) throw new Error("Duplicate ordinal in external snapshot plan");
  return plan;
}
