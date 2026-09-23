/**
 * Request/response shapes and the ONE logo-byte verification routine shared
 * by worker.ts (temporary Worker) and client-cli.ts (local operator CLI).
 * Pure: no D1/R2/filesystem surface — the byte checks reuse the canonical
 * media sniffer/identity functions, never a second implementation.
 *
 * There is intentionally no publication route, operation, or field anywhere
 * in this protocol. Phase 2A ends with verified drafts.
 */
import { parseImageDimensions, sniffImageType } from "../../src/server/editorial/media/sniff.ts";
import { nativeMediaId, sha256Hex } from "../../src/server/editorial/media/identity.ts";
import { contentFingerprint } from "../../src/content/fingerprint.ts";
import { mediaIdForRow, type CreateRow } from "./manifest.ts";

/** Hard ceiling on any single approved logo (the largest is ~38 KB). */
export const MAX_LOGO_BYTES = 128 * 1024;
/** Base64 of MAX_LOGO_BYTES, rounded up to a whole quantum. */
export const MAX_LOGO_BASE64_LENGTH = Math.ceil(MAX_LOGO_BYTES / 3) * 4;
/** Hard ceiling on any request body the Worker will read. */
export const MAX_REQUEST_BYTES = MAX_LOGO_BASE64_LENGTH + 64 * 1024;

export const ROUTES = Object.freeze(["/preflight", "/apply-one", "/postflight"] as const);
export type Route = (typeof ROUTES)[number];

/** Per-baseline-Organization evidence, compared across calls so drift in any
 * of the 10 existing records (including publication heads) is caught. FPT's
 * snapshot excludes exactly the two things Phase 2A may change on it: its
 * `sector` and its draft `version`. */
export type BaselineSnapshotItem = {
  name: string;
  contentId: string;
  slug: string;
  relationshipStatus: string;
  version: number | null;
  metadataFingerprint: string;
  bodyFingerprint: string;
  reviewsFingerprint: string;
  canonicalPath: string | null;
  publicationRevisionId: string | null;
  publishedAt: string | null;
  eventsFingerprint: string;
};

export type PlanLine =
  | { action: "NO_OP_BASELINE"; name: string; contentId: string; detail: string }
  | { action: "UPDATE_EXISTING"; name: string; contentId: string; detail: string }
  | { action: "ALREADY_APPLIED"; name: string; contentId: string; detail: string }
  | { action: "CREATE"; sourceBrandId: string; name: string }
  | { action: "RESUME_CREATED"; sourceBrandId: string; name: string; contentId: string }
  | { action: "RECONCILED"; sourceBrandId: string; name: string; contentId: string }
  | { action: "REUSE_MEDIA"; sourceBrandId: string; mediaId: string }
  | { action: "UPLOAD_MEDIA"; sourceBrandId: string; mediaId: string };

/** Order-independent fingerprint of the 10-item baseline snapshot. Pure, so
 * the client can independently re-verify its stored baseline file. */
export function baselineFingerprint(items: readonly BaselineSnapshotItem[]): Promise<string> {
  return contentFingerprint([...items].sort((a, b) => (a.name < b.name ? -1 : 1)));
}

export type InspectionReport = {
  manifestSha256: string;
  plan: PlanLine[];
  blockers: string[];
  baseline: BaselineSnapshotItem[];
  baselineFingerprint: string;
};

export type LedgerAction = "CREATED" | "RESUMED" | "RECONCILED" | "UPDATED" | "ALREADY_APPLIED";

export type LedgerEntry = {
  sourceBrandId: string;
  action: LedgerAction;
  contentId: string;
  draftVersion: number;
  mediaId: string | null;
  draftFingerprint: string;
  manifestSha256: string;
  recordedAt: string;
};

export type FailureResponseBody = { ok: false; reason: string; blockers?: string[] };

export type PreflightRequestBody = { manifestSha256: string };
export type PreflightResponseBody = FailureResponseBody | ({ ok: true } & InspectionReport);

export type ApplyOneOperation =
  { kind: "create"; sourceBrandId: string; logoBase64: string } | { kind: "update-fpt" };

