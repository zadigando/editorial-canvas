import { readFileSync } from "node:fs";
import { z } from "zod";
import type { BundleIntegrityFacts } from "./source.ts";
import type { SourceTemplate } from "./parse-pressmanager.ts";

export class ApplyPlanError extends Error {}

/**
 * A single sequence's proposed cover, computed by the PREPARE step from the
 * batch-specific "related image #1 = cover candidate" default (see the
 * task's explicit "COVER RULE FOR THIS BATCH" — NOT the general Phase 1
 * gold-standard-confirmed cover rule in compare-gold.ts/build-plan.ts,
 * which stays untouched and still defaults to "no candidate" for the
 * dry-run report).
 *
 * `altOverride` is never written by prepare.ts itself — it exists purely so
 * a human reviewing a BLOCKED (missing-description) item can hand-edit the
 * private plan file to supply a reviewed alt, which re-approving (a fresh
 * `planSha256`) and re-running apply then honors instead of the (absent)
 * source description. See apply-core.ts's effective-readiness check.
 */
export type ApplyPlanCover = {
  order: number;
  url: string;
  altCandidate: string | null;
  accessibilityReviewRequired: boolean;
  altOverride?: string;
};

export type ApplyPlanItemStatus = "READY" | "BLOCKED";

export type ApplyPlanItem = {
  sequence: number;
  title: string;
  template: SourceTemplate;
  contentId: string;
  /** SHA-256 of the canonical EditorialDocument this sequence would produce
   * (src/content/fingerprint.ts's contentFingerprint) — NOT the document
   * itself. Apply re-derives the full document from the (SHA-verified)
   * source bundle and refuses to proceed if the freshly-computed
   * fingerprint doesn't match this recorded value, so the plan file itself
   * never needs to carry body text. */
  documentFingerprint: string;
  documentBlockCount: number;
  relatedImageCount: number;
  cover: ApplyPlanCover | null;
  status: ApplyPlanItemStatus;
  blockedReason: string | null;
};

/** Recorded so apply's sequence-1 preflight can prove the live CMS still
 * shows exactly the Release the plan was built against — never derived at
 * apply time from anything other than a live, current CMS read (see
 * apply-core.ts). `expectedContentId` is null when prepare was run without
 * `--cms-snapshot`; apply must then refuse to run at all (it cannot prove
 * sequence-1 protection without it). */
export type ApplyPlanSequence1 = {
  title: string;
  expectedContentId: string | null;
};

export type ApplyPlan = {
  schemaVersion: 1;
  generatedAt: string;
  sourceSha256: string;
  batchFacts: BundleIntegrityFacts;
  /** Every sequence prepare considered for import — always "every sequence
   * in the bundle except sequence 1", never hardcoded to 2..23. */
  expectedSequences: number[];
  sequence1: ApplyPlanSequence1;
  items: ApplyPlanItem[];
};

/** One resumability record per successfully applied sequence. Never the
 * full email body/contact section — only what's needed to prove an item
 * was already applied (and to what) without re-deriving from the source
 * bundle again. */
export type LedgerEntry = {
  sequence: number;
  contentId: string;
  hashedGmailMessageId: string;
  planSha256: string;
  createdAt: string;
  documentFingerprint: string;
  coverMediaId: string | null;
};

export type Ledger = {
  schemaVersion: 1;
  entries: LedgerEntry[];
};

/**
 * Validates a plan file loaded from disk — this is the one release-import
 * artifact a human is explicitly expected to hand-edit (adding a
 * cover.altOverride to resolve a BLOCKED item, per the task's cover rule),
 * so a malformed edit should fail with a specific schema error at load
 * time rather than crashing confusingly deep inside apply-core.ts. Kept
 * intentionally permissive on unknown SourceTemplate/BundleIntegrityFacts
 * shape drift (those are typed, not re-validated field-by-field here) —
 * this schema's job is structural integrity, not re-deriving Phase 1's own
 * parsing rules.
 */
const applyPlanCoverSchema = z
  .object({
    order: z.number().int().positive(),
    url: z.string().min(1),
    altCandidate: z.string().nullable(),
    accessibilityReviewRequired: z.boolean(),
    altOverride: z.string().min(1).optional(),
  })
  .strict();

const applyPlanItemSchema = z
  .object({
    sequence: z.number().int().positive(),
    title: z.string().min(1),
    template: z.enum(["zf-wire", "imprensa-wire", "bare"]),
    contentId: z.string().min(1),
    documentFingerprint: z.string().min(1),
    documentBlockCount: z.number().int().nonnegative(),
    relatedImageCount: z.number().int().nonnegative(),
    cover: applyPlanCoverSchema.nullable(),
    status: z.enum(["READY", "BLOCKED"]),
    blockedReason: z.string().nullable(),
  })
  .strict();

export const applyPlanSchema = z
  .object({
    schemaVersion: z.literal(1),
    generatedAt: z.string().min(1),
    sourceSha256: z.string().regex(/^[0-9a-f]{64}$/),
    batchFacts: z.record(z.string(), z.unknown()),
    expectedSequences: z.array(z.number().int().positive()),
    sequence1: z
      .object({ title: z.string().min(1), expectedContentId: z.string().nullable() })
      .strict(),
    items: z.array(applyPlanItemSchema),
  })
  .strict();

/** Reads and schema-validates a plan file from an explicit local path —
 * never a hardcoded default. `batchFacts` is validated only for structural
 * shape (a record of unknown values), not re-derived field-by-field:
 * apply-core.ts's own preflight compares it against a freshly computed
 * BundleIntegrityFacts by canonical-JSON equality, so a field-level schema
 * here would only duplicate that check, not strengthen it. */
export function loadApplyPlan(path: string): ApplyPlan {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (cause) {
    throw new ApplyPlanError(`Cannot read apply plan at ${path}: ${String(cause)}`);
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch (cause) {
    throw new ApplyPlanError(`Apply plan at ${path} is not valid JSON: ${String(cause)}`);
  }
  const result = applyPlanSchema.safeParse(parsedJson);
  if (!result.success)
    throw new ApplyPlanError(
      `Apply plan failed schema validation: ${result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`,
    );
  return result.data as unknown as ApplyPlan;
}
