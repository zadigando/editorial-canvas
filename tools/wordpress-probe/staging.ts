import { createHash } from "node:crypto";
import { postSchema, type Diagnostic, type SampleEntry, type StagedPost } from "./contracts.ts";
import { normalizeSourceSite } from "./read-client.ts";

/** Stable JSON key ordering; arrays retain source order. No extraction clock in fingerprints. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value !== null && typeof value === "object")
    return `{${Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "null";
}
export const fingerprint = (value: unknown): string =>
  createHash("sha256").update(stableJson(value)).digest("hex");
export const sourceKey = (site: string, id: number): string =>
  `${normalizeSourceSite(site)}|post|${id}`;
export function diagnostic(
  sample: SampleEntry,
  code: Diagnostic["code"],
  field: string,
  message: string,
  severity: Diagnostic["severity"] = "warning",
): Diagnostic {
  return { code, postId: sample.id, sourceUrl: sample.url, field, message, severity };
}
export function stagePost(
  input: unknown,
  site: string,
  extractedAt: string,
  sample: SampleEntry,
): { stage: StagedPost | null; diagnostics: Diagnostic[] } {
  const parsed = postSchema.safeParse(input);
  if (!parsed.success)
    return {
      stage: null,
      diagnostics: parsed.error.issues.map((issue) =>
        diagnostic(sample, "SOURCE_SHAPE", issue.path.join("."), issue.message, "error"),
      ),
    };
  if (parsed.data.id !== sample.id)
    return {
      stage: null,
      diagnostics: [
        diagnostic(
          sample,
          "SOURCE_SHAPE",
          "id",
          "Response ID differs from requested source identity",
          "error",
        ),
      ],
    };
  return {
    stage: {
      sourceSystem: "wordpress",
      sourceSite: normalizeSourceSite(site),
      sourceType: "post",
      sourceKey: sourceKey(site, sample.id),
      extractedAt,
      responseHash: fingerprint(input),
      raw: parsed.data,
    },
    diagnostics: [],
  };
}
