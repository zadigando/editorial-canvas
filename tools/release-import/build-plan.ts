import type {
  SourceBundle,
  SourceMessage,
  DryRunItem,
  DryRunStatus,
  ImagePlan,
} from "./contracts.ts";
import { parsePressRelease } from "./parse-pressmanager.ts";
import { buildEditorialDocument } from "./build-document.ts";
import type { TemplateMappingStates } from "./compare-gold.ts";
import type { SourceTemplate } from "./parse-pressmanager.ts";

/** Default used when no template-aware mapping state is supplied at all
 * (e.g. no CMS snapshot) — mirrors the old single-GOLD_BLOCKED default for
 * zf-wire, while imprensa-wire/bare are always UNVALIDATED_TEMPLATE
 * regardless of whether a snapshot is supplied (see FIX 6). */
export const UNMAPPED_TEMPLATE_STATES: TemplateMappingStates = {
  "zf-wire": "GOLD_BLOCKED",
  "imprensa-wire": "UNVALIDATED_TEMPLATE",
  bare: "UNVALIDATED_TEMPLATE",
};

/** Returns the existing release match if any, or the literal string
 * "unavailable" when the lookup mechanism (a real CMS snapshot) was not
 * supplied — kept distinct from "checked, found none" so a BLOCKED status
 * is never silently reported as a confirmed zero-duplicate READY. */
export type DuplicateLookup = (
  canonicalTitle: string,
) => Promise<{ contentId: string; title: string } | null | "unavailable">;

export const unavailableDuplicateLookup: DuplicateLookup = async () => "unavailable";

export const normalizeTitleForCompare = (title: string) =>
  title.trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");

/**
 * Pure per-image accessibility heuristic, shared between the Phase 1
 * dry-run image plan (below) and Phase 2's apply-plan cover-candidate
 * assessment (prepare.ts) — extracted so the two never drift apart. A null
 * `description` is a DIFFERENT, stronger signal than a present-but-flagged
 * one (generic/duplicate/too-short) — see prepare.ts's cover-blocking rule,
 * which treats only the former as "no usable alt at all".
 */
export function assessImageAccessibility(
  description: string | null,
  canonicalTitle: string,
): { accessibilityReview: "ok" | "review-required"; accessibilityReason: string | null } {
  const normalizedTitle = normalizeTitleForCompare(canonicalTitle);
  if (!description)
    return {
      accessibilityReview: "review-required",
      accessibilityReason: "No description captured for this image.",
    };
  if (/^divulga[cç][aã]o$/i.test(description))
    return {
      accessibilityReview: "review-required",
      accessibilityReason: "Description is a generic 'Divulgação' label, not a real description.",
    };
  if (normalizeTitleForCompare(description) === normalizedTitle)
    return {
      accessibilityReview: "review-required",
      accessibilityReason:
        "Description is identical to the Release title — not a genuine per-photo description.",
    };
  if (description.length < 15)
    return {
      accessibilityReview: "review-required",
      accessibilityReason: "Description is too short/incomplete to serve as alt text.",
    };
  return { accessibilityReview: "ok", accessibilityReason: null };
}

function assessImagePlan(
  parsedImages: ReturnType<typeof parsePressRelease>["relatedImages"],
  canonicalTitle: string,
  coverRuleConfirmed: boolean,
): ImagePlan {
  const images = parsedImages.map((image) => {
    const description = image.description?.trim() || null;
    const { accessibilityReview, accessibilityReason } = assessImageAccessibility(
      description,
      canonicalTitle,
    );
    return {
      order: image.order,
      url: image.url,
      description,
      credit: image.credit?.trim() || null,
      accessibilityReview,
      accessibilityReason,
    };
  });
  return {
    totalCount: images.length,
    images,
    // FIX 7: the gold standard has NO cover, so "image #1 = cover" is
    // unproven — unlike Phase 1.1's coverDecisionBasis label alone, no
    // concrete candidate order is ever set unless the rule is actually
    // gold-standard confirmed (evaluateCoverEvidence in compare-gold.ts).
    coverCandidateOrder: images.length && coverRuleConfirmed ? 1 : null,
    coverDecisionBasis: !images.length
      ? "none"
      : coverRuleConfirmed
        ? "gold-standard-confirmed"
        : "unconfirmed-heuristic",
    additionalImagePolicy:
      images.length > 1
        ? coverRuleConfirmed
          ? "Additional related images beyond the confirmed cover are not otherwise used by Phase 1 — future handling still requires review."
          : "REVIEW REQUIRED — no confirmed cover-selection rule exists for this batch; every related image (including #1) requires manual review before any could be used as cover."
        : "n/a — single image only.",
  };
}

