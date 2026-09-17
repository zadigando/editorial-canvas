import { canonicalContentJson, contentFingerprint } from "../../src/content/fingerprint.ts";
import type { ArticleCoverImage } from "../../src/content/domain/archive.ts";
import type { EditorialDocument } from "../../src/content/domain/document.ts";
// Type-only — carries zero runtime capability, so importing it here does not
// give this module any way to touch D1/R2 itself. Only apply-cli.ts (the
// one composition/wiring point) ever imports the real, executable
// createEditorialServices/createUploadMediaHandler/runWithEditorialRuntimeEnv
// — see tests/release-import.test.ts's import-safety test for the exact
// boundary this is meant to preserve.
import type { EditorialServices } from "../../src/server/editorial/runtime/services.ts";
import type { BundleIntegrityFacts } from "./source.ts";
import type { SourceBundle } from "./contracts.ts";
import type { ApplyPlan, ApplyPlanItem, Ledger, LedgerEntry } from "./apply-contracts.ts";
import { parsePressRelease } from "./parse-pressmanager.ts";
import { buildEditorialDocument } from "./build-document.ts";
import { hashGmailMessageId } from "./identity.ts";
import { planSha256 } from "./prepare.ts";
import { fetchPressManagerImage, type FetchImpl } from "./pressmanager-fetch.ts";
import { appendLedgerEntry, findLedgerEntry, loadLedger } from "./ledger.ts";

export type UploadCoverImageResult =
  { ok: true; mediaId: string; width: number; height: number } | { ok: false; reason: string };

/** Pre-composed by the caller (apply-cli.ts, or a test) — apply-core.ts
 * itself never threads a Cloudflare env/binding or an actor through
 * AsyncLocalStorage; it only calls this function with already-downloaded
 * bytes and lets the caller decide how those reach the real
 * createUploadMediaHandler pipeline (see requirement #12 — "R2/media
 * runtime env" and "actor" are injected AT this seam, one level up from
 * apply-core's own orchestration logic). */
export type UploadCoverImage = (
  bytes: Uint8Array,
  contentType: string,
) => Promise<UploadCoverImageResult>;

/** Everything apply-core needs from the real EditorialServices — a subset
 * type so a test fake only has to implement two calls, while the real
 * `createEditorialServices(db)` object (structurally) satisfies it as-is
 * (excess properties on an already-typed value, as opposed to an object
 * literal, are never an error). `drafts` is narrowed to exactly
 * create/get — apply-core never lists, saves, or reviews a draft. */
export type ApplyServices = {
  adminList: EditorialServices["adminList"];
  drafts: Pick<EditorialServices["drafts"], "create" | "get">;
};

export type ApplyRunOptions = {
  bundle: SourceBundle;
  sourceSha256: string;
  batchFacts: BundleIntegrityFacts;
  plan: ApplyPlan;
  confirmSha256: string;
  services: ApplyServices;
  actorId: string;
  now: () => string;
  uploadCoverImage: UploadCoverImage;
  fetchImpl?: FetchImpl;
  ledgerPath: string;
};

export type ApplyRunResult =
  | { ok: false; stage: "preflight"; reason: string }
  | {
      ok: true;
      appliedSequences: number[];
      skippedSequences: number[];
      stoppedAtSequence: number | null;
      stopReason: string | null;
    };

const sortedSequences = (values: readonly number[]) => [...values].sort((a, b) => a - b);
const sameSequenceSet = (a: readonly number[], b: readonly number[]) => {
  const sa = sortedSequences(a);
  const sb = sortedSequences(b);
  return sa.length === sb.length && sa.every((value, index) => value === sb[index]);
};

/** Deep structural equality via the same canonical JSON encoding used for
 * fingerprinting — avoids a hand-rolled recursive comparator drifting from
 * the encoding contentFingerprint()/planSha256() already rely on. */
const canonicalEqual = (a: unknown, b: unknown) =>
  canonicalContentJson(a) === canonicalContentJson(b);

/** A plan item is only genuinely BLOCKED if a human has not since added a
 * resolving cover.altOverride to the (re-approved) plan — see
 * apply-contracts.ts's ApplyPlanCover doc comment. */
function isEffectivelyBlocked(item: ApplyPlanItem): boolean {
  if (item.status !== "BLOCKED") return false;
  const override = item.cover?.altOverride?.trim();
  return !override;
}

function effectiveCoverAlt(item: ApplyPlanItem): string | null {
  const override = item.cover?.altOverride?.trim();
  if (override) return override;
  return item.cover?.altCandidate ?? null;
}

