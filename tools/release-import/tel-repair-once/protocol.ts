/**
 * Pure request/response shapes and target-set validation shared by worker.ts
 * (the temporary Cloudflare Worker) and client-cli.ts (the local operator
 * CLI). No executable server/editorial imports here — this file must stay
 * safely importable from plain Node tooling with no D1/Cloudflare surface
 * at all. The only value imports are pure/type-only: batch-identity.ts's
 * constant and type, and the existing canonical-JSON/Web-Crypto digest
 * helper already used elsewhere in this codebase (src/content/fingerprint.ts)
 * — never a bespoke hashing implementation.
 */
import { contentFingerprint } from "../../../src/content/fingerprint.ts";
import { SEQUENCE_1_GOLD_CONTENT_ID, type BatchIdentityEntry } from "../batch-identity.ts";
import type { RepairItemResult } from "../repair-tel-links-core.ts";

export const EXPECTED_BATCH_SIZE = 23;

/** Required verbatim in the /apply request body — a deliberate second,
 * explicit gate beyond auth/target validation before any mutation. */
export const CONFIRM_APPLY_TOKEN = "APPLY_CONTACT_TEL_LINK_REPAIR";

export type TargetEntryWire = { sequence: number; contentId: string };

export type ValidatedTargetSet = { targets: BatchIdentityEntry[]; digest: string };

export type TargetValidationResult =
  { ok: true; value: ValidatedTargetSet } | { ok: false; reason: string };

/** Canonical serialization for the digest: a sequence-sorted array of
 * exactly {sequence, contentId} pairs — nothing else (no title, no gmail
 * id, no body) ever enters the hash. Reuses the same canonical-JSON +
 * SHA-256 (Web Crypto) helper already trusted elsewhere in this codebase
 * (src/content/fingerprint.ts), never a bespoke digest implementation. */
export function targetSetDigest(targets: readonly TargetEntryWire[]): Promise<string> {
  const canonical = [...targets]
    .sort((a, b) => a.sequence - b.sequence)
    .map((t) => ({ sequence: t.sequence, contentId: t.contentId }));
  return contentFingerprint(canonical);
}

/**
 * Fails closed on anything but exactly the expected shape: exactly 23
 * entries, sequences exactly 1..23 with no duplicates/gaps, no duplicate
 * contentId, and sequence 1's contentId matching the one known gold ID.
 * Shared verbatim by the client (before ever sending a request) and the
 * Worker (before ever touching D1) — never two independent
 * re-implementations of the same safety gate.
 */
export async function validateTargetSet(raw: unknown): Promise<TargetValidationResult> {
  if (!Array.isArray(raw)) return { ok: false, reason: "targets must be an array." };
  if (raw.length !== EXPECTED_BATCH_SIZE)
    return {
      ok: false,
      reason: `Expected exactly ${EXPECTED_BATCH_SIZE} targets, got ${raw.length}.`,
    };
  const targets: BatchIdentityEntry[] = [];
  for (let index = 0; index < raw.length; index++) {
    const item = raw[index] as Record<string, unknown> | null;
    if (
      !item ||
      typeof item !== "object" ||
      typeof item["sequence"] !== "number" ||
      !Number.isInteger(item["sequence"]) ||
      typeof item["contentId"] !== "string" ||
      !item["contentId"]
    )
      return {
        ok: false,
        reason: `targets[${index}] must be {sequence: integer, contentId: non-empty string}.`,
      };
    targets.push({ sequence: item["sequence"], contentId: item["contentId"] });
  }
  const sortedSequences = targets
    .map((t) => t.sequence)
    .sort((a, b) => a - b)
    .join(",");
  const expectedSequences = Array.from({ length: EXPECTED_BATCH_SIZE }, (_, i) => i + 1).join(",");
  if (sortedSequences !== expectedSequences)
    return {
      ok: false,
      reason: `Sequences must be exactly 1..${EXPECTED_BATCH_SIZE} with no duplicates and no gaps.`,
    };
  if (new Set(targets.map((t) => t.contentId)).size !== targets.length)
    return { ok: false, reason: "Duplicate contentId found in target set." };
  const sequence1 = targets.find((t) => t.sequence === 1)!;
  if (sequence1.contentId !== SEQUENCE_1_GOLD_CONTENT_ID)
    return {
      ok: false,
      reason: `Sequence 1 contentId must be exactly "${SEQUENCE_1_GOLD_CONTENT_ID}", got "${sequence1.contentId}".`,
    };
  const digest = await targetSetDigest(targets);
  return { ok: true, value: { targets, digest } };
}

export type RepairRequestBody = {
  targets: TargetEntryWire[];
  expectedDigest: string;
  /** Present and checked only on /apply — see CONFIRM_APPLY_TOKEN. */
  confirm?: string;
};

export type RepairResponseBody =
  | { ok: false; reason: string }
  | { ok: true; mode: "dry-run" | "apply"; targetDigest: string; items: RepairItemResult[] };
