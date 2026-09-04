import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { InventorySnapshot } from "./contracts.ts";
import { renderInventoryReport } from "./report.ts";

function csvValue(value: unknown): string {
  const text = Array.isArray(value) ? value.join("|") : value === null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function csv<T extends object>(rows: readonly T[], columns: readonly (keyof T)[]): string {
  return [
    columns.join(","),
    ...rows.map((row) => columns.map((column) => csvValue(row[column])).join(",")),
    "",
  ].join("\n");
}

/** Writes derived local artifacts only. Inventory source bodies are not part of InventorySnapshot. */
export async function writeInventoryArtifacts(snapshot: InventorySnapshot, directory: string) {
  const output = resolve(directory);
  await mkdir(output, { recursive: true });
  await Promise.all([
    writeFile(
      resolve(output, "archive-summary.json"),
      JSON.stringify(snapshot.summary, null, 2) + "\n",
    ),
    writeFile(
      resolve(output, "posts.csv"),
      csv(snapshot.posts, [
        "id",
        "publishedAt",
        "modifiedAt",
        "year",
        "slug",
        "title",
        "sourceUrl",
        "pathname",
        "urlStatus",
        "authorId",
        "categoryIds",
        "tagIds",
        "featuredMediaId",
      ]),
    ),
    writeFile(
      resolve(output, "taxonomy.csv"),
      csv(snapshot.taxonomy, ["kind", "id", "name", "slug", "associations", "resolved"]),
    ),
    writeFile(
      resolve(output, "featured-media.csv"),
      csv(snapshot.featuredMedia, [
        "id",
        "postAssociations",
        "resolved",
        "mimeType",
        "width",
        "height",
        "altPresent",
        "captionPresent",
        "sourceUrl",
        "sourceHttps",
      ]),
    ),
    writeFile(
      resolve(output, "body-features.csv"),
      csv(snapshot.bodyFeatures, [
        "postId",
        "elements",
        "paragraphs",
        "headings",
        "lists",
        "blockquotes",
        "tables",
        "images",
        "iframes",
        "embeds",
        "youtubeEmbeds",
        "vimeoEmbeds",
        "recognizedShortcodes",
        "bracketConstructs",
        "inlineStyles",
        "activeMarkup",
        "internalLinks",
        "externalLinks",
        "pageMarkers",
        "gutenbergComments",
        "unusualTags",
        "parserErrors",
        "simpleStructure",
      ]),
    ),
    writeFile(
      resolve(output, "request-log.json"),
      JSON.stringify(snapshot.requests, null, 2) + "\n",
    ),
    writeFile(
      resolve(output, "LEGACY_ARCHIVE_INVENTORY.generated.md"),
      renderInventoryReport(snapshot),
    ),
  ]);
  return output;
}
