import type { EditorialServices } from "../../src/server/editorial/runtime/services.ts";
import type { EditorialDocument } from "../../src/content/domain/document.ts";
import { applyContactTelLinks, type TelLineReport } from "./contact-tel-links.ts";
import type { BatchIdentityEntry } from "./batch-identity.ts";

/** A genuine structural check, not an assumption: every block index the
 * transform didn't report as changed must be byte-identical before/after. */
function unreportedBlocksUnchanged(
  before: EditorialDocument,
  after: EditorialDocument,
  report: readonly TelLineReport[],
): boolean {
  if (before.version !== after.version || before.blocks.length !== after.blocks.length)
    return false;
  const changedIndices = new Set(
    report.filter((r) => r.outcome.status === "would-link").map((r) => r.blockIndex),
  );
  return before.blocks.every(
    (block, index) =>
      changedIndices.has(index) || JSON.stringify(block) === JSON.stringify(after.blocks[index]),
  );
}

/**
 * Deliberately narrow, structural — mirrors apply-core.ts's ApplyServices
 * boundary. This module imports src/server/editorial/** only as `import
 * type`, so it carries zero executable persistence/runtime capability of
 * its own; only a CLI entry point composing a real `createEditorialServices`
 * result (or a test harness's local D1) ever supplies a value here.
 */
export type RepairServices = {
  drafts: Pick<EditorialServices["drafts"], "get" | "save">;
};

export type RepairItemResult =
  | { sequence: number; contentId: string; status: "missing" }
  | {
      sequence: number;
      contentId: string;
      status: "no-change";
      draftVersion: number;
      eligibleTelLines: number;
      alreadyLinkedTelLines: number;
      invalidTelLines: { text: string; reason: string }[];
    }
  | {
      sequence: number;
      contentId: string;
      status: "would-change" | "changed";
      draftVersion: number;
      eligibleTelLines: number;
      alreadyLinkedTelLines: number;
      changedTelLines: number;
      invalidTelLines: { text: string; reason: string }[];
      newHrefs: string[];
      byteStructurallyEquivalentOtherwise: boolean;
    }
  | { sequence: number; contentId: string; status: "save-failed"; reason: string };

export type RepairRunResult = {
  mode: "dry-run" | "apply";
  items: RepairItemResult[];
};

/**
 * For each of the batch's known content IDs: load its current editable
 * draft (never a published revision), run the pure applyContactTelLinks
 * transform, and either report what would change (dry-run) or save the
 * result as a normal new draft revision through the existing optimistic-
 * concurrency save path (apply). Never touches D1 directly, never publishes,
 * never mutates a published revision — services.drafts.save only ever
 * writes the editable draft row (see article-drafts.ts). Skips
 * already-correct documents (status "no-change"). Each item is independent
 * (no cross-item ordering dependency, unlike the original sequential
 * import), so one item's save-failed does not stop the rest — the whole run
 * is safely re-runnable: an item already saved is idempotently detected as
 * "no-change" on the next pass.
 */
export async function runContactTelRepair(options: {
  services: RepairServices;
  targets: readonly BatchIdentityEntry[];
  now: string;
  mode: "dry-run" | "apply";
}): Promise<RepairRunResult> {
  const items: RepairItemResult[] = [];
  for (const target of options.targets) {
    const draft = await options.services.drafts.get(target.contentId);
    if (!draft) {
      items.push({ sequence: target.sequence, contentId: target.contentId, status: "missing" });
      continue;
    }
    const result = applyContactTelLinks(draft.document);
    const alreadyLinked = result.report.filter((r) => r.outcome.status === "already-linked").length;
    const wouldChange = result.report.filter((r) => r.outcome.status === "would-link");
    const invalid = result.report
      .filter(
        (
          r,
        ): r is (typeof result.report)[number] & {
          outcome: { status: "invalid"; reason: string };
        } => r.outcome.status === "invalid",
      )
      .map((r) => ({ text: r.text, reason: r.outcome.reason }));

    if (!result.changed) {
      items.push({
        sequence: target.sequence,
        contentId: target.contentId,
        status: "no-change",
        draftVersion: draft.version,
        eligibleTelLines: result.report.length,
        alreadyLinkedTelLines: alreadyLinked,
        invalidTelLines: invalid,
      });
      continue;
    }

    const newHrefs = wouldChange.map((r) =>
      r.outcome.status === "would-link" ? r.outcome.href : "",
    );
    const byteStructurallyEquivalentOtherwise = unreportedBlocksUnchanged(
      draft.document,
      result.document,
      result.report,
    );

    if (options.mode === "dry-run") {
      items.push({
        sequence: target.sequence,
        contentId: target.contentId,
        status: "would-change",
        draftVersion: draft.version,
        eligibleTelLines: result.report.length,
        alreadyLinkedTelLines: alreadyLinked,
        changedTelLines: wouldChange.length,
        invalidTelLines: invalid,
        newHrefs,
        byteStructurallyEquivalentOtherwise,
      });
      continue;
    }

    const saved = await options.services.drafts.save({
      contentId: target.contentId,
      expectedVersion: draft.version,
      metadata: draft.metadata,
      document: result.document,
      now: options.now,
    });
    if (!saved.ok) {
      items.push({
        sequence: target.sequence,
        contentId: target.contentId,
        status: "save-failed",
        reason: saved.reason,
      });
      continue;
    }
    items.push({
      sequence: target.sequence,
      contentId: target.contentId,
      status: "changed",
      draftVersion: saved.draft.version,
      eligibleTelLines: result.report.length,
      alreadyLinkedTelLines: alreadyLinked,
      changedTelLines: wouldChange.length,
      invalidTelLines: invalid,
      newHrefs,
      byteStructurallyEquivalentOtherwise,
    });
  }
  return { mode: options.mode, items };
}
