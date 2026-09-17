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

/** Widened read-only slice needed ONLY by reconciliation/postflight (never
 * by the mutation path itself) — proving an existing draft's cover is a
 * real, dimensionally-consistent native asset and that nothing was ever
 * published. Kept separate from `ApplyServices` so the mutation-path type
 * stays exactly as narrow as it always was. */
export type ReconciliationServices = ApplyServices & {
  mediaAssets: Pick<EditorialServices["mediaAssets"], "get">;
  publication: Pick<EditorialServices["publication"], "getPublished">;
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

/** Pure, independently testable predicate — Phase 1 is image-PLAN only, so
 * an import-derived document must never carry an inline "image" block
 * (cover ingestion is the sole image path). Exported so this specific
 * safety property can be proven directly against a synthetic document,
 * without needing to coerce buildEditorialDocument() into emitting one. */
export function documentHasInlineImageBlock(document: EditorialDocument): boolean {
  return document.blocks.some((block) => block.type === "image");
}

/** Exactly the fields `runGlobalPreflight` reads — narrower than the full
 * `ApplyRunOptions` so a caller with no ledger/services/upload-pipeline yet
 * (the one-shot Worker bridge's own request validation) can call it without
 * fabricating unused fields. `ApplyRunOptions` structurally satisfies this
 * as-is. */
export type GlobalPreflightInput = Pick<
  ApplyRunOptions,
  "bundle" | "sourceSha256" | "batchFacts" | "plan" | "confirmSha256"
>;

/**
 * Global preflight — every check here must pass before a single draft is
 * created (requirement #3/#4: "Do not create a single draft before all
 * global preflight checks pass"). Never partial: any failure here means
 * ZERO mutation happens at all.
 */
export function runGlobalPreflight(options: GlobalPreflightInput): string | null {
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

export async function checkSequence1Preflight(
  services: ApplyServices,
  sequence1: ApplyPlan["sequence1"],
): Promise<string | null> {
  if (!sequence1.expectedContentId)
    return "Plan has no recorded sequence-1 expectedContentId — re-run prepare with --cms-snapshot so sequence-1 protection can be proven.";
  // listAdminArticles() (behind adminList()) is itself WHERE trashed_at IS
  // NULL — a trashed sequence-1 Release simply would not appear here, so
  // "sequence 1 is not trashed" is proven by this lookup succeeding at all,
  // not by a second, separate trash-table query.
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

/** Outcome of the per-item, mutation-free checks both `runApply()` and
 * `runApplyPreflight()` share — the ONE place resumability/fingerprint/
 * inline-image/cover-alt logic lives, so a live `--preflight-only` run can
 * prove exactly what a real apply would do without duplicating (and
 * risking drift from) that logic. Never touches the network, R2, or the
 * ledger file beyond a read. */
export type ItemPreflightOutcome =
  | { status: "skip" }
  | { status: "ready"; document: EditorialDocument; alt: string | null }
  | { status: "stop"; reason: string }
  /** A draft already exists at this sequence's deterministic contentId with
   * no ledger entry recording it — distinct from a generic "stop" so a
   * caller that supports lost-response recovery (apply-live-cli.ts's
   * one-shot Worker bridge) can attempt `reconcileExistingDraft()` instead
   * of treating this as unconditionally fatal. `runApply()`/
   * `runApplyPreflight()` (no recovery workflow) treat it exactly like
   * "stop". */
  | { status: "conflict-existing"; reason: string };

/**
 * Everything requirements #9/#11/#12/#13 (and the resumability checks
 * requirement #10 in the task's original numbering) need, proven for one
 * plan item WITHOUT ever fetching a PressManager image, calling
 * uploadCoverImage, creating a draft, or writing the ledger. `runApply()`
 * reuses this verbatim for the mutation path so the two callers can never
 * drift apart. Takes an already-loaded `Ledger` object (never a path) so
 * this is equally usable from a Worker request body as from a local file.
 */
export async function checkItemPreflight(
  bundle: SourceBundle,
  services: ApplyServices,
  ledger: Ledger,
  item: ApplyPlanItem,
): Promise<ItemPreflightOutcome> {
  const message = bundle.messages.find((candidate) => candidate.sequence === item.sequence);
  if (!message)
    return {
      status: "stop",
      reason: `Sequence ${item.sequence} is in the plan but missing from the source bundle.`,
    };

  // --- Idempotency / resume: ledger vs. live-state agreement ---
  const existingEntry = findLedgerEntry(ledger, item.sequence);
  if (existingEntry) {
    const draft = await services.drafts.get(existingEntry.contentId);
    if (draft && draft.contentId === item.contentId) return { status: "skip" };
    return {
      status: "stop",
      reason: `Ledger records sequence ${item.sequence} as applied, but the CMS state does not confirm it — manual investigation required before continuing.`,
    };
  }
  const unexpectedExisting = await services.drafts.get(item.contentId);
  if (unexpectedExisting)
    return {
      status: "conflict-existing",
      reason: `A draft already exists at sequence ${item.sequence}'s deterministic contentId, but no ledger entry recorded it — refusing to overwrite or duplicate.`,
    };

  // --- No other active item may already carry this sequence's exact title
  //     under a DIFFERENT contentId — an exact-title collision from outside
  //     this importer's own deterministic-id scheme. ---
  const page = await services.adminList();
  const normalizedTitle = item.title.trim();
  const titleConflict = page.items.find(
    (candidate) =>
      candidate.kind === "release" &&
      candidate.title.trim() === normalizedTitle &&
      candidate.id !== item.contentId,
  );
  if (titleConflict)
    return {
      status: "stop",
      reason: `Sequence ${item.sequence}'s title exactly matches an existing active Release (contentId ${titleConflict.id}) other than its own deterministic contentId.`,
    };

  // --- Re-derive and fingerprint-verify the document (never trust a body
  //     blob sitting in the plan file — there isn't one) ---
  const parsed = parsePressRelease(message.body, item.title);
  let document: EditorialDocument;
  try {
    document = buildEditorialDocument(parsed.bodyBlocks, []);
  } catch (error) {
    return {
      status: "stop",
      reason: `Sequence ${item.sequence} failed to re-build its document at apply time: ${error instanceof Error ? error.message : String(error)}.`,
    };
  }
  const fingerprint = await contentFingerprint(document);
  if (fingerprint !== item.documentFingerprint)
    return {
      status: "stop",
      reason: `Sequence ${item.sequence}'s re-derived document fingerprint no longer matches the approved plan — the source or parser changed since prepare.`,
    };

  // --- No inline image block may ever appear in an import-derived document
  //     (Phase 1 is image-PLAN only; cover ingestion is the sole image
  //     path) — a defensive proof, not just an assumption about
  //     buildEditorialDocument's current behavior. ---
  if (documentHasInlineImageBlock(document))
    return {
      status: "stop",
      reason: `Sequence ${item.sequence}'s re-derived document contains an inline image block — only the cover path may carry an image.`,
    };

  // --- Cover alt text must be usable now, without fetching anything ---
  let alt: string | null = null;
  if (item.cover) {
    alt = effectiveCoverAlt(item);
    if (!alt)
      return {
        status: "stop",
        reason: `Sequence ${item.sequence}'s cover has no usable alt text even after preflight — refusing to fabricate one.`,
      };
  }

  return { status: "ready", document, alt };
}

export type ApplyPreflightResult =
  | { ok: false; stage: "preflight"; reason: string }
  | {
      ok: true;
      readySequences: number[];
      skippedSequences: number[];
      stoppedAtSequence: number | null;
      stopReason: string | null;
    };

/**
 * Read-only counterpart to `runApply()` — proves every global and per-item
 * safety check (requirements #1-#13) without ever fetching a PressManager
 * image, calling `uploadCoverImage`, creating a draft, or writing the
 * ledger. Backs `apply-live-cli.ts --preflight-only`. Shares
 * `runPreflight`/`checkSequence1Preflight`/`checkItemPreflight` verbatim
 * with `runApply()` — there is no second copy of this logic to drift.
 */
export async function runApplyPreflight(options: ApplyRunOptions): Promise<ApplyPreflightResult> {
  const preflightReason = runGlobalPreflight(options);
  if (preflightReason) return { ok: false, stage: "preflight", reason: preflightReason };

  const sequence1Reason = await checkSequence1Preflight(options.services, options.plan.sequence1);
  if (sequence1Reason) return { ok: false, stage: "preflight", reason: sequence1Reason };

  const { bundle, plan, services, ledgerPath } = options;
  const ledger = loadLedger(ledgerPath);
  const readySequences: number[] = [];
  const skippedSequences: number[] = [];
  const items = [...plan.items].sort((a, b) => a.sequence - b.sequence);

  for (const item of items) {
    const outcome = await checkItemPreflight(bundle, services, ledger, item);
    if (outcome.status === "stop" || outcome.status === "conflict-existing")
      return {
        ok: true,
        readySequences,
        skippedSequences,
        stoppedAtSequence: item.sequence,
        stopReason: outcome.reason,
      };
    if (outcome.status === "skip") {
      skippedSequences.push(item.sequence);
      continue;
    }
    readySequences.push(item.sequence);
  }

  return {
    ok: true,
    readySequences,
    skippedSequences,
    stoppedAtSequence: null,
    stopReason: null,
  };
}

export type ApplyOneOptions = {
  bundle: SourceBundle;
  services: ApplyServices;
  ledger: Ledger;
  item: ApplyPlanItem;
  confirmSha256: string;
  now: () => string;
  uploadCoverImage: UploadCoverImage;
  fetchImpl?: FetchImpl;
};

export type ApplyOneOutcome =
  | { status: "skip" }
  | { status: "stop"; reason: string }
  | { status: "conflict-existing"; reason: string }
  | { status: "applied"; entry: LedgerEntry };

/**
 * Mutates AT MOST one sequence — the exact per-item body `runApply()`'s
 * loop used to inline, now the single reusable seam for both the local
 * runner's loop and apply-live-cli.ts's one-shot Worker bridge's
 * `POST /apply-one` (never a second copy of this business logic). Runs
 * `checkItemPreflight()` first and only proceeds past it when "ready" —
 * so every global per-item safety property is proven again immediately
 * before this specific mutation, never assumed from an earlier call.
 */
export async function applyOneItem(options: ApplyOneOptions): Promise<ApplyOneOutcome> {
  const { bundle, services, ledger, item, confirmSha256, now, uploadCoverImage, fetchImpl } =
    options;
  const outcome = await checkItemPreflight(bundle, services, ledger, item);
  if (outcome.status === "stop" || outcome.status === "conflict-existing") return outcome;
  if (outcome.status === "skip") return { status: "skip" };

  const { document, alt } = outcome;
  const message = bundle.messages.find((candidate) => candidate.sequence === item.sequence)!;

  // --- Cover ingestion (requirement #6/#7/#8) ---
  let cover: ArticleCoverImage | undefined;
  if (item.cover) {
    const fetchResult = await fetchPressManagerImage(item.cover.url, fetchImpl);
    if (!fetchResult.ok)
      return {
        status: "stop",
        reason: `Sequence ${item.sequence}'s cover image download failed (${fetchResult.reason}: ${fetchResult.detail}) — no draft created.`,
      };
    const uploadResult = await uploadCoverImage(fetchResult.bytes, fetchResult.contentType ?? "");
    if (!uploadResult.ok)
      return {
        status: "stop",
        reason: `Sequence ${item.sequence}'s cover image failed native-media ingestion (${uploadResult.reason}) — no draft created.`,
      };
    cover = {
      mediaId: uploadResult.mediaId,
      // checkItemPreflight() only returns "ready" with alt: null when
      // item.cover is absent — guaranteed non-null here.
      alt: alt!,
      sourceDimensions: { width: uploadResult.width, height: uploadResult.height },
    };
  }

  // --- Draft creation (requirement #5) — reuses the exact same validated
  //     persistence seam the audit established, never ad-hoc SQL, never an
  //     empty-then-save two-step. ---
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
      status: "stop",
      reason: `Sequence ${item.sequence}'s draft creation failed AFTER cover ingestion${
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
      status: "stop",
      reason: `Sequence ${item.sequence}'s draft was created but failed post-create verification — STOPPING.`,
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
  void draft; // draft's own fields aren't needed beyond having succeeded
  return { status: "applied", entry };
}

/**
 * Sequential, resumable apply — never one giant transaction (requirement
 * #11). Stops at the first failure and reports exactly where; everything
 * created before that point remains a valid, already-committed draft.
 */
export async function runApply(options: ApplyRunOptions): Promise<ApplyRunResult> {
  const preflightReason = runGlobalPreflight(options);
  if (preflightReason) return { ok: false, stage: "preflight", reason: preflightReason };

  const sequence1Reason = await checkSequence1Preflight(options.services, options.plan.sequence1);
  if (sequence1Reason) return { ok: false, stage: "preflight", reason: sequence1Reason };

  const { bundle, plan, confirmSha256, services, now, uploadCoverImage, fetchImpl, ledgerPath } =
    options;
  const ledger = loadLedger(ledgerPath);

  const appliedSequences: number[] = [];
  const skippedSequences: number[] = [];
  const items = [...plan.items].sort((a, b) => a.sequence - b.sequence);

  for (const item of items) {
    const outcome = await applyOneItem({
      bundle,
      services,
      ledger,
      item,
      confirmSha256,
      now,
      uploadCoverImage,
      ...(fetchImpl ? { fetchImpl } : {}),
    });
    if (outcome.status === "stop" || outcome.status === "conflict-existing")
      return {
        ok: true,
        appliedSequences,
        skippedSequences,
        stoppedAtSequence: item.sequence,
        stopReason: outcome.reason,
      };
    if (outcome.status === "skip") {
      skippedSequences.push(item.sequence);
      continue;
    }
    appendLedgerEntry(ledgerPath, outcome.entry);
    appliedSequences.push(item.sequence);
  }

  return {
    ok: true,
    appliedSequences,
    skippedSequences,
    stoppedAtSequence: null,
    stopReason: null,
  };
}

/** Stable canonical fingerprint of a live draft's editorially-meaningful
 * state (metadata + document) — used to prove sequence 1 hasn't drifted
 * between /preflight and any later /apply-one or /postflight call, without
 * needing a second bespoke encoding. */
export function computeCanonicalDraftFingerprint(draft: {
  metadata: unknown;
  document: unknown;
}): Promise<string> {
  return contentFingerprint({ metadata: draft.metadata, document: draft.document });
}

export type ReconciliationOutcome =
  { ok: true; entry: LedgerEntry } | { ok: false; reason: string };

/**
 * Lost-response recovery: proves an EXISTING live draft at a sequence's
 * deterministic contentId is exactly this importer's expected output for
 * that sequence — never a looser "close enough" check — so a client that
 * lost an /apply-one response can safely record the sequence as applied
 * WITHOUT re-mutating anything. Any mismatch fails closed with a specific
 * reason instead of guessing.
 */
export async function reconcileExistingDraft(options: {
  bundle: SourceBundle;
  services: ReconciliationServices;
  item: ApplyPlanItem;
  confirmSha256: string;
  now: () => string;
}): Promise<ReconciliationOutcome> {
  const { bundle, services, item, confirmSha256, now } = options;
  const draft = await services.drafts.get(item.contentId);
  if (!draft)
    return {
      ok: false,
      reason: `No existing draft found at sequence ${item.sequence}'s deterministic contentId to reconcile.`,
    };
  if (draft.kind !== "release")
    return {
      ok: false,
      reason: `Existing draft at sequence ${item.sequence}'s contentId is not kind=release.`,
    };
  if (draft.metadata.title !== item.title)
    return {
      ok: false,
      reason: `Existing draft's title does not match sequence ${item.sequence}'s expected title.`,
    };
  if ("summary" in draft.metadata || "byline" in draft.metadata)
    return {
      ok: false,
      reason: `Existing draft at sequence ${item.sequence} carries an unexpected summary/byline — not this importer's output.`,
    };
  if (
    draft.metadata.organizationRefs.length !== 0 ||
    draft.metadata.caseIds.length !== 0 ||
    draft.metadata.eventIds.length !== 0 ||
    draft.metadata.taxonomyRefs.length !== 0
  )
    return {
      ok: false,
      reason: `Existing draft at sequence ${item.sequence} carries unexpected non-empty references — not this importer's output.`,
    };

  const message = bundle.messages.find((candidate) => candidate.sequence === item.sequence);
  if (!message)
    return {
      ok: false,
      reason: `Sequence ${item.sequence} is missing from the source bundle during reconciliation.`,
    };
  const parsed = parsePressRelease(message.body, item.title);
  let expectedDocument: EditorialDocument;
  try {
    expectedDocument = buildEditorialDocument(parsed.bodyBlocks, []);
  } catch (error) {
    return {
      ok: false,
      reason: `Sequence ${item.sequence} failed to re-build its document during reconciliation: ${error instanceof Error ? error.message : String(error)}.`,
    };
  }
  const expectedFingerprint = await contentFingerprint(expectedDocument);
  if (expectedFingerprint !== item.documentFingerprint)
    return {
      ok: false,
      reason: `Sequence ${item.sequence}'s re-derived document fingerprint no longer matches the approved plan during reconciliation.`,
    };
  const draftDocumentFingerprint = await contentFingerprint(draft.document);
  if (draftDocumentFingerprint !== item.documentFingerprint)
    return {
      ok: false,
      reason: `Existing draft's own document fingerprint does not match sequence ${item.sequence}'s expected fingerprint.`,
    };
  if (documentHasInlineImageBlock(draft.document))
    return {
      ok: false,
      reason: `Existing draft at sequence ${item.sequence} contains an inline image block — not this importer's output.`,
    };

  let coverMediaId: string | null = null;
  if (item.cover) {
    const expectedAlt = effectiveCoverAlt(item);
    if (!expectedAlt)
      return {
        ok: false,
        reason: `Sequence ${item.sequence}'s cover has no usable alt text during reconciliation.`,
      };
    const cover = draft.metadata.cover;
    if (!cover)
      return {
        ok: false,
        reason: `Existing draft at sequence ${item.sequence} is missing its expected cover.`,
      };
    if (cover.alt !== expectedAlt)
      return {
        ok: false,
        reason: `Existing draft's cover alt text does not match sequence ${item.sequence}'s expected alt.`,
      };
    const asset = await services.mediaAssets.get(cover.mediaId);
    if (!asset)
      return {
        ok: false,
        reason: `Existing draft's cover mediaId at sequence ${item.sequence} does not resolve to a real native media asset.`,
      };
    if (
      asset.width !== cover.sourceDimensions.width ||
      asset.height !== cover.sourceDimensions.height
    )
      return {
        ok: false,
        reason: `Existing draft's cover dimensions at sequence ${item.sequence} are inconsistent with its own native media asset.`,
      };
    coverMediaId = cover.mediaId;
  } else if (draft.metadata.cover) {
    return {
      ok: false,
      reason: `Existing draft at sequence ${item.sequence} has a cover but none was expected.`,
    };
  }

  const published = await services.publication.getPublished(item.contentId);
  if (published)
    return {
      ok: false,
      reason: `Existing draft at sequence ${item.sequence} has already been published — refusing to treat a published item as recoverable importer output.`,
    };

  return {
    ok: true,
    entry: {
      sequence: item.sequence,
      contentId: item.contentId,
      hashedGmailMessageId: hashGmailMessageId(message.gmailMessageId),
      planSha256: confirmSha256,
      createdAt: now(),
      documentFingerprint: item.documentFingerprint,
      coverMediaId,
    },
  };
}

export type PostflightItemOutcome = { ok: true } | { ok: false; reason: string };

/**
 * Read-only per-item postflight — proves a completed sequence's live
 * draft still matches expected importer output exactly, using only
 * existing read seams (adminList/drafts.get/mediaAssets.get/
 * publication.getPublished) — never a bespoke SQL report query.
 */
export async function verifyPostflightItem(
  services: ReconciliationServices,
  item: ApplyPlanItem,
  ledgerEntry: LedgerEntry,
): Promise<PostflightItemOutcome> {
  const draft = await services.drafts.get(item.contentId);
  if (!draft)
    return { ok: false, reason: `Sequence ${item.sequence}: no live draft at ${item.contentId}.` };
  if (draft.kind !== "release")
    return { ok: false, reason: `Sequence ${item.sequence}: draft is not kind=release.` };
  if (draft.metadata.title !== item.title)
    return { ok: false, reason: `Sequence ${item.sequence}: draft title does not match plan.` };
  if ("summary" in draft.metadata || "byline" in draft.metadata)
    return {
      ok: false,
      reason: `Sequence ${item.sequence}: draft carries an unexpected summary/byline.`,
    };
  if (
    draft.metadata.organizationRefs.length !== 0 ||
    draft.metadata.caseIds.length !== 0 ||
    draft.metadata.eventIds.length !== 0 ||
    draft.metadata.taxonomyRefs.length !== 0
  )
    return { ok: false, reason: `Sequence ${item.sequence}: draft has unexpected non-empty refs.` };
  if (!draft.document.blocks.length)
    return { ok: false, reason: `Sequence ${item.sequence}: draft document is empty.` };
  if (documentHasInlineImageBlock(draft.document))
    return {
      ok: false,
      reason: `Sequence ${item.sequence}: draft contains an inline image block.`,
    };
  const draftFingerprint = await contentFingerprint(draft.document);
  if (draftFingerprint !== item.documentFingerprint)
    return {
      ok: false,
      reason: `Sequence ${item.sequence}: live document fingerprint no longer matches the approved plan.`,
    };

  if (item.cover) {
    const expectedAlt = effectiveCoverAlt(item);
    const cover = draft.metadata.cover;
    if (!cover)
      return { ok: false, reason: `Sequence ${item.sequence}: expected cover is missing.` };
    if (expectedAlt && cover.alt !== expectedAlt)
      return {
        ok: false,
        reason: `Sequence ${item.sequence}: cover alt text does not match plan.`,
      };
    if (cover.mediaId !== ledgerEntry.coverMediaId)
      return {
        ok: false,
        reason: `Sequence ${item.sequence}: cover mediaId does not match the recorded ledger entry.`,
      };
    const asset = await services.mediaAssets.get(cover.mediaId);
    if (!asset)
      return {
        ok: false,
        reason: `Sequence ${item.sequence}: cover mediaId does not resolve to a real native media asset.`,
      };
    if (
      asset.width !== cover.sourceDimensions.width ||
      asset.height !== cover.sourceDimensions.height
    )
      return {
        ok: false,
        reason: `Sequence ${item.sequence}: cover dimensions are inconsistent with its native media asset.`,
      };
  } else if (draft.metadata.cover) {
    return { ok: false, reason: `Sequence ${item.sequence}: draft has a cover but none expected.` };
  }

  const published = await services.publication.getPublished(item.contentId);
  if (published)
    return {
      ok: false,
      reason: `Sequence ${item.sequence}: a publication head exists — this importer must never publish.`,
    };

  return { ok: true };
}
