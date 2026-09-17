import { createHash } from "node:crypto";
import { canonicalContentJson, contentFingerprint } from "../../src/content/fingerprint.ts";
import type { SourceBundle } from "./contracts.ts";
import type { BundleIntegrityFacts } from "./source.ts";
import { parsePressRelease } from "./parse-pressmanager.ts";
import { buildEditorialDocument } from "./build-document.ts";
import { assessImageAccessibility } from "./build-plan.ts";
import { deterministicContentId } from "./identity.ts";
import { findGoldStandardInSnapshot, type CmsSnapshot } from "./cms-snapshot.ts";
import type { ApplyPlan, ApplyPlanCover, ApplyPlanItem } from "./apply-contracts.ts";

/**
 * Builds the private, gitignored apply plan for every sequence EXCEPT
 * sequence 1 (the existing gold-standard Release, which must never be
 * created/updated/overwritten — sequence 1 never enters this plan's
 * `items` at all, not even as a skipped/blocked entry).
 *
 * The plan deliberately never embeds the full parsed body or document —
 * only a content fingerprint (src/content/fingerprint.ts's
 * contentFingerprint) and a block count. apply-core.ts re-derives the full
 * EditorialDocument from the same (SHA-verified) source bundle at apply
 * time and refuses to proceed unless the freshly-computed fingerprint
 * matches this recorded value — the plan is a REVIEW artifact, never the
 * apply-time source of body content.
 *
 * `cmsSnapshot` is optional, same as the existing dry-run CLI's
 * `--cms-snapshot` — when supplied, sequence 1's real existing contentId is
 * resolved and recorded so apply's live CMS preflight has something
 * concrete to check against (see apply-core.ts). Without it,
 * `sequence1.expectedContentId` stays null and apply must refuse to run at
 * all, since sequence-1 protection could not otherwise be proven.
 */
export async function buildApplyPlan(
  bundle: SourceBundle,
  sourceSha256: string,
  batchFacts: BundleIntegrityFacts,
  now: string,
  cmsSnapshot: CmsSnapshot | null,
): Promise<ApplyPlan> {
  const goldMessage = bundle.messages.find((message) => message.sequence === 1);
  if (!goldMessage)
    throw new Error("Source bundle has no sequence 1 — cannot establish sequence-1 protection.");
  const sequence1Title = goldMessage.subject.trim();
  let expectedContentId: string | null = null;
  if (cmsSnapshot) {
    const match = findGoldStandardInSnapshot(cmsSnapshot, sequence1Title);
    if (match !== "none" && match !== "multiple") expectedContentId = match.contentId;
  }

  const candidates = bundle.messages
    .filter((message) => message.sequence !== 1)
    .sort((a, b) => a.sequence - b.sequence);

  const items: ApplyPlanItem[] = [];
  for (const message of candidates) {
    const canonicalTitle = message.subject.trim();
    const parsed = parsePressRelease(message.body, canonicalTitle);
    const contentId = deterministicContentId(message.gmailMessageId);

    let documentFingerprint = "";
    let documentBlockCount = 0;
    let status: ApplyPlanItem["status"] = "READY";
    let blockedReason: string | null = null;
    try {
      const warnings: string[] = [];
      const document = buildEditorialDocument(parsed.bodyBlocks, warnings);
      documentFingerprint = await contentFingerprint(document);
      documentBlockCount = document.blocks.length;
    } catch (error) {
      status = "BLOCKED";
      blockedReason = `Document failed to build: ${error instanceof Error ? error.message : String(error)}`;
    }

    // COVER RULE FOR THIS BATCH: related image #1 (when present) is the
    // proposed cover candidate — a batch-specific default, not the general
    // Phase 1 gold-standard-confirmed cover rule (compare-gold.ts), which
    // is untouched. No related image → cover stays null.
    let cover: ApplyPlanCover | null = null;
    const firstImage = parsed.relatedImages.find((image) => image.order === 1);
    if (firstImage) {
      const description = firstImage.description?.trim() || null;
      const { accessibilityReview } = assessImageAccessibility(description, canonicalTitle);
      cover = {
        order: 1,
        url: firstImage.url,
        altCandidate: description,
        accessibilityReviewRequired: accessibilityReview === "review-required",
      };
      // Only a truly ABSENT description blocks — a present-but-flagged one
      // (generic "Divulgação", duplicate-of-title, too short) is still a
      // usable, source-derived alt candidate; it just also carries
      // accessibilityReviewRequired:true so accessibility confirmation
      // stays unconfirmed at apply time (never auto-approved).
      if (!description && status === "READY") {
        status = "BLOCKED";
        blockedReason =
          "Selected cover image (order #1) has no usable source description for alt text — requires an explicit reviewed alt override (cover.altOverride) added to the private plan before apply.";
      }
    }

    items.push({
      sequence: message.sequence,
      title: canonicalTitle,
      template: parsed.template,
      contentId,
      documentFingerprint,
      documentBlockCount,
      relatedImageCount: parsed.relatedImages.length,
      cover,
      status,
      blockedReason,
    });
  }

  return {
    schemaVersion: 1,
    generatedAt: now,
    sourceSha256,
    batchFacts,
    expectedSequences: candidates.map((message) => message.sequence),
    sequence1: { title: sequence1Title, expectedContentId },
    items,
  };
}

/** Canonical SHA-256 of the exact plan content — the approval-gate hash a
 * human reviews and passes to `apply --confirm`. Uses the same canonical
 * JSON encoding contentFingerprint() builds on (sorted keys, meaningful
 * array order) so the hash is stable regardless of property insertion
 * order or JSON.stringify whitespace. */
export function planSha256(plan: ApplyPlan): string {
  return createHash("sha256").update(canonicalContentJson(plan), "utf8").digest("hex");
}