/**
 * Global preflight — every check here must pass before a single draft is
 * created (requirement #3/#4: "Do not create a single draft before all
 * global preflight checks pass"). Never partial: any failure here means
 * ZERO mutation happens at all.
 */
function runPreflight(options: ApplyRunOptions): string | null {
  const { bundle, sourceSha256, batchFacts, plan, confirmSha256 } = options;

  if (sourceSha256 !== plan.sourceSha256)
    return `Source bundle SHA-256 changed since prepare (plan: ${plan.sourceSha256}, now: ${sourceSha256}).`;

  const recomputedPlanSha = planSha256(plan);
  if (recomputedPlanSha !== confirmSha256)
    return `--confirm SHA does not match the plan's own SHA-256 (plan: ${recomputedPlanSha}, confirm: ${confirmSha256}) — the plan may have been edited after approval.`;

  if (!canonicalEqual(batchFacts, plan.batchFacts))
    return "Batch integrity facts differ from what the plan was built against — re-run prepare.";

  const candidateSequences = bundle.messages
    .filter((message) => message.sequence !== 1)
    .map((message) => message.sequence);
  if (!sameSequenceSet(candidateSequences, plan.expectedSequences))
    return "The source bundle's candidate sequence set no longer matches the plan's expectedSequences.";

  const blocked = plan.items.filter(isEffectivelyBlocked).map((item) => item.sequence);
  if (blocked.length)
    return `${blocked.length} item(s) are BLOCKED and unresolved: sequence(s) ${blocked.join(", ")}.`;

  return null;
}

async function checkSequence1Preflight(
  services: ApplyServices,
  sequence1: ApplyPlan["sequence1"],
): Promise<string | null> {
  if (!sequence1.expectedContentId)
    return "Plan has no recorded sequence-1 expectedContentId — re-run prepare with --cms-snapshot so sequence-1 protection can be proven.";
  const page = await services.adminList();
  const normalizedTitle = sequence1.title.trim();
  const matches = page.items.filter(
    (item) => item.kind === "release" && item.title.trim() === normalizedTitle,
  );
  if (matches.length !== 1)
    return `Expected exactly one existing Release matching sequence 1's title, found ${matches.length}.`;
  if (matches[0]!.id !== sequence1.expectedContentId)
    return "The existing Release matching sequence 1's title does not have the contentId the plan expected — STOPPING before any mutation.";
  return null;
}

/**
 * Sequential, resumable apply — never one giant transaction (requirement
 * #11). Stops at the first failure and reports exactly where; everything
 * created before that point remains a valid, already-committed draft.
 */
