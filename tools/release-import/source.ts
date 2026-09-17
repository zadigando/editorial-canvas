import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { sourceBundleSchema, type SourceBundle } from "./contracts.ts";

export class SourceBundleError extends Error {}

/** Only host allowed as a PressManager related-image candidate — see the
 * task's explicit "Related image URL rule": Google Drive/Instagram/YouTube/
 * Spotify/ordinary web links/mailto/tel/unsubscribe links never qualify. */
export const PRESSMANAGER_IMAGE_HOST = "imagens.pressmanager.net";

export function pressManagerImageUrls(body: string): string[] {
  const urls: string[] = [];
  // Matches a bare https URL up to the first whitespace/markdown-delimiter —
  // deliberately does not require "?download" query shape by name so a real
  // PressManager URL with reordered query params still matches; host+path
  // below is what actually decides eligibility, not this regex alone.
  const candidates = body.match(/https:\/\/[^\s)\]"'<>]+/g) ?? [];
  for (const candidate of candidates) {
    let url: URL;
    try {
      url = new URL(candidate);
    } catch {
      continue;
    }
    if (url.hostname !== PRESSMANAGER_IMAGE_HOST) continue;
    if (url.pathname !== "/download") continue;
    if (!url.searchParams.has("foto_id")) continue;
    urls.push(candidate);
  }
  return urls;
}

/** Any https URL whose host looks image-hosting-shaped but isn't the
 * allowlisted PressManager host — reported, never silently treated as a
 * related image (per the task's explicit "unexpected image hosts must be
 * reported" rule). Deliberately narrow: only flags hosts that appear next to
 * an "Imagens relacionadas"/"baixar em alta resolução" marker in the body,
 * not every stray link (press contacts' own web links are legitimate and
 * must not be flagged as suspicious image hosts). */
export function suspiciousImageHostWarnings(body: string): string[] {
  const warnings: string[] = [];
  const lines = body.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!/baixar em alta resolu[cç][aã]o/i.test(line)) continue;
    const match = /\]\((https?:\/\/[^)\s]+)\)/.exec(line);
    if (!match) continue;
    let url: URL;
    try {
      url = new URL(match[1]!);
    } catch {
      continue;
    }
    if (url.hostname !== PRESSMANAGER_IMAGE_HOST)
      warnings.push(`Unexpected image host near "baixar em alta resolução": ${url.hostname}`);
  }
  return warnings;
}

export type BundleIntegrityFacts = {
  schemaVersion: number;
  messageCount: number;
  sequencesValid: boolean;
  uniqueGmailIds: boolean;
  uniqueSubjects: boolean;
  goldStandardCount: number;
  goldStandardSequence: number | null;
  allBodiesNonEmpty: boolean;
  totalRelatedImages: number;
  multiImageReleaseCount: number;
  perSequenceImageCounts: Record<number, number>;
};

/**
 * Loads and validates the bundle from an EXPLICIT local path — never a
 * hardcoded default, never a Gmail/network fetch. Throws SourceBundleError
 * with a specific, actionable reason on any integrity failure; callers
 * (cli.ts) are expected to stop rather than proceed on a caught error.
 */
export function loadSourceBundle(path: string): {
  bundle: SourceBundle;
  sha256: string;
  facts: BundleIntegrityFacts;
} {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (cause) {
    throw new SourceBundleError(`Cannot read source bundle at ${path}: ${String(cause)}`);
  }
  const sha256 = createHash("sha256").update(raw).digest("hex");
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch (cause) {
    throw new SourceBundleError(`Source bundle at ${path} is not valid JSON: ${String(cause)}`);
  }
  const result = sourceBundleSchema.safeParse(parsedJson);
  if (!result.success)
    throw new SourceBundleError(
      `Source bundle failed schema validation: ${result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
    );
  const bundle = result.data;

  const sequences = bundle.messages.map((m) => m.sequence);
  const sortedUnique = [...new Set(sequences)].sort((a, b) => a - b);
  const sequencesValid =
    sortedUnique.length === bundle.messages.length &&
    sortedUnique.every((value, index) => value === index + 1);

  const gmailIds = bundle.messages.map((m) => m.gmailMessageId);
  const uniqueGmailIds = new Set(gmailIds).size === gmailIds.length;

  const subjects = bundle.messages.map((m) => m.subject);
  const uniqueSubjects = new Set(subjects).size === subjects.length;

  const goldItems = bundle.messages.filter((m) => m.goldStandardExisting === true);
  const allBodiesNonEmpty = bundle.messages.every((m) => m.body.trim().length > 0);

  const perSequenceImageCounts: Record<number, number> = {};
  let totalRelatedImages = 0;
  let multiImageReleaseCount = 0;
  for (const message of bundle.messages) {
    const count = pressManagerImageUrls(message.body).length;
    perSequenceImageCounts[message.sequence] = count;
    totalRelatedImages += count;
    if (count > 1) multiImageReleaseCount++;
  }

  const facts: BundleIntegrityFacts = {
    schemaVersion: bundle.schemaVersion,
    messageCount: bundle.messages.length,
    sequencesValid,
    uniqueGmailIds,
    uniqueSubjects,
    goldStandardCount: goldItems.length,
    goldStandardSequence: goldItems.length === 1 ? (goldItems[0]?.sequence ?? null) : null,
    allBodiesNonEmpty,
    totalRelatedImages,
    multiImageReleaseCount,
    perSequenceImageCounts,
  };

  if (!sequencesValid)
    throw new SourceBundleError("Bundle sequences are not exactly 1..N with no gaps/duplicates");
  if (!uniqueGmailIds) throw new SourceBundleError("Bundle contains duplicate Gmail message IDs");
  if (!uniqueSubjects) throw new SourceBundleError("Bundle contains duplicate subjects");
  if (facts.goldStandardCount !== 1)
    throw new SourceBundleError(
      `Expected exactly one goldStandardExisting item, found ${facts.goldStandardCount}`,
    );
  if (facts.goldStandardSequence !== 1)
    throw new SourceBundleError(
      `Expected the gold-standard item at sequence 1, found sequence ${facts.goldStandardSequence}`,
    );
  if (!allBodiesNonEmpty) throw new SourceBundleError("Bundle contains a message with empty body");

  return { bundle, sha256, facts };
}
