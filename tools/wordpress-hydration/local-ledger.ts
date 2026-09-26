/**
 * Local, human-inspectable resumability log — NOT the source of truth for
 * idempotency (that is always the CMS's own current draft state, checked
 * fresh by `hydrateOne` on every run; see hydrate-one.ts). Deliberately kept
 * OUT of the `wordpress_archive_ledger`/`wordpress_archive_checkpoint` D1
 * tables: those are the archive IMPORT's own append-only audit trail for a
 * different plan (see migration 0012's header comment), and this repo's own
 * convention for every other importer (tools/organization-import,
 * tools/release-import) is a local JSON ledger file, not a D1 table — this
 * follows that precedent rather than inventing a new one.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export type LocalLedgerEntry = {
  contentId: string;
  sourceKey: string;
  status: "applied" | "already-applied" | "drifted";
  detail: string | null;
  occurredAt: string;
};

export type LocalLedger = { planSha256: string; entries: LocalLedgerEntry[] };

export function loadLocalLedger(filePath: string, planSha256: string): LocalLedger {
  if (!existsSync(filePath)) return { planSha256, entries: [] };
  const parsed = JSON.parse(readFileSync(filePath, "utf8")) as LocalLedger;
  if (parsed.planSha256 !== planSha256)
    throw new Error(
      `Local hydration ledger at ${filePath} belongs to a different plan (${parsed.planSha256}); refusing to mix runs. Use a fresh --ledger path for a new plan.`,
    );
  return parsed;
}

export function appendLocalLedger(filePath: string, ledger: LocalLedger, entry: LocalLedgerEntry): LocalLedger {
  const next: LocalLedger = { ...ledger, entries: [...ledger.entries, entry] };
  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(next, null, 2) + "\n");
  return next;
}

export function alreadyRecorded(ledger: LocalLedger, contentId: string): boolean {
  return ledger.entries.some((e) => e.contentId === contentId && (e.status === "applied" || e.status === "already-applied"));
}
