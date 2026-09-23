/**
 * MM EDITORIAL — TEMPORARY ONE-SHOT ORGANIZATION IMPORT WORKER (PHASE 2A).
 *
 * Deployed ONLY as `mm-editorial-organization-import-once` (see
 * wrangler.jsonc) — a SEPARATE, disposable Worker, never the real
 * `mm-editorial` application Worker. It exists solely to give core.ts
 * native production D1/R2 bindings, following the same bridge pattern as
 * tools/release-import/one-shot/worker.ts.
 *
 * Routes: /preflight (read-only), /apply-one (one manifest operation),
 * /postflight (read-only). There is NO publication route and no code path
 * that publishes — Phase 2A creates and verifies drafts only.
 *
 * Gate order, all before any D1/R2 access:
 *   1. both secrets present and the compiled-in manifest hashes to
 *      ORGANIZATION_IMPORT_MANIFEST_SHA;
 *   2. exact bearer token;
 *   3. bounded body read + JSON parse;
 *   4. request manifestSha256 equals the pinned manifest SHA;
 *   5. (apply-one) explicit logo rights/accessibility confirmation equals
 *      the same SHA, and a well-formed operation.
 *
 * PRIVACY/LOGGING: nothing here logs request bodies, logo bytes, tokens or
 * secrets. Do not add console.log of any request or response body.
 */
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";
import type { R2Bucket } from "../../src/server/editorial/db/r2-types.ts";
import { readBoundedBody, BodyTooLargeError } from "../../src/server/editorial/media/body-limit.ts";
import { applyCreate, applyFptUpdate, runPostflight, runPreflight } from "./core.ts";
import { computeManifestSha256, findCreateRow } from "./manifest.ts";
import {
  MAX_REQUEST_BYTES,
  ROUTES,
  decodeLogoBase64,
  type ApplyOneRequestBody,
  type BaselineSnapshotItem,
  type LedgerEntry,
  type Route,
} from "./protocol.ts";

export interface Env {
  EDITORIAL_DB: D1Database;
  EDITORIAL_MEDIA: R2Bucket;
  /** One-time bearer token — a Worker secret, never tracked. */
  ORGANIZATION_IMPORT_TOKEN?: string;
  /** The one approved canonical manifest SHA-256 this Worker will accept. */
  ORGANIZATION_IMPORT_MANIFEST_SHA?: string;
}

const NO_STORE_HEADERS = Object.freeze({
  "content-type": "application/json",
  "cache-control": "private, no-store",
} as const);

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: NO_STORE_HEADERS });
}

const fail = (reason: string, status: number, blockers?: string[]) =>
  jsonResponse({ ok: false, reason, ...(blockers ? { blockers } : {}) }, status);

/** Same exact-match bearer comparison as the release-import one-shot
 * Worker. Runs before the body is read. */
async function authorize(request: Request, env: Env): Promise<Response | null> {
  if (!env.ORGANIZATION_IMPORT_TOKEN || !env.ORGANIZATION_IMPORT_MANIFEST_SHA)
    return fail(
      "Worker is missing a required secret (ORGANIZATION_IMPORT_TOKEN/ORGANIZATION_IMPORT_MANIFEST_SHA) — refusing to proceed.",
      500,
    );
  if (!env.EDITORIAL_DB || !env.EDITORIAL_MEDIA)
    return fail("Worker is missing its EDITORIAL_DB/EDITORIAL_MEDIA binding.", 500);
  if ((await computeManifestSha256()) !== env.ORGANIZATION_IMPORT_MANIFEST_SHA)
    return fail(
      "This Worker's compiled manifest does not hash to ORGANIZATION_IMPORT_MANIFEST_SHA — refusing to proceed.",
      500,
    );
  const provided = request.headers.get("authorization") ?? "";
  if (provided !== `Bearer ${env.ORGANIZATION_IMPORT_TOKEN}`) return fail("Unauthorized.", 401);
  return null;
}

async function readJson(
  request: Request,
): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const declared = request.headers.get("content-length");
  if (declared !== null && !(Number(declared) <= MAX_REQUEST_BYTES))
    return { ok: false, response: fail("Request body too large.", 413) };
  let bytes: Uint8Array;
  try {
    bytes = await readBoundedBody(request, MAX_REQUEST_BYTES);
  } catch (error) {
    return {
      ok: false,
      response:
        error instanceof BodyTooLargeError
          ? fail("Request body too large.", 413)
          : fail("Unreadable request body.", 400),
    };
  }
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!value || typeof value !== "object" || Array.isArray(value))
      return { ok: false, response: fail("Request body must be a JSON object.", 400) };
    return { ok: true, value };
  } catch {
    return { ok: false, response: fail("Invalid JSON body.", 400) };
  }
}

