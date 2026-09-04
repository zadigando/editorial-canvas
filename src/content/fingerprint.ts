import type { Article } from "./domain/archive.ts";

/** JSON-only canonical encoding; object keys sorted, array order meaningful. */
export function canonicalContentJson(value: unknown): string {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalContentJson).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonicalContentJson(v)}`)
      .join(",")}}`;
  throw new Error("Expected validated JSON content");
}
/** Standard deterministic Web Crypto digest; no imports from platform/server or migration tooling. */
export async function contentFingerprint(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalContentJson(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
/** Approval/availability are lifecycle, and extraction time is operational, not editable content. */
export function articleMetadataFingerprint(article: Article): Promise<string> {
  const { extractedAt: ignored, ...provenance } =
    article.revision.provenance.system === "native"
      ? { ...article.revision.provenance, extractedAt: undefined }
      : article.revision.provenance;
  return contentFingerprint({
    ...article,
    revision: { identity: article.revision.identity, provenance },
  });
}
