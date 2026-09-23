/**
 * Local, gitignored bookkeeping for the Phase 2A import. Never written to
 * production, never trusted by the Worker (live state always wins). Two
 * files live side by side:
 *   - <ledger>.json           — one entry per successful/reconciled operation
 *   - <ledger>.baseline.json  — the baseline snapshot captured by the FIRST
 *                               apply run's preflight, used by postflight
 * Every write is write-to-temp + rename, so an interrupted process can never
 * leave a half-written file behind.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { BaselineSnapshotItem, LedgerEntry } from "./protocol.ts";

export const DEFAULT_LEDGER_PATH = ".content-organization-import/ledger.json";

export type Ledger = { schemaVersion: 1; manifestSha256: string; entries: LedgerEntry[] };
export type BaselineFile = {
  schemaVersion: 1;
  manifestSha256: string;
  baselineFingerprint: string;
  capturedAt: string;
  baseline: BaselineSnapshotItem[];
};

export class LedgerError extends Error {}

function writeAtomic(filePath: string, value: unknown) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  const temp = `${filePath}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  renameSync(temp, filePath);
}

export function baselinePath(ledgerPath: string) {
  return ledgerPath.replace(/\.json$/, "") + ".baseline.json";
}

export function loadLedger(ledgerPath: string, manifestSha256: string): Ledger {
  if (!existsSync(ledgerPath)) return { schemaVersion: 1, manifestSha256, entries: [] };
  const parsed = JSON.parse(readFileSync(ledgerPath, "utf8")) as Partial<Ledger>;
  if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.entries))
    throw new LedgerError(`${ledgerPath} is not a Phase 2A ledger.`);
  if (parsed.manifestSha256 !== manifestSha256)
    throw new LedgerError(`${ledgerPath} belongs to a different manifest SHA.`);
  return parsed as Ledger;
}

/** Appends only AFTER the Worker reported success; a second entry for the
 * same sourceBrandId is never added (the first proof stands). */
export function appendLedgerEntry(ledgerPath: string, entry: LedgerEntry): boolean {
  const ledger = loadLedger(ledgerPath, entry.manifestSha256);
  if (ledger.entries.some((existing) => existing.sourceBrandId === entry.sourceBrandId))
    return false;
  writeAtomic(ledgerPath, { ...ledger, entries: [...ledger.entries, entry] });
  return true;
}

export function loadBaseline(ledgerPath: string, manifestSha256: string): BaselineFile | null {
  const file = baselinePath(ledgerPath);
  if (!existsSync(file)) return null;
  const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<BaselineFile>;
  if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.baseline))
    throw new LedgerError(`${file} is not a Phase 2A baseline file.`);
  if (parsed.manifestSha256 !== manifestSha256)
    throw new LedgerError(`${file} belongs to a different manifest SHA.`);
  return parsed as BaselineFile;
}

export function saveBaseline(ledgerPath: string, value: BaselineFile) {
  writeAtomic(baselinePath(ledgerPath), value);
}
