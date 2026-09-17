import { createHash } from "node:crypto";

/**
 * Deterministic Release contentId scheme for the one-off import — NEVER a
 * random UUID (unlike admin/operations.ts's interactive `create`, which
 * mints crypto.randomUUID() on every call). Determinism is the whole
 * idempotency mechanism: re-running the importer for the same source
 * message always derives the same contentId, so createArticleDraft's own
 * "already exists" guard (article-drafts.ts) naturally refuses a duplicate
 * create rather than silently minting a second draft for the same Release.
 *
 * Deliberately hashes the Gmail message ID rather than embedding it
 * verbatim: the raw ID never needs to appear in CMS-facing content, and a
 * SHA-256 hex digest is exactly the shape opaqueIdSchema already accepts
 * (src/content/validation/revision.ts: /^[A-Za-z0-9][A-Za-z0-9._:-]*$/) —
 * colons/hyphens are fine, so "release-import:<64-hex>" validates with no
 * schema change needed.
 */
export const RELEASE_IMPORT_CONTENT_ID_PREFIX = "release-import:";

export function hashGmailMessageId(gmailMessageId: string): string {
  return createHash("sha256").update(gmailMessageId, "utf8").digest("hex");
}

export function deterministicContentId(gmailMessageId: string): string {
  return `${RELEASE_IMPORT_CONTENT_ID_PREFIX}${hashGmailMessageId(gmailMessageId)}`;
}

export function isReleaseImportContentId(value: string): boolean {
  return (
    value.startsWith(RELEASE_IMPORT_CONTENT_ID_PREFIX) &&
    /^[0-9a-f]{64}$/.test(value.slice(RELEASE_IMPORT_CONTENT_ID_PREFIX.length))
  );
}