export async function buildDryRunItem(
  message: SourceMessage,
  findExisting: DuplicateLookup,
  templateMappingStates: TemplateMappingStates,
  coverRuleConfirmed: boolean,
): Promise<DryRunItem> {
  const canonicalTitle = message.subject.trim();
  const parsed = parsePressRelease(message.body, canonicalTitle);
  const warnings = [...parsed.warnings];
  const errors: string[] = [];

  let document;
  try {
    document = buildEditorialDocument(parsed.bodyBlocks, warnings);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }

  const images = assessImagePlan(parsed.relatedImages, canonicalTitle, coverRuleConfirmed);
  const anyImageNeedsReview = images.images.some(
    (image) => image.accessibilityReview === "review-required",
  );
  if (anyImageNeedsReview)
    warnings.push(
      "At least one related image needs accessibility review (see per-image accessibilityReason) before it could ever be used as alt text.",
    );

  const structuralNotes: string[] = [];
  if (parsed.preambleTokensFound.length)
    structuralNotes.push(`Wire preamble stripped: ${parsed.preambleTokensFound.join(" / ")}.`);
  if (parsed.dateLineFound)
    structuralNotes.push(`Source date line stripped: ${parsed.dateLineFound}.`);
  structuralNotes.push(
    parsed.titleEchoRemoved
      ? "Body's repeated title line stripped (already the canonical Release title)."
      : "No exact title echo found at the expected position — nothing stripped, see warnings.",
  );
  const bulletBlock = parsed.bodyBlocks.find((block) => block.kind === "bullet-list");
  structuralNotes.push(
    bulletBlock && bulletBlock.kind === "bullet-list"
      ? `${bulletBlock.items.length} introductory/deck bullet(s) preserved as an unordered list.`
      : "No introductory/deck bullet list detected.",
  );
  const headingCount = parsed.bodyBlocks.filter((block) => block.kind === "heading").length;
  if (headingCount)
    structuralNotes.push(`${headingCount} section heading(s) detected in body prose.`);

  const boilerplatePolicy = parsed.companyBoilerplate.length
    ? `Heuristic: "${parsed.companyBoilerplate.map((section) => section.heading).join(", ")}" excluded from body (unconfirmed against gold standard — no CMS snapshot supplied, or mapping not yet confirmed).`
    : "No company boilerplate ('Sobre ...') section detected.";
  // FIX 1: contacts are retained body CONTENT, never excluded — this policy
  // string now describes the formatting applied, not an exclusion.
  const contactRowCounts = parsed.pressContactRows.reduce(
    (counts, row) => ({ ...counts, [row.kind]: counts[row.kind] + 1 }),
    { marker: 0, company: 0, person: 0, phone: 0 },
  );
  const contactPolicy = parsed.pressContactRows.length
    ? `${parsed.pressContactRows.length} press-contact row(s) preserved in the body (${contactRowCounts.marker} marker, ${contactRowCounts.company} company label, ${contactRowCounts.person} person/email, ${contactRowCounts.phone} phone) — marker/company rows bold, person rows keep plain text with any bare email linked as mailto:, phone rows kept as plain unlinked text.`
    : "No press-contact section detected.";

  const organizationTaxonomyDecision =
    "Left empty for future manual/derived association — no Organization/taxonomy creation or inference performed in Phase 1.";

  const template: SourceTemplate = parsed.template;
  const templateMappingState = templateMappingStates[template];

  let status: DryRunStatus;
  let duplicateFinding: DryRunItem["duplicateFinding"];
  if (message.goldStandardExisting) {
    status = "GOLD_EXISTING";
    duplicateFinding = {
      checked: true,
      reason:
        "Source-flagged as already manually entered in the client-review CMS — not queued for creation.",
      matches: [canonicalTitle],
    };
  } else {
    const existing = await findExisting(canonicalTitle);
    if (existing === "unavailable") {
      status = "BLOCKED";
      duplicateFinding = {
        checked: false,
        reason:
          "Duplicate detection requires a CMS snapshot (see --cms-snapshot), which was not supplied.",
        matches: [],
      };
    } else if (existing) {
      status = "DUPLICATE";
      duplicateFinding = {
        checked: true,
        reason: "An existing Release with this exact title already exists in the CMS.",
        matches: [existing.contentId],
      };
    } else {
      duplicateFinding = {
        checked: true,
        reason: "No existing Release found with this exact title.",
        matches: [],
      };
      // READY requires ALL of: THIS ITEM'S OWN TEMPLATE having a confirmed
      // gold-standard mapping (FIX 6 — an imprensa-wire/bare candidate can
      // never become READY merely because the unrelated zf-wire template
      // was confirmed), a completed (clean) duplicate check, no blocking
      // parser/document error, and no outstanding per-image editorial/
      // accessibility review — never fabricated from a subset of these.
      status =
        templateMappingState === "GOLD_CONFIRMED" && !anyImageNeedsReview
          ? "READY"
          : "REVIEW_REQUIRED";
    }
  }
  if (errors.length && status !== "BLOCKED") status = "BLOCKED";

  return {
    sequence: message.sequence,
    gmailMessageId: message.gmailMessageId,
    subject: message.subject,
    status,
    canonicalTitle,
    template,
    templateMappingState,
    summaryDecision: { summary: "", basis: "locked-empty-no-source-summary" },
    documentBlockCount: document?.blocks.length ?? 0,
    structuralNotes,
    boilerplatePolicy,
    contactPolicy,
    images,
    organizationTaxonomyDecision,
    duplicateFinding,
    warnings,
    errors,
  };
}

export async function buildDryRunItems(
  bundle: SourceBundle,
  findExisting: DuplicateLookup = unavailableDuplicateLookup,
  templateMappingStates: TemplateMappingStates = UNMAPPED_TEMPLATE_STATES,
  coverRuleConfirmed = false,
): Promise<DryRunItem[]> {
  const items: DryRunItem[] = [];
  for (const message of bundle.messages)
    items.push(
      await buildDryRunItem(message, findExisting, templateMappingStates, coverRuleConfirmed),
    );
  return items;
}
