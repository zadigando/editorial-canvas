import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Ledger, LedgerEntry } from "./apply-contracts.ts";

export class LedgerError extends Error {}

const EMPTY_LEDGER: Ledger = { schemaVersion: 1, entries: [] };

/** No file yet is a fresh ledger, not an error — the very first apply run
 * for a batch has nothing to resume from. A file that exists but is
 * malformed IS an error: silently treating corrupt resume state as "start
 * over" risks a duplicate create. */
export function loadLedger(path: string): Ledger {
  if (!existsSync(path)) return { ...EMPTY_LEDGER, entries: [] };
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (cause) {
    throw new LedgerError(`Cannot read ledger at ${path}: ${String(cause)}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (cause) {
    throw new LedgerError(`Ledger at ${path} is not valid JSON: ${String(cause)}`);
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    (parsed as { schemaVersion?: unknown }).schemaVersion !== 1 ||
    !Array.isArray((parsed as { entries?: unknown }).entries)
  )
    throw new LedgerError(`Ledger at ${path} does not match the expected schema.`);
  return parsed as Ledger;
}

export function findLedgerEntry(ledger: Ledger, sequence: number): LedgerEntry | null {
  return ledger.entries.find((entry) => entry.sequence === sequence) ?? null;
}

/** Read-modify-write: always re-reads the current on-disk state before
 * appending, so two separate process invocations never silently clobber
 * each other's entries (this tool is meant to run one apply at a time, but
 * this keeps a stale in-memory ledger from ever being the write source of
 * truth). Refuses to append a second entry for the same sequence. */
export function appendLedgerEntry(path: string, entry: LedgerEntry): Ledger {
  const current = loadLedger(path);
  if (findLedgerEntry(current, entry.sequence))
    throw new LedgerError(`Ledger already has an entry for sequence ${entry.sequence}.`);
  const next: Ledger = { schemaVersion: 1, entries: [...current.entries, entry] };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(next, null, 2) + "\n", "utf8");
  return next;
}
