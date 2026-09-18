import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { z } from "zod";
import { calendarDaySchema } from "../../src/content/validation/archive.ts";
import { canonicalContentJson } from "../../src/content/fingerprint.ts";
import type { BatchIdentityEntry } from "./batch-identity.ts";

export class BackfillPlanError extends Error {}

/** The only evidence classes the D1/D2/D2B/D2C research passes ever produced
 * — never a free-text field, so a plan item's provenance stays exactly as
 * disciplined as the evidence review that approved it. */
export const BACKFILL_SOURCE_VALUES = [
  "SOURCE_DATELINE",
  "LEGACY_WORDPRESS",
  "FIRST_PARTY_CLIENT",
  "CORROBORATED_SECONDARY",
] as const;
export type BackfillSource = (typeof BACKFILL_SOURCE_VALUES)[number];

/** How many Releases the reviewed batch covers — both the plan's required
 * item count and the expected sequence set {1..BACKFILL_BATCH_SIZE}. */
export const BACKFILL_BATCH_SIZE = 23;

const backfillPlanItemSchema = z
  .object({
    sequence: z.number().int().positive(),
    contentId: z.string().min(1),
    editorialDate: calendarDaySchema,
    source: z.enum(BACKFILL_SOURCE_VALUES),
  })
  .strict();
export type BackfillPlanItem = z.infer<typeof backfillPlanItemSchema>;

export const backfillPlanSchema = z
  .object({
    schemaVersion: z.literal(1),
    items: z.array(backfillPlanItemSchema),
  })
  .strict();
export type BackfillPlan = z.infer<typeof backfillPlanSchema>;

/**
 * Reads and schema-validates a plan file from an explicit local path — never
 * a hardcoded default, mirroring tools/release-import/apply-contracts.ts's
 * loadApplyPlan. Structural JSON/field shape only; the "exactly 23 items,
 * exact sequence set, contentId matches reviewed batch identity" checks live
 * in validateBackfillPlanIdentity below (they need the reviewed batch
 * identity as an extra input, which this function deliberately never loads
 * on its own).
 */
export function loadBackfillPlan(path: string): BackfillPlan {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (cause) {
    throw new BackfillPlanError(`Cannot read backfill plan at ${path}: ${String(cause)}`);
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch (cause) {
    throw new BackfillPlanError(`Backfill plan at ${path} is not valid JSON: ${String(cause)}`);
  }
  const result = backfillPlanSchema.safeParse(parsedJson);
  if (!result.success)
    throw new BackfillPlanError(
      `Backfill plan failed schema validation: ${result.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; ")}`,
    );
  return result.data;
}

/**
 * Structural + identity validation the schema alone cannot express — never
 * trusts a plan-supplied contentId on its own, always cross-checks it
 * against the existing reviewed batch-identity bookkeeping (see
 * batch-identity.ts's loadBatchIdentity/resolveBatchContentIds, which this
 * function's caller is expected to have already produced). Returns a plain
 * reason string on failure (never throws) so a CLI can report it without a
 * stack trace, matching apply-core.ts's runGlobalPreflight return style.
 */
export function validateBackfillPlanIdentity(
  plan: BackfillPlan,
  batchIdentity: readonly BatchIdentityEntry[],
): string | null {
  if (plan.items.length !== BACKFILL_BATCH_SIZE)
    return `Plan must contain exactly ${BACKFILL_BATCH_SIZE} items, found ${plan.items.length}.`;

  const sequences = plan.items.map((item) => item.sequence);
  if (new Set(sequences).size !== sequences.length)
    return "Plan contains duplicate sequence numbers.";

  const expectedSequences = new Set(
    Array.from({ length: BACKFILL_BATCH_SIZE }, (_, index) => index + 1),
  );
  const sequenceSetMatches = sequences.every((sequence) => expectedSequences.has(sequence));
  if (!sequenceSetMatches) return `Plan sequence set must be exactly 1..${BACKFILL_BATCH_SIZE}.`;

  const contentIds = plan.items.map((item) => item.contentId);
  if (new Set(contentIds).size !== contentIds.length)
    return "Plan contains duplicate contentId values.";

  const identityBySequence = new Map(
    batchIdentity.map((entry) => [entry.sequence, entry.contentId]),
  );
  for (const item of plan.items) {
    const expectedContentId = identityBySequence.get(item.sequence);
    if (!expectedContentId)
      return `Sequence ${item.sequence} has no reviewed batch identity to check against.`;
    if (item.contentId !== expectedContentId)
      return `Sequence ${item.sequence}'s plan contentId does not match the reviewed batch identity (expected ${expectedContentId}, got ${item.contentId}).`;
  }
  return null;
}

/**
 * Canonical plan SHA-256 — the exact same canonicalContentJson + sha256-hex
 * encoding tools/release-import/prepare.ts's planSha256 already uses, so
 * --confirm means exactly the same thing here as it does for the release
 * importer: the operator re-typing the plan's own recomputed hash, proving
 * they reviewed exactly this content, never a stale or hand-edited copy.
 */
export function backfillPlanSha256(plan: BackfillPlan): string {
  return createHash("sha256").update(canonicalContentJson(plan), "utf8").digest("hex");
}