function isBaselineList(value: unknown): value is BaselineSnapshotItem[] {
  return (
    Array.isArray(value) &&
    value.every((item) => item && typeof item === "object" && typeof item.name === "string")
  );
}

function isLedgerList(value: unknown): value is LedgerEntry[] {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        item &&
        typeof item === "object" &&
        typeof item.sourceBrandId === "string" &&
        typeof item.contentId === "string",
    )
  );
}

async function handleApplyOne(env: Env, body: Record<string, unknown>, manifestSha: string) {
  const candidate = body as Partial<ApplyOneRequestBody>;
  if (candidate.confirmLogoRightsSha256 !== manifestSha)
    return fail(
      "apply-one requires confirmLogoRightsSha256 equal to the manifest SHA (explicit logo rights/accessibility confirmation).",
      403,
    );
  if (typeof candidate.baselineFingerprint !== "string" || !candidate.baselineFingerprint)
    return fail("apply-one requires the baselineFingerprint from this run's preflight.", 400);
  const operation = candidate.operation as Record<string, unknown> | undefined;
  if (!operation || typeof operation !== "object")
    return fail("apply-one requires an operation.", 400);

  const runtime = { db: env.EDITORIAL_DB, bucket: env.EDITORIAL_MEDIA };
  if (operation["kind"] === "update-fpt" && Object.keys(operation).length === 1) {
    const result = await applyFptUpdate(runtime, {
      baselineFingerprint: candidate.baselineFingerprint,
    });
    return result.ok
      ? jsonResponse({ ok: true, entry: result.value })
      : fail(result.reason, 409, result.blockers);
  }
  if (operation["kind"] === "create" && Object.keys(operation).length === 3) {
    const sourceBrandId = operation["sourceBrandId"];
    if (typeof sourceBrandId !== "string" || !findCreateRow(sourceBrandId))
      return fail("Unknown CREATE row.", 400);
    const logoBytes = decodeLogoBase64(operation["logoBase64"]);
    if (!logoBytes) return fail("logoBase64 is missing, malformed, or too large.", 400);
    const result = await applyCreate(runtime, {
      sourceBrandId,
      logoBytes,
      baselineFingerprint: candidate.baselineFingerprint,
    });
    return result.ok
      ? jsonResponse({ ok: true, entry: result.value })
      : fail(result.reason, 409, result.blockers);
  }
  return fail("Unsupported operation.", 400);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== "POST") return fail("Only POST is supported.", 405);
    const route = new URL(request.url).pathname;
    if (!ROUTES.includes(route as Route)) return fail("Not found.", 404);

    const authFailure = await authorize(request, env);
    if (authFailure) return authFailure;

    const parsed = await readJson(request);
    if (!parsed.ok) return parsed.response;
    const body = parsed.value as Record<string, unknown>;

    const manifestSha = env.ORGANIZATION_IMPORT_MANIFEST_SHA!;
    if (body["manifestSha256"] !== manifestSha)
      return fail(
        "manifestSha256 does not match this Worker's pinned manifest — refusing before touching D1/R2.",
        403,
      );

    const runtime = { db: env.EDITORIAL_DB, bucket: env.EDITORIAL_MEDIA };
    try {
      switch (route as Route) {
        case "/preflight":
          return jsonResponse({ ok: true, ...(await runPreflight(runtime)) });
        case "/apply-one":
          return await handleApplyOne(env, body, manifestSha);
        case "/postflight": {
          if (!isBaselineList(body["baseline"]) || !isLedgerList(body["ledger"]))
            return fail("postflight requires baseline and ledger arrays.", 400);
          const result = await runPostflight(runtime, {
            baseline: body["baseline"],
            ledger: body["ledger"],
          });
          return result.ok
            ? jsonResponse({ ok: true, ...result.value })
            : fail(result.reason, 409, result.blockers);
        }
      }
    } catch (error) {
      // Only the exception CLASS name is surfaced, for diagnosis — never its
      // message or stack (which could carry stored content).
      const errorName = error instanceof Error ? error.name : typeof error;
      return fail(`Unexpected server error (${errorName}) — stopped.`, 500);
    }
  },
};
