import type {
  SourceBundle,
  SourceMessage,
  DryRunItem,
  DryRunStatus,
  ImagePlan,
} from "./contracts.ts";
import { parsePressRelease } from "./parse-pressmanager.ts";
import { buildEditorialDocument } from "./build-document.ts";
import type { MappingState } from "./compare-gold.ts";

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

function assessImagePlan(
  parsedImages: ReturnType<typeof parsePressRelease>["relatedImages"],
  canonicalTitle: string,
  coverRuleConfirmed: boolean,
): ImagePlan {
  const normalizedTitle = normalizeTitleForCompare(canonicalTitle);
  const images = parsedImages.map((image) => {
    const description = image.description?.trim() || null;
    let accessibilityReview: "ok" | "review-required" = "ok";
    let accessibilityReason: string | null = null;
    if (!description) {
      accessibilityReview = "review-required";
      accessibilityReason = "No description captured for this image.";
    } else if (/^divulga[cç][aã]o$/i.test(description)) {
      accessibilityReview = "review-required";
      accessibilityReason = "Description is a generic 'Divulgação' label, not a real description.";
    } else if (normalizeTitleForCompare(description) === normalizedTitle) {
      accessibilityReview = "review-required";
      accessibilityReason =
        "Description is identical to the Release title — not a genuine per-photo description.";
    } else if (description.length < 15) {
      accessibilityReview = "review-required";
      accessibilityReason = "Description is too short/incomplete to serve as alt text.";
    }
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
    coverCandidateOrder: images.length ? 1 : null,
    coverDecisionBasis: !images.length
      ? "none"
      : coverRuleConfirmed
        ? "gold-standard-confirmed"
        : "unconfirmed-heuristic",
    additionalImagePolicy:
      images.length > 1
        ? coverRuleConfirmed
          ? "Additional related images beyond the confirmed cover are not otherwise used by Phase 1 — future handling still requires review."
          : "REVIEW REQUIRED — additional related images beyond the proposed cover have no confirmed treatment (cover selection itself is not gold-standard confirmed)."
        : "n/a — single image only.",
  };
}

export async function buildDryRunItem(
  message: SourceMessage,
  findExisting: DuplicateLookup,
  mappingState: MappingState,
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
  const contactPolicy = parsed.pressContactLines.length
    ? `Heuristic: ${parsed.pressContactLines.length} press-contact line(s) excluded from body (unconfirmed against gold standard — no CMS snapshot supplied, or mapping not yet confirmed).`
    : "No press-contact section detected.";

  const organizationTaxonomyDecision =
    "Left empty for future manual/derived association — no Organization/taxonomy creation or inference performed in Phase 1.";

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
      // READY requires ALL of: a confirmed gold-standard mapping, a
      // completed (clean) duplicate check, no blocking parser/document
      // error, and no outstanding per-image editorial/accessibility review
      // — never fabricated from a subset of these.
      status =
        mappingState === "GOLD_CONFIRMED" && !anyImageNeedsReview ? "READY" : "REVIEW_REQUIRED";
    }
  }
  if (errors.length && status !== "BLOCKED") status = "BLOCKED";

  return {
    sequence: message.sequence,
    gmailMessageId: message.gmailMessageId,
    subject: message.subject,
    status,
    canonicalTitle,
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
  mappingState: MappingState = "GOLD_BLOCKED",
  coverRuleConfirmed = false,
): Promise<DryRunItem[]> {
  const items: DryRunItem[] = [];
  for (const message of bundle.messages)
    items.push(await buildDryRunItem(message, findExisting, mappingState, coverRuleConfirmed));
  return items;
}
