import type {
  SourceBundle,
  SourceMessage,
  DryRunItem,
  DryRunStatus,
  ImagePlan,
} from "./contracts.ts";
import { parsePressRelease } from "./parse-pressmanager.ts";
import { buildEditorialDocument } from "./build-document.ts";

/** Returns the existing release match if any, or the literal string
 * "unavailable" when the lookup mechanism (real D1 access) cannot run in
 * this environment — kept distinct from "checked, found none" so a BLOCKED
 * status is never silently reported as a confirmed zero-duplicate READY. */
export type DuplicateLookup = (
  canonicalTitle: string,
) => Promise<{ contentId: string; title: string } | null | "unavailable">;

export const unavailableDuplicateLookup: DuplicateLookup = async () => "unavailable";

const normalizeTitleForCompare = (title: string) =>
  title.trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");

function assessImagePlan(
  parsedImages: ReturnType<typeof parsePressRelease>["relatedImages"],
): ImagePlan {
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
    coverDecisionBasis: "unconfirmed-heuristic",
    additionalImagePolicy:
      images.length > 1
        ? "REVIEW REQUIRED — additional related images beyond the proposed cover have no confirmed treatment (no gold-standard comparison performed in this run)."
        : "n/a — single image only.",
  };
}

/** A description-equals-title image description is itself a strong signal
 * this Release's images carry no real per-photo description at all — used
 * only to enrich the "images" structural note, not to change accessibility
 * status (already handled per-image above). */
function describesTitleDuplication(
  parsedImages: ReturnType<typeof parsePressRelease>["relatedImages"],
  canonicalTitle: string,
): boolean {
  const normalizedTitle = normalizeTitleForCompare(canonicalTitle);
  return (
    parsedImages.length > 0 &&
    parsedImages.every(
      (image) =>
        image.description && normalizeTitleForCompare(image.description) === normalizedTitle,
    )
  );
}

export async function buildDryRunItem(
  message: SourceMessage,
  findExisting: DuplicateLookup,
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

  const images = assessImagePlan(parsed.relatedImages);
  if (describesTitleDuplication(parsed.relatedImages, canonicalTitle))
    warnings.push(
      "Every related image's description is identical to the Release title (no genuine per-photo description exists in the source) — accessibility review required for all images.",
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
    ? `Heuristic: "${parsed.companyBoilerplate.map((section) => section.heading).join(", ")}" excluded from body (unconfirmed against gold standard — no D1 access in this run).`
    : "No company boilerplate ('Sobre ...') section detected.";
  const contactPolicy = parsed.pressContactLines.length
    ? `Heuristic: ${parsed.pressContactLines.length} press-contact line(s) excluded from body (unconfirmed against gold standard — no D1 access in this run).`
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
          "Duplicate detection requires read-only D1 access, which is unavailable in this run.",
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
      status = "REVIEW_REQUIRED";
      duplicateFinding = {
        checked: true,
        reason: "No existing Release found with this exact title.",
        matches: [],
      };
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
): Promise<DryRunItem[]> {
  const items: DryRunItem[] = [];
  for (const message of bundle.messages) items.push(await buildDryRunItem(message, findExisting));
  return items;
}
