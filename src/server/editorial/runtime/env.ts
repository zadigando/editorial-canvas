import type { D1Database } from "../db/d1-types.ts";
import type { R2Bucket } from "../db/r2-types.ts";

/**
 * The one binding this app expects from the Cloudflare Worker env, named
 * consistently across local dev, tests and any future production
 * deployment. Extend this type here — never let a Cloudflare-shaped env
 * object spread through application code; see runtime/index.ts.
 */
export type MMCloudflareEnv = {
  EDITORIAL_DB: D1Database;
};

const EDITORIAL_DB_BINDING_NAME = "EDITORIAL_DB";

/**
 * Thrown by extractEditorialBinding() — never a generic Error — so a
 * caller (or a server-side error boundary) can recognize "editorial
 * persistence isn't wired for this request" specifically, without having
 * to string-match a message. The message itself is safe to log server-side
 * but is not shown to public users (see runtime/index.ts / task's
 * fail-closed requirement).
 */
export class MissingEditorialBindingError extends Error {
  constructor(reason: string) {
    super(`"${EDITORIAL_DB_BINDING_NAME}" binding is not available: ${reason}`);
    this.name = "MissingEditorialBindingError";
  }
}

/**
 * Structural only — deliberately not an `instanceof` check (there is no
 * D1Database class to check against; see db/d1-types.ts's own rationale
 * for staying structural rather than pulling in `@cloudflare/workers-types`).
 * Checks exactly the methods this codebase's persistence layer actually
 * calls (prepare/batch/exec), so both the real Cloudflare binding and
 * the local D1 emulator satisfy it identically.
 */
function isD1DatabaseShaped(value: unknown): value is D1Database {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate["prepare"] === "function" &&
    typeof candidate["batch"] === "function" &&
    typeof candidate["exec"] === "function"
  );
}

/**
 * Extracts and structurally validates EDITORIAL_DB off an arbitrary
 * Cloudflare env object. This is the ONLY function in the codebase that
 * knows the binding's name or shape — everything else asks for editorial
 * services (runtime/index.ts) instead of reading `env` directly (task's
 * "separate env extraction from business services" requirement).
 *
 * Fails loudly and specifically in every absent/malformed case. Never
 * falls back to an in-memory mock — a missing or malformed binding is
 * always a thrown MissingEditorialBindingError, not a silently-degraded
 * mode.
 */
export function extractEditorialBinding(env: unknown): D1Database {
  if (!env || typeof env !== "object") {
    throw new MissingEditorialBindingError(
      "no Cloudflare env object is available for the current request",
    );
  }
  const binding = (env as Record<string, unknown>)[EDITORIAL_DB_BINDING_NAME];
  if (binding === undefined) {
    throw new MissingEditorialBindingError(
      "not present on the current env (not configured for this environment — see " +
        "src/server/editorial/README.md for local dev and future production setup)",
    );
  }
  if (!isD1DatabaseShaped(binding)) {
    throw new MissingEditorialBindingError(
      "present but does not structurally look like a D1Database (missing prepare/batch/exec)",
    );
  }
  return binding;
}

const EDITORIAL_MEDIA_BINDING_NAME = "EDITORIAL_MEDIA";

/**
 * Sibling to MissingEditorialBindingError for the OPTIONAL EDITORIAL_MEDIA
 * (R2) binding — kept as its own class, not a reuse of the D1 one, so a
 * caller can recognize "the media binding specifically is missing" without
 * string-matching a message that names a different binding entirely.
 */
export class MissingEditorialMediaBindingError extends Error {
  constructor(reason: string) {
    super(`"${EDITORIAL_MEDIA_BINDING_NAME}" binding is not available: ${reason}`);
    this.name = "MissingEditorialMediaBindingError";
  }
}

function isR2BucketShaped(value: unknown): value is R2Bucket {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate["put"] === "function" &&
    typeof candidate["get"] === "function" &&
    typeof candidate["head"] === "function"
  );
}

/**
 * Deliberately NOT part of MMCloudflareEnv and NOT threaded through
 * getEditorialServices()/createEditorialServices() — R2 must never become a
 * global requirement for editorial services. EDITORIAL_DB-only operations
 * (drafts, publish/withdraw, public text Article reads, everything that
 * existed before Slice 4A) must keep working identically whether or not
 * EDITORIAL_MEDIA is bound. Only Slice 4A's own upload/delivery code
 * (src/server/editorial/admin/media-upload.ts,
 * src/server/editorial/media-delivery.ts) calls this directly, the same way
 * they call extractEditorialBinding() directly for D1 — neither goes
 * through getEditorialServices().
 *
 * Fails loudly and specifically in every absent/malformed case, exactly
 * like extractEditorialBinding() — never falls back to an in-memory mock.
 */
export function extractEditorialMediaBinding(env: unknown): R2Bucket {
  if (!env || typeof env !== "object") {
    throw new MissingEditorialMediaBindingError(
      "no Cloudflare env object is available for the current request",
    );
  }
  const binding = (env as Record<string, unknown>)[EDITORIAL_MEDIA_BINDING_NAME];
  if (binding === undefined) {
    throw new MissingEditorialMediaBindingError(
      "not present on the current env (native media upload/delivery is unavailable until an " +
        "R2 bucket is bound — see src/server/editorial/README.md)",
    );
  }
  if (!isR2BucketShaped(binding)) {
    throw new MissingEditorialMediaBindingError(
      "present but does not structurally look like an R2Bucket (missing put/get/head)",
    );
  }
  return binding;
}
