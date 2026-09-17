/**
 * MM EDITORIAL — TEMPORARY ONE-SHOT CONTACT TEL-LINK REPAIR WORKER BRIDGE.
 *
 * Deployed ONLY as `mm-editorial-release-tel-repair-once` (see
 * wrangler.jsonc in this directory) — a SEPARATE, disposable Worker, never
 * the real `mm-editorial` application Worker. Its only job is to give the
 * already-built, already-approved repair-tel-links-core.ts NATIVE D1
 * bindings so it can run against the real client-review D1, exactly the
 * same reason tools/release-import/one-shot/worker.ts exists for the
 * original importer (see that file's own doc comment for the underlying
 * `getPlatformProxy`/`wrangler dev --remote` limitation this works around).
 *
 * This file NEVER duplicates repair-tel-links-core.ts's business logic —
 * every safety property (drafts.get/drafts.save only, optimistic
 * concurrency, no raw SQL, no publish, idempotent) is the exact same
 * runContactTelRepair() the local Miniflare CLI (repair-tel-links-cli.ts)
 * already uses. This file only adds: auth, target-set validation (shared
 * with client-cli.ts via protocol.ts), route dispatch, apply confirmation,
 * and wiring runContactTelRepair to the native D1 binding instead of
 * Miniflare.
 *
 * SCOPE: this Worker acts ONLY on the exact {sequence, contentId} targets
 * the caller supplies and this file validates (exactly 23, sequences 1..23,
 * no duplicates, sequence 1 pinned to the known gold ID) — it never queries
 * D1 for "all Releases" or any other form of content discovery.
 *
 * PRIVACY: never logs the bearer token, draft bodies, contact lines, or
 * telephone numbers — the response already carries only what
 * RepairItemResult exposes (sequence/contentId/status/version/counts/
 * normalized hrefs). No console.log of any request or response body.
 */
import type { D1Database } from "../../../src/server/editorial/db/d1-types.ts";
import { createEditorialServices } from "../../../src/server/editorial/runtime/services.ts";
import { runContactTelRepair } from "../repair-tel-links-core.ts";
import { CONFIRM_APPLY_TOKEN, validateTargetSet, type RepairRequestBody } from "./protocol.ts";

export interface Env {
  EDITORIAL_DB: D1Database;
  /** One-time Bearer token — a Worker secret, never a tracked value. */
  RELEASE_TEL_REPAIR_TOKEN?: string;
}

const NO_STORE_HEADERS = {
  "content-type": "application/json",
  "cache-control": "private, no-store",
} as const;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: NO_STORE_HEADERS });
}

/** Fail-closed BEFORE any request body is read. */
function authorize(request: Request, env: Env): string | null {
  if (!env.RELEASE_TEL_REPAIR_TOKEN)
    return "Worker is missing its RELEASE_TEL_REPAIR_TOKEN secret — refusing to proceed.";
  const provided = request.headers.get("authorization") ?? "";
  if (provided !== `Bearer ${env.RELEASE_TEL_REPAIR_TOKEN}`) return "Unauthorized.";
  return null;
}

async function handleRepair(env: Env, raw: unknown, mode: "dry-run" | "apply"): Promise<Response> {
  const candidate = raw as Partial<RepairRequestBody> | null;
  if (!candidate || typeof candidate !== "object")
    return jsonResponse({ ok: false, reason: "Request body must be a JSON object." }, 400);
  if (typeof candidate.expectedDigest !== "string" || !candidate.expectedDigest)
    return jsonResponse({ ok: false, reason: "expectedDigest (string) is required." }, 400);
  if (mode === "apply" && candidate.confirm !== CONFIRM_APPLY_TOKEN)
    return jsonResponse(
      { ok: false, reason: `/apply requires confirm === "${CONFIRM_APPLY_TOKEN}".` },
      400,
    );

  const validated = await validateTargetSet(candidate.targets);
  if (!validated.ok) return jsonResponse({ ok: false, reason: validated.reason }, 400);
  if (validated.value.digest !== candidate.expectedDigest)
    return jsonResponse(
      {
        ok: false,
        reason: "Computed target-set digest does not match the supplied expectedDigest.",
      },
      409,
    );

  const services = createEditorialServices(env.EDITORIAL_DB);
  const result = await runContactTelRepair({
    services,
    targets: validated.value.targets,
    now: new Date().toISOString(),
    mode,
  });
  return jsonResponse({
    ok: true,
    mode: result.mode,
    targetDigest: validated.value.digest,
    items: result.items,
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== "POST")
      return jsonResponse({ ok: false, reason: "Only POST is supported." }, 405);

    const authReason = authorize(request, env);
    if (authReason) return jsonResponse({ ok: false, reason: authReason }, 401);

    const url = new URL(request.url);
    if (url.pathname !== "/dry-run" && url.pathname !== "/apply")
      return jsonResponse({ ok: false, reason: "Not found." }, 404);

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return jsonResponse({ ok: false, reason: "Invalid JSON body." }, 400);
    }

    return handleRepair(env, raw, url.pathname === "/apply" ? "apply" : "dry-run");
  },
};
