/**
 * Pure request/response shapes shared by worker.ts (the temporary
 * Cloudflare Worker) and client-cli.ts (the local operator CLI). Zero
 * executable server/editorial imports here — this file must stay safely
 * importable from plain Node tooling with no D1/R2/Cloudflare surface at
 * all. Every field below is exactly what the protocol needs; nothing here
 * carries a raw Gmail message ID or contact text on its own (those live
 * inside `sourceBundle`, which the Worker never persists — see worker.ts's
 * own doc comment).
 */
import type { BundleIntegrityFacts } from "../source.ts";
import type { SourceBundle } from "../contracts.ts";
import type { ApplyPlan, Ledger, LedgerEntry } from "../apply-contracts.ts";

/** Common envelope every route requires — the local client always sends
 * the FULL current bundle/plan/ledger; the Worker holds none of it
 * server-side between requests (see "LOST-RESPONSE / RESUME SAFETY"). */
export type BaseRequestBody = {
  sourceBundle: SourceBundle;
  sourceSha256: string;
  batchFacts: BundleIntegrityFacts;
  plan: ApplyPlan;
  confirmSha256: string;
  /** Whatever the operator's local ledger currently holds — never trusted
   * blindly; the Worker still proves live-CMS agreement for every entry. */
  ledger: Ledger;
};

export type FailureResponseBody = { ok: false; reason: string };

export type PreflightRequestBody = BaseRequestBody;

export type PreflightResponseBody =
  | FailureResponseBody
  | {
      ok: true;
      readySequences: number[];
      skippedSequences: number[];
      /** Sequences whose live draft already exists (no ledger entry) but
       * was proven, read-only, to be exactly this importer's expected
       * output — see reconcileExistingDraft() in apply-core.ts. */
      reconciledSequences: number[];
      stoppedAtSequence: number | null;
      stopReason: string | null;
      /** Canonical fingerprint of sequence 1's live draft state at the
       * moment of this preflight — hand this back unchanged on every
       * subsequent /apply-one and /postflight call for this run. */
      sequence1Fingerprint: string;
    };

export type ApplyOneRequestBody = BaseRequestBody & {
  sequence: number;
  /** The exact value /preflight returned — re-checked on every call so a
   * sequence-1 edit mid-run is caught before mutating anything further. */
  sequence1Fingerprint: string;
};

export type ApplyOneResponseBody =
  | FailureResponseBody
  | { ok: true; status: "applied"; entry: LedgerEntry }
  | { ok: true; status: "skip" }
  | { ok: true; status: "reconciled"; entry: LedgerEntry };

export type PostflightRequestBody = BaseRequestBody & {
  sequence1Fingerprint: string;
};

export type PostflightResponseBody =
  FailureResponseBody | { ok: true; allValid: true; verifiedSequences: number[] };