export async function runApply(options: ApplyRunOptions): Promise<ApplyRunResult> {
  const preflightReason = runPreflight(options);
  if (preflightReason) return { ok: false, stage: "preflight", reason: preflightReason };

  const sequence1Reason = await checkSequence1Preflight(options.services, options.plan.sequence1);
  if (sequence1Reason) return { ok: false, stage: "preflight", reason: sequence1Reason };

  const { bundle, plan, confirmSha256, services, now, uploadCoverImage, fetchImpl, ledgerPath } =
    options;

  const appliedSequences: number[] = [];
  const skippedSequences: number[] = [];
  const items = [...plan.items].sort((a, b) => a.sequence - b.sequence);

  for (const item of items) {
    const message = bundle.messages.find((candidate) => candidate.sequence === item.sequence);
    if (!message)
      return {
        ok: true,
        appliedSequences,
        skippedSequences,
        stoppedAtSequence: item.sequence,
        stopReason: `Sequence ${item.sequence} is in the plan but missing from the source bundle.`,
      };

    // --- Idempotency / resume (requirement #10) ---
    const ledger: Ledger = loadLedger(ledgerPath);
    const existingEntry = findLedgerEntry(ledger, item.sequence);
    if (existingEntry) {
      const draft = await services.drafts.get(existingEntry.contentId);
      if (draft && draft.contentId === item.contentId) {
        skippedSequences.push(item.sequence);
        continue;
      }
      return {
        ok: true,
        appliedSequences,
        skippedSequences,
        stoppedAtSequence: item.sequence,
        stopReason: `Ledger records sequence ${item.sequence} as applied, but the CMS state does not confirm it — manual investigation required before continuing.`,
      };
    }
    const unexpectedExisting = await services.drafts.get(item.contentId);
    if (unexpectedExisting) {
      return {
        ok: true,
        appliedSequences,
        skippedSequences,
        stoppedAtSequence: item.sequence,
        stopReason: `A draft already exists at sequence ${item.sequence}'s deterministic contentId, but no ledger entry recorded it — refusing to overwrite or duplicate.`,
      };
    }

    // --- Re-derive and fingerprint-verify the document (never trust a
    //     body blob sitting in the plan file — there isn't one) ---
    const parsed = parsePressRelease(message.body, item.title);
    let document: EditorialDocument;
    try {
      document = buildEditorialDocument(parsed.bodyBlocks, []);
    } catch (error) {
      return {
        ok: true,
        appliedSequences,
        skippedSequences,
        stoppedAtSequence: item.sequence,
        stopReason: `Sequence ${item.sequence} failed to re-build its document at apply time: ${error instanceof Error ? error.message : String(error)}.`,
      };
    }
    const fingerprint = await contentFingerprint(document);
    if (fingerprint !== item.documentFingerprint) {
      return {
        ok: true,
        appliedSequences,
        skippedSequences,
        stoppedAtSequence: item.sequence,
        stopReason: `Sequence ${item.sequence}'s re-derived document fingerprint no longer matches the approved plan — the source or parser changed since prepare.`,
      };
    }

    // --- Cover ingestion (requirement #6/#7/#8) ---
    let cover: ArticleCoverImage | undefined;
    if (item.cover) {
      const alt = effectiveCoverAlt(item);
      if (!alt)
        return {
          ok: true,
          appliedSequences,
          skippedSequences,
          stoppedAtSequence: item.sequence,
          stopReason: `Sequence ${item.sequence}'s cover has no usable alt text even after preflight — refusing to fabricate one.`,
        };
      const fetchResult = await fetchPressManagerImage(item.cover.url, fetchImpl);
      if (!fetchResult.ok)
        return {
          ok: true,
          appliedSequences,
          skippedSequences,
          stoppedAtSequence: item.sequence,
          stopReason: `Sequence ${item.sequence}'s cover image download failed (${fetchResult.reason}: ${fetchResult.detail}) — no draft created.`,
        };
      const uploadResult = await uploadCoverImage(fetchResult.bytes, fetchResult.contentType ?? "");
      if (!uploadResult.ok)
        return {
          ok: true,
          appliedSequences,
          skippedSequences,
          stoppedAtSequence: item.sequence,
          stopReason: `Sequence ${item.sequence}'s cover image failed native-media ingestion (${uploadResult.reason}) — no draft created.`,
        };
      cover = {
        mediaId: uploadResult.mediaId,
        alt,
        sourceDimensions: { width: uploadResult.width, height: uploadResult.height },
      };
    }

    // --- Draft creation (requirement #5) — reuses the exact same
    //     validated persistence seam the audit established, never ad-hoc
    //     SQL, never an empty-then-save two-step. ---
    let draft: Awaited<ReturnType<ApplyServices["drafts"]["create"]>>;
    try {
      draft = await services.drafts.create({
        contentId: item.contentId,
        kind: "release",
        metadata: {
          title: item.title,
          organizationRefs: [],
          caseIds: [],
          eventIds: [],
          taxonomyRefs: [],
          ...(cover ? { cover } : {}),
        },
        document,
        now: now(),
      });
    } catch (error) {
      return {
        ok: true,
        appliedSequences,
        skippedSequences,
        stoppedAtSequence: item.sequence,
        stopReason: `Sequence ${item.sequence}'s draft creation failed AFTER cover ingestion${
          cover
            ? ` (mediaId ${cover.mediaId} is now an unreferenced/orphaned native asset — no automatic cleanup was attempted)`
            : ""
        }: ${error instanceof Error ? error.message : String(error)}.`,
      };
    }

    // --- Verify persisted (requirement #19-style postflight, per item) ---
    const readBack = await services.drafts.get(item.contentId);
    if (
      !readBack ||
      readBack.kind !== "release" ||
      readBack.metadata.title !== item.title ||
      (cover && readBack.metadata.cover?.mediaId !== cover.mediaId)
    )
      return {
        ok: true,
        appliedSequences,
        skippedSequences,
        stoppedAtSequence: item.sequence,
        stopReason: `Sequence ${item.sequence}'s draft was created but failed post-create verification — STOPPING.`,
      };

    const entry: LedgerEntry = {
      sequence: item.sequence,
      contentId: item.contentId,
      hashedGmailMessageId: hashGmailMessageId(message.gmailMessageId),
      planSha256: confirmSha256,
      createdAt: now(),
      documentFingerprint: item.documentFingerprint,
      coverMediaId: cover?.mediaId ?? null,
    };
    appendLedgerEntry(ledgerPath, entry);
    appliedSequences.push(item.sequence);
    void draft; // draft's own fields aren't needed beyond having succeeded
  }

  return {
    ok: true,
    appliedSequences,
    skippedSequences,
    stoppedAtSequence: null,
    stopReason: null,
  };
}
