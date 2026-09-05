import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { BodyFeatureRow, InventorySummary } from "../wordpress-inventory/contracts.ts";
import type { FeasibilityInventoryPostRow } from "./contracts.ts";

/**
 * Minimal RFC4180-style CSV parser matching the exact writer convention in
 * tools/wordpress-inventory/output.ts: comma-separated, `"`-quoted (with `""`
 * escaping) whenever a value contains a comma/quote/CR/LF, one header row.
 * Returns raw string cells; callers coerce per-column.
 */
export function parseInventoryCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  const pushCell = () => {
    row.push(cell);
    cell = "";
  };
  const pushRow = () => {
    pushCell();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (inQuotes) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      pushCell();
    } else if (char === "\r") {
      // ignore; \n follows
    } else if (char === "\n") {
      pushRow();
    } else {
      cell += char;
    }
  }
  if (cell.length > 0 || row.length > 0) pushRow();
  const [header, ...body] = rows.filter((r) => !(r.length === 1 && r[0] === ""));
  if (!header) return [];
  return body.map((cells) =>
    Object.fromEntries(header.map((name, index) => [name, cells[index] ?? ""])),
  );
}

function csvArray(value: string): string[] {
  return value === "" ? [] : value.split("|");
}

function csvNullableNumber(value: string): number | null {
  return value === "" ? null : Number(value);
}

export type FeasibilityInventoryInputs = {
  snapshotId: string;
  posts: FeasibilityInventoryPostRow[];
  bodyFeatures: BodyFeatureRow[];
};

/**
 * Reads back Slice 12's ignored generated artifacts (never re-runs the live
 * inventory). Throws with an instructive message if any required file is
 * missing — callers should tell the user to run `npm run content:inventory`.
 */
export async function loadFeasibilityInputs(
  directory: string,
): Promise<FeasibilityInventoryInputs> {
  const dir = resolve(directory);
  let summaryText: string;
  let postsText: string;
  let bodyFeaturesText: string;
  try {
    [summaryText, postsText, bodyFeaturesText] = await Promise.all([
      readFile(resolve(dir, "archive-summary.json"), "utf8"),
      readFile(resolve(dir, "posts.csv"), "utf8"),
      readFile(resolve(dir, "body-features.csv"), "utf8"),
    ]);
  } catch {
    throw new Error(
      `Approved local inventory artifacts not found under ${dir}. Run "npm run content:inventory" first.`,
    );
  }
  const summary = JSON.parse(summaryText) as InventorySummary;
  if (typeof summary.snapshotId !== "string" || !summary.snapshotId)
    throw new Error(`${dir}/archive-summary.json is missing a snapshotId`);

  const posts: FeasibilityInventoryPostRow[] = parseInventoryCsv(postsText).map((cells) => ({
    id: Number(cells["id"]),
    slug: cells["slug"] ?? "",
    publishedAt: cells["publishedAt"] ?? "",
    modifiedAt: cells["modifiedAt"] ?? "",
    year: Number(cells["year"]),
    sourceUrl: cells["sourceUrl"] ?? "",
    featuredMediaId: csvNullableNumber(cells["featuredMediaId"] ?? ""),
  }));

  const bodyFeatures: BodyFeatureRow[] = parseInventoryCsv(bodyFeaturesText).map((cells) => ({
    postId: Number(cells["postId"]),
    elements: Number(cells["elements"]),
    paragraphs: Number(cells["paragraphs"]),
    headings: Number(cells["headings"]),
    lists: Number(cells["lists"]),
    blockquotes: Number(cells["blockquotes"]),
    tables: Number(cells["tables"]),
    images: Number(cells["images"]),
    iframes: Number(cells["iframes"]),
    embeds: Number(cells["embeds"]),
    youtubeEmbeds: Number(cells["youtubeEmbeds"]),
    vimeoEmbeds: Number(cells["vimeoEmbeds"]),
    recognizedShortcodes: Number(cells["recognizedShortcodes"]),
    bracketConstructs: Number(cells["bracketConstructs"]),
    inlineStyles: Number(cells["inlineStyles"]),
    activeMarkup: Number(cells["activeMarkup"]),
    internalLinks: Number(cells["internalLinks"]),
    externalLinks: Number(cells["externalLinks"]),
    pageMarkers: Number(cells["pageMarkers"]),
    gutenbergComments: Number(cells["gutenbergComments"]),
    unusualTags: csvArray(cells["unusualTags"] ?? ""),
    parserErrors: csvArray(cells["parserErrors"] ?? ""),
    simpleStructure: cells["simpleStructure"] === "true",
  }));

  return { snapshotId: summary.snapshotId, posts, bodyFeatures };
}
