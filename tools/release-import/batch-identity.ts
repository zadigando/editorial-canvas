import { readFileSync } from "node:fs";
import { deterministicContentId } from "./identity.ts";

/**
 * The original hand-authored gold Release — never a `release-import:`
 * identity, and never derived from anything (see the Phase 2 architecture
 * audit / apply-contracts.ts's ApplyPlanSequence1).
 */
export const SEQUENCE_1_GOLD_CONTENT_ID = "6f9244e1-1f86-4b19-aba2-b4ae77d81e65";

export type BatchIdentityEntry = { sequence: number; contentId: string };

export class BatchIdentitySourceError extends Error {}

/**
 * Pure: derives the stable content identity every sequence in the batch
 * maps to, from already-loaded {sequence, gmailMessageId} bookkeeping.
 * Sequence 1 always resolves to the gold contentId (its gmailMessageId, if
 * present, is ignored); every other sequence uses the exact same
 * deterministic release-import identity scheme prepare.ts/apply-core.ts
 * already use — never invents an ID for a sequence it wasn't given.
 */
export function resolveBatchContentIds(
  items: readonly { sequence: number; gmailMessageId: string }[],
): BatchIdentityEntry[] {
  return items
    .slice()
    .sort((a, b) => a.sequence - b.sequence)
    .map((item) => ({
      sequence: item.sequence,
      contentId:
        item.sequence === 1
          ? SEQUENCE_1_GOLD_CONTENT_ID
          : deterministicContentId(item.gmailMessageId),
    }));
}

type IdentitySource = { sequence: number; gmailMessageId: string }[];

/**
 * A real apply-ledger.json (tools/release-import/ledger.ts's Ledger shape)
 * already carries the resolved contentId directly — no hash re-derivation
 * needed. It only ever covers sequences 2+ (sequence 1 is deliberately
 * excluded from the apply plan/ledger), so the gold sequence-1 ID is always
 * added by resolveBatchContentIds/loadBatchIdentity, never read from here.
 */
function readLedgerEntries(path: string): BatchIdentityEntry[] | null {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
  const entries = (raw as { entries?: unknown }).entries;
  if (!Array.isArray(entries)) return null;
  const resolved: BatchIdentityEntry[] = [];
  for (const entry of entries) {
    const sequence = (entry as Record<string, unknown>)?.["sequence"];
    const contentId = (entry as Record<string, unknown>)?.["contentId"];
    if (typeof sequence !== "number" || typeof contentId !== "string") return null;
    resolved.push({ sequence, contentId });
  }
  return resolved;
}

/**
 * A Phase 1 dry-run report (final-phase1-report.json / gold-validation-
 * report.json / report.json — all produced by the already-reviewed
 * tools/release-import parser/planner tooling, never the private source
 * bundle) carries {sequence, gmailMessageId} for every sequence, including
 * sequence 1 — exactly the raw identity input resolveBatchContentIds needs.
 */
function readReportItems(path: string): IdentitySource | null {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
  const items = (raw as { items?: unknown }).items;
  if (!Array.isArray(items)) return null;
  const resolved: IdentitySource = [];
  for (const item of items) {
    const sequence = (item as Record<string, unknown>)?.["sequence"];
    const gmailMessageId = (item as Record<string, unknown>)?.["gmailMessageId"];
    if (typeof sequence !== "number" || typeof gmailMessageId !== "string") return null;
    resolved.push({ sequence, gmailMessageId });
  }
  return resolved;
}

/**
 * Resolves the batch's 23 target content IDs from existing SAFE local
 * import bookkeeping only — never the private Gmail source bundle. Tries,
 * in order: a real apply-ledger.json (most direct — already-resolved
 * contentIds), then any of the Phase 1 dry-run reports (gmailMessageId,
 * hashed the same way prepare.ts/apply-core.ts already do). Sequence 1's
 * gold contentId is always included even when a source only covers 2-23.
 * Throws BatchIdentitySourceError — naming exactly what was tried and
 * missing — rather than silently falling back to "all Releases".
 */
export function loadBatchIdentity(candidatePaths: readonly string[]): BatchIdentityEntry[] {
  const tried: string[] = [];
  for (const path of candidatePaths) {
    tried.push(path);
    const ledgerEntries = readLedgerEntries(path);
    if (ledgerEntries) {
      const bySequence = new Map(ledgerEntries.map((entry) => [entry.sequence, entry]));
      bySequence.set(1, { sequence: 1, contentId: SEQUENCE_1_GOLD_CONTENT_ID });
      return [...bySequence.values()].sort((a, b) => a.sequence - b.sequence);
    }
    const reportItems = readReportItems(path);
    if (reportItems) return resolveBatchContentIds(reportItems);
  }
  throw new BatchIdentitySourceError(
    `No usable local batch-identity bookkeeping found. Tried: ${tried.join(", ") || "(no paths given)"}. ` +
      "Expected either an apply-ledger.json ({entries:[{sequence,contentId}]}) or a Phase 1 " +
      "dry-run report ({items:[{sequence,gmailMessageId}]}) under .content-release-import/. " +
      "Never falls back to the private source bundle or to 'all Releases'.",
  );
}
