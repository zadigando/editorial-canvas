import { loadSourceBundle, SourceBundleError, type BundleIntegrityFacts } from "./source.ts";
import type { SourceBundle } from "./contracts.ts";

export type BatchContractFacts = Pick<
  BundleIntegrityFacts,
  | "messageCount"
  | "goldStandardCount"
  | "goldStandardSequence"
  | "totalRelatedImages"
  | "multiImageReleaseCount"
>;

export type BatchContract = { sha256: string } & BatchContractFacts;

/** Pure, no-I/O contract check — kept separate from loadMmEditorialSept2026Batch
 * so it is unit-testable with synthetic sha256/facts values without needing
 * the real bundle's exact bytes on disk. */
export function validateBatchContract(
  actual: { sha256: string; facts: BatchContractFacts },
  expected: BatchContract,
): void {
  if (actual.sha256 !== expected.sha256)
    throw new SourceBundleError(
      `Bundle SHA-256 (${actual.sha256}) does not match this batch's locked contract (${expected.sha256}) — refusing to run. This CLI mode is bound to one exact, reviewed snapshot; use the generic (non-batch) mode for a different bundle.`,
    );
  for (const key of [
    "messageCount",
    "goldStandardCount",
    "goldStandardSequence",
    "totalRelatedImages",
    "multiImageReleaseCount",
  ] as const) {
    if (actual.facts[key] !== expected[key])
      throw new SourceBundleError(
        `Batch fact mismatch for "${key}": expected ${expected[key]}, found ${actual.facts[key]} — refusing to run this locked batch.`,
      );
  }
}

/**
 * The MM Editorial September 2026 batch: 23 PressManager Release emails
 * supplied by the client, sequence 1 already manually entered as the gold
 * standard. This binds CLI execution to the EXACT bytes reviewed for this
 * run — a bundle that is merely schema-valid is not enough; it must be
 * byte-identical (proven by SHA-256) to the snapshot this contract names.
 * Never contains any real message body/subject — only the hash and the
 * aggregate facts a correct bundle must reproduce.
 */
export const MM_EDITORIAL_SEPT_2026_BATCH: BatchContract = {
  sha256: "56a7426b3cfa3269d49ca9138a92ce35b8a59fa98a811e71e7124de9408da148",
  messageCount: 23,
  goldStandardCount: 1,
  goldStandardSequence: 1,
  totalRelatedImages: 80,
  multiImageReleaseCount: 20,
};

export function loadMmEditorialSept2026Batch(path: string): {
  bundle: SourceBundle;
  sha256: string;
  facts: BundleIntegrityFacts;
} {
  const result = loadSourceBundle(path);
  validateBatchContract(
    { sha256: result.sha256, facts: result.facts },
    MM_EDITORIAL_SEPT_2026_BATCH,
  );
  return result;
}