export type ApplyOneRequestBody = {
  manifestSha256: string;
  /** Explicit operator rights/accessibility confirmation — must equal the
   * manifest SHA exactly (see client-cli.ts --confirm-logo-rights). */
  confirmLogoRightsSha256: string;
  /** The fingerprint the apply run's own fresh preflight returned; any
   * baseline drift since then fails closed before a mutation. */
  baselineFingerprint: string;
  operation: ApplyOneOperation;
};
export type ApplyOneResponseBody = FailureResponseBody | { ok: true; entry: LedgerEntry };

export type PostflightRequestBody = {
  manifestSha256: string;
  /** Baseline captured before the first apply (local sidecar). */
  baseline: BaselineSnapshotItem[];
  /** Local ledger — cross-checked against live state, never trusted. */
  ledger: LedgerEntry[];
};
export type PostflightResponseBody =
  | FailureResponseBody
  | {
      ok: true;
      verified: { sourceBrandId: string; contentId: string; mediaId: string | null }[];
      notes: string[];
    };

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

export function encodeLogoBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Strict, bounded decode — rejects anything that isn't canonical base64 of
 * at most MAX_LOGO_BYTES before allocating the decoded buffer. */
export function decodeLogoBase64(value: unknown): Uint8Array | null {
  if (typeof value !== "string") return null;
  if (value.length === 0 || value.length > MAX_LOGO_BASE64_LENGTH) return null;
  if (value.length % 4 !== 0 || !BASE64.test(value)) return null;
  let binary: string;
  try {
    binary = atob(value);
  } catch {
    return null;
  }
  if (binary.length > MAX_LOGO_BYTES) return null;
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  // Canonical round-trip: no alternative encodings of the same bytes.
  return encodeLogoBase64(bytes) === value ? bytes : null;
}

export type VerifiedLogo = {
  bytes: Uint8Array;
  mimeType: CreateRow["logo"]["mimeType"];
  width: number;
  height: number;
  sha256: string;
  mediaId: string;
};

/** Byte-level proof that `bytes` are exactly the approved asset for `row`:
 * sniffed MIME (never the extension), intrinsic dimensions, size, SHA-256,
 * and the deterministic native media ID from the canonical identity
 * function. Used identically by the local preflight and the Worker. */
export async function verifyLogoBytes(
  row: CreateRow,
  bytes: Uint8Array,
): Promise<{ ok: true; logo: VerifiedLogo } | { ok: false; reason: string }> {
  const label = `${row.sourceBrandId} (${row.logo.sourcePath})`;
  if (bytes.byteLength === 0) return { ok: false, reason: `${label}: logo file is empty.` };
  if (bytes.byteLength > MAX_LOGO_BYTES)
    return { ok: false, reason: `${label}: logo exceeds ${MAX_LOGO_BYTES} bytes.` };
  const sniffed = sniffImageType(bytes);
  if (!sniffed) return { ok: false, reason: `${label}: bytes do not sniff as JPEG/PNG/WebP.` };
  if (sniffed !== row.logo.mimeType)
    return {
      ok: false,
      reason: `${label}: bytes sniff as ${sniffed}, manifest approves ${row.logo.mimeType}.`,
    };
  const dimensions = parseImageDimensions(bytes, sniffed);
  if (!dimensions) return { ok: false, reason: `${label}: unreadable intrinsic dimensions.` };
  if (dimensions.width !== row.logo.width || dimensions.height !== row.logo.height)
    return {
      ok: false,
      reason: `${label}: intrinsic ${dimensions.width}×${dimensions.height}, manifest approves ${row.logo.width}×${row.logo.height}.`,
    };
  if (bytes.byteLength !== row.logo.byteSize)
    return {
      ok: false,
      reason: `${label}: ${bytes.byteLength} bytes, manifest approves ${row.logo.byteSize}.`,
    };
  const sha256 = await sha256Hex(bytes);
  if (sha256 !== row.logo.sha256)
    return { ok: false, reason: `${label}: SHA-256 does not match the approved asset.` };
  const mediaId = nativeMediaId(sha256);
  if (mediaId !== mediaIdForRow(row))
    return { ok: false, reason: `${label}: derived media ID does not match the manifest.` };
  return {
    ok: true,
    logo: {
      bytes,
      mimeType: sniffed,
      width: dimensions.width,
      height: dimensions.height,
      sha256,
      mediaId,
    },
  };
}
