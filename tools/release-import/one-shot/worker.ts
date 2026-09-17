/**
 * MM EDITORIAL — TEMPORARY ONE-SHOT RELEASE IMPORT WORKER BRIDGE.
 *
 * Deployed ONLY as `mm-editorial-release-import-once` (see wrangler.jsonc
 * in this directory) — a SEPARATE, disposable Worker, never the real
 * `mm-editorial` application Worker. Its only job is to give the
 * already-built importer (../apply-core.ts) NATIVE D1/R2 bindings, because
 * `getPlatformProxy({ remoteBindings: true })` / `wrangler dev --remote`
 * were reproducibly broken for this project's D1 (see apply-live-cli.ts's
 * doc comment / the task's own repro notes) while a real Worker's native
 * bindings are not affected by that failure mode.
 *
 * This file NEVER imports apply-cli.ts/apply-live-cli.ts and never
 * duplicates their business logic — every safety check and every mutation
 * step is the exact same apply-core.ts primitives those two local runners
 * use (runGlobalPreflight/checkSequence1Preflight/checkItemPreflight/
 * applyOneItem/reconcileExistingDraft/verifyPostflightItem). This file only
 * adds: auth, request parsing, route dispatch, and wiring those primitives
 * to the native env bindings instead of Miniflare/getPlatformProxy.
 *
 * PRIVACY: the request body is the ONLY place the private source
 * bundle/plan ever exists here — never written to R2, D1, KV, logs, or any
 * other storage. Every response below is either a boolean-ish safety
 * verdict or a LedgerEntry (sequence/contentId/hash/SHA/timestamp/
 * mediaId — never a raw Gmail ID, email body, or contact detail). Do not
 * add a console.log of the parsed request body to this file.
 */
import { applyPlanSchema, type ApplyPlan } from "../apply-contracts.ts";
import { sourceBundleSchema } from "../contracts.ts";
import {
  runGlobalPreflight,
  checkSequence1Preflight,
  checkItemPreflight,
  applyOneItem,
  reconcileExistingDraft,
  verifyPostflightItem,
  computeCanonicalDraftFingerprint,
  type ApplyServices,
  type ReconciliationServices,
} from "../apply-core.ts";
import { findLedgerEntry } from "../ledger.ts";
import type { D1Database } from "../../../src/server/editorial/db/d1-types.ts";
import type { R2Bucket } from "../../../src/server/editorial/db/r2-types.ts";
import { createEditorialServices } from "../../../src/server/editorial/runtime/services.ts";
import { createUploadMediaHandler } from "../../../src/server/editorial/admin/media-upload.ts";
import { sniffImageType } from "../../../src/server/editorial/media/sniff.ts";
import { runWithEditorialRuntimeEnv } from "../../../src/server/editorial/runtime/request-context.ts";
import type { EditorialActor } from "../../../src/server/editorial/auth/index.ts";
import type { BaseRequestBody, ApplyOneRequestBody, PostflightRequestBody } from "./protocol.ts";

export interface Env {
  EDITORIAL_DB: D1Database;
  EDITORIAL_MEDIA: R2Bucket;
  /** One-time Bearer token — a Worker secret, never a tracked value. */
  RELEASE_IMPORT_TOKEN?: string;
  /** The one approved canonical plan SHA-256 this Worker will accept. */
  RELEASE_IMPORT_PLAN_SHA?: string;
  /** The one approved source-bundle SHA-256 this Worker will accept. */
  RELEASE_IMPORT_SOURCE_SHA?: string;
}

const NO_STORE_HEADERS = {
  "content-type": "application/json",
  "cache-control": "private, no-store",
} as const;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: NO_STORE_HEADERS });
}

function oneShotActor(): EditorialActor {
  return {
    id: "release-import:one-shot",
    issuer: "one-shot-worker",
    subject: "release-import",
    email: "release-import@local.invalid",
  } as unknown as EditorialActor;
}

/** Fail-closed BEFORE any request body is read — proves the Worker itself
 * is correctly configured and the caller presented the right bearer token,
 * using only the request's headers and this Worker's own env bindings. */
function authorize(request: Request, env: Env): string | null {
  if (!env.RELEASE_IMPORT_TOKEN || !env.RELEASE_IMPORT_PLAN_SHA || !env.RELEASE_IMPORT_SOURCE_SHA)
    return "Worker is missing a required secret/binding (RELEASE_IMPORT_TOKEN/RELEASE_IMPORT_PLAN_SHA/RELEASE_IMPORT_SOURCE_SHA) — refusing to proceed.";
  const provided = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${env.RELEASE_IMPORT_TOKEN}`;
  if (provided !== expected) return "Unauthorized.";
  return null;
}

/** Extracts and validates ONLY the two top-level SHA fields — deliberately
 * a minimal, shallow read, not a full schema parse of the (private) bundle
 * or plan bodies — so a wrong/missing SHA fails BEFORE this Worker does
 * any deeper processing of private content. */
function extractShaFields(raw: unknown): { sourceSha256: string; confirmSha256: string } | null {
  if (!raw || typeof raw !== "object") return null;
  const { sourceSha256, confirmSha256 } = raw as Record<string, unknown>;
  if (typeof sourceSha256 !== "string" || typeof confirmSha256 !== "string") return null;
  return { sourceSha256, confirmSha256 };
}

function checkExpectedShas(
  shas: { sourceSha256: string; confirmSha256: string },
  env: Env,
): string | null {
  if (shas.sourceSha256 !== env.RELEASE_IMPORT_SOURCE_SHA)
    return "sourceSha256 does not match this Worker's expected RELEASE_IMPORT_SOURCE_SHA — refusing before touching D1/R2.";
  if (shas.confirmSha256 !== env.RELEASE_IMPORT_PLAN_SHA)
    return "confirmSha256 does not match this Worker's expected RELEASE_IMPORT_PLAN_SHA — refusing before touching D1/R2.";
  return null;
}

/** Validates the full (private) bundle/plan shape — only reached AFTER
 * auth + SHA gates already passed. */
function validateBody(
  raw: unknown,
): { ok: true; body: BaseRequestBody } | { ok: false; reason: string } {
  const candidate = raw as Partial<BaseRequestBody> | null;
  if (!candidate || typeof candidate !== "object")
    return { ok: false, reason: "Request body must be a JSON object." };
  const bundleResult = sourceBundleSchema.safeParse(candidate.sourceBundle);
  if (!bundleResult.success)
    return {
      ok: false,
      reason: `sourceBundle failed schema validation: ${bundleResult.error.issues.map((i) => i.path.join(".")).join(", ")}`,
    };
  const planResult = applyPlanSchema.safeParse(candidate.plan);
  if (!planResult.success)
    return {
      ok: false,
      reason: `plan failed schema validation: ${planResult.error.issues.map((i) => i.path.join(".")).join(", ")}`,
    };
  if (!candidate.batchFacts || typeof candidate.batchFacts !== "object")
    return { ok: false, reason: "batchFacts is required." };
  if (!candidate.ledger || !Array.isArray(candidate.ledger.entries))
    return {
      ok: false,
      reason: "ledger is required (an empty { schemaVersion: 1, entries: [] } is fine).",
    };
  return {
    ok: true,
    body: {
      sourceBundle: bundleResult.data,
      sourceSha256: candidate.sourceSha256 as string,
      batchFacts: candidate.batchFacts,
      plan: planResult.data as unknown as ApplyPlan,
      confirmSha256: candidate.confirmSha256 as string,
      ledger: candidate.ledger,
    },
  };
}

function buildServices(env: Env): ReconciliationServices {
  return createEditorialServices(env.EDITORIAL_DB) as unknown as ReconciliationServices;
}

function realUploadCoverImage(env: Env) {
  const actor = oneShotActor();
  const uploadHandler = createUploadMediaHandler(async () => actor);
  const runtimeEnv = { EDITORIAL_DB: env.EDITORIAL_DB, EDITORIAL_MEDIA: env.EDITORIAL_MEDIA };
  return async (bytes: Uint8Array, _upstreamDeclaredContentType: string) => {
    // PressManager sometimes declares a non-canonical MIME alias (e.g.
    // "image/jpg" for real JPEG bytes) — the upstream declared value is
    // NEVER trusted or string-normalized here. The bytes themselves are
    // authoritative: sniff them with the same helper the production
    // upload handler itself uses, and fail closed before ever calling
    // createUploadMediaHandler if they don't match a supported format.
    // The handler then independently re-sniffs these same bytes and
    // checks the declared type against that, so this preserves — never
    // weakens — that existing security invariant.
    const sniffedContentType = sniffImageType(bytes);
    if (!sniffedContentType)
      return {
        ok: false as const,
        reason:
          "Cover bytes did not sniff as a supported image type (image/jpeg, image/png, image/webp).",
      };
    const request = new Request("https://release-import.local/api/admin-media-upload", {
      method: "POST",
      headers: { "content-type": sniffedContentType },
      body: bytes as BodyInit,
    });
    const response = await runWithEditorialRuntimeEnv(runtimeEnv, () => uploadHandler(request));
    const payload = (await response.json().catch(() => null)) as {
      mediaId?: string;
      width?: number;
      height?: number;
      error?: string;
    } | null;
    if (response.ok && payload?.mediaId && payload.width && payload.height)
      return {
        ok: true as const,
        mediaId: payload.mediaId,
        width: payload.width,
        height: payload.height,
      };
    return {
      ok: false as const,
      reason: `HTTP ${response.status}${payload?.error ? ` (${payload.error})` : ""}`,
    };
  };
}

async function handlePreflight(env: Env, body: BaseRequestBody): Promise<Response> {
  const services: ReconciliationServices = buildServices(env);
  const globalReason = runGlobalPreflight({
    bundle: body.sourceBundle,
    sourceSha256: body.sourceSha256,
    batchFacts: body.batchFacts,
    plan: body.plan,
    confirmSha256: body.confirmSha256,
  });
  if (globalReason) return jsonResponse({ ok: false, reason: globalReason }, 409);

  const sequence1Reason = await checkSequence1Preflight(services, body.plan.sequence1);
  if (sequence1Reason) return jsonResponse({ ok: false, reason: sequence1Reason }, 409);

  const sequence1Draft = await services.drafts.get(body.plan.sequence1.expectedContentId!);
  if (!sequence1Draft)
    return jsonResponse(
      { ok: false, reason: "Sequence 1's live draft vanished between checks." },
      409,
    );
  const sequence1Fingerprint = await computeCanonicalDraftFingerprint(sequence1Draft);

  const readySequences: number[] = [];
  const skippedSequences: number[] = [];
  const reconciledSequences: number[] = [];
  let stoppedAtSequence: number | null = null;
  let stopReason: string | null = null;

  const items = [...body.plan.items].sort((a, b) => a.sequence - b.sequence);
  for (const item of items) {
    const outcome = await checkItemPreflight(body.sourceBundle, services, body.ledger, item);
    if (outcome.status === "ready") {
      readySequences.push(item.sequence);
      continue;
    }
    if (outcome.status === "skip") {
      skippedSequences.push(item.sequence);
      continue;
    }
    if (outcome.status === "conflict-existing") {
      // Read-only reconciliation attempt — never a mutation. See
      // reconcileExistingDraft()'s own doc comment for the exact proof.
      const reconciliation = await reconcileExistingDraft({
        bundle: body.sourceBundle,
        services,
        item,
        confirmSha256: body.confirmSha256,
        now: () => new Date().toISOString(),
      });
      if (reconciliation.ok) {
        reconciledSequences.push(item.sequence);
        continue;
      }
      stoppedAtSequence = item.sequence;
      stopReason = `${outcome.reason} Reconciliation attempt also failed: ${reconciliation.reason}`;
      break;
    }
    stoppedAtSequence = item.sequence;
    stopReason = outcome.reason;
    break;
  }

  return jsonResponse({
    ok: true,
    readySequences,
    skippedSequences,
    reconciledSequences,
    stoppedAtSequence,
    stopReason,
    sequence1Fingerprint,
  });
}

async function handleApplyOne(env: Env, body: ApplyOneRequestBody): Promise<Response> {
  const services: ReconciliationServices = buildServices(env);
  const globalReason = runGlobalPreflight({
    bundle: body.sourceBundle,
    sourceSha256: body.sourceSha256,
    batchFacts: body.batchFacts,
    plan: body.plan,
    confirmSha256: body.confirmSha256,
  });
  if (globalReason) return jsonResponse({ ok: false, reason: globalReason }, 409);

  const sequence1Reason = await checkSequence1Preflight(services, body.plan.sequence1);
  if (sequence1Reason) return jsonResponse({ ok: false, reason: sequence1Reason }, 409);

  const sequence1Draft = await services.drafts.get(body.plan.sequence1.expectedContentId!);
  if (!sequence1Draft)
    return jsonResponse(
      { ok: false, reason: "Sequence 1's live draft vanished between checks." },
      409,
    );
  const currentSequence1Fingerprint = await computeCanonicalDraftFingerprint(sequence1Draft);
  if (currentSequence1Fingerprint !== body.sequence1Fingerprint)
    return jsonResponse(
      {
        ok: false,
        reason:
          "Sequence 1's live fingerprint has changed since /preflight — refusing to continue applying.",
      },
      409,
    );

  const item = body.plan.items.find((candidate) => candidate.sequence === body.sequence);
  if (!item)
    return jsonResponse(
      { ok: false, reason: `Sequence ${body.sequence} is not a known item in this plan.` },
      400,
    );

  const outcome = await applyOneItem({
    bundle: body.sourceBundle,
    services,
    ledger: body.ledger,
    item,
    confirmSha256: body.confirmSha256,
    now: () => new Date().toISOString(),
    uploadCoverImage: realUploadCoverImage(env),
    // fetchImpl omitted — this is the ONLY route that ever calls the real,
    // global fetch (via pressmanager-fetch.ts's default), and only for the
    // one approved PressManager cover URL.
  });

  if (outcome.status === "applied")
    return jsonResponse({ ok: true, status: "applied", entry: outcome.entry });
  if (outcome.status === "skip") return jsonResponse({ ok: true, status: "skip" });
  if (outcome.status === "conflict-existing") {
    const reconciliation = await reconcileExistingDraft({
      bundle: body.sourceBundle,
      services,
      item,
      confirmSha256: body.confirmSha256,
      now: () => new Date().toISOString(),
    });
    if (reconciliation.ok)
      return jsonResponse({ ok: true, status: "reconciled", entry: reconciliation.entry });
    return jsonResponse(
      {
        ok: false,
        reason: `${outcome.reason} Reconciliation attempt also failed: ${reconciliation.reason}`,
      },
      409,
    );
  }
  return jsonResponse({ ok: false, reason: outcome.reason }, 409);
}

async function handlePostflight(env: Env, body: PostflightRequestBody): Promise<Response> {
  const services: ReconciliationServices = buildServices(env);
  const globalReason = runGlobalPreflight({
    bundle: body.sourceBundle,
    sourceSha256: body.sourceSha256,
    batchFacts: body.batchFacts,
    plan: body.plan,
    confirmSha256: body.confirmSha256,
  });
  if (globalReason) return jsonResponse({ ok: false, reason: globalReason }, 409);

  const sequence1Reason = await checkSequence1Preflight(services, body.plan.sequence1);
  if (sequence1Reason) return jsonResponse({ ok: false, reason: sequence1Reason }, 409);

  const sequence1Draft = await services.drafts.get(body.plan.sequence1.expectedContentId!);
  if (!sequence1Draft)
    return jsonResponse({ ok: false, reason: "Sequence 1's live draft no longer exists." }, 409);
  const currentSequence1Fingerprint = await computeCanonicalDraftFingerprint(sequence1Draft);
  if (currentSequence1Fingerprint !== body.sequence1Fingerprint)
    return jsonResponse(
      {
        ok: false,
        reason: "Sequence 1's live fingerprint drifted since the captured preflight value.",
      },
      409,
    );

  const items = [...body.plan.items].sort((a, b) => a.sequence - b.sequence);
  const verifiedSequences: number[] = [];
  for (const item of items) {
    const entry = findLedgerEntry(body.ledger, item.sequence);
    if (!entry)
      return jsonResponse(
        {
          ok: false,
          reason: `Sequence ${item.sequence} has no local ledger entry — postflight requires all 22.`,
        },
        409,
      );
    const result = await verifyPostflightItem(services, item, entry);
    if (!result.ok) return jsonResponse({ ok: false, reason: result.reason }, 409);
    verifiedSequences.push(item.sequence);
  }

  return jsonResponse({ ok: true, allValid: true, verifiedSequences });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== "POST")
      return jsonResponse({ ok: false, reason: "Only POST is supported." }, 405);

    const authReason = authorize(request, env);
    if (authReason) return jsonResponse({ ok: false, reason: authReason }, 401);

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return jsonResponse({ ok: false, reason: "Invalid JSON body." }, 400);
    }

    const shas = extractShaFields(raw);
    if (!shas)
      return jsonResponse(
        {
          ok: false,
          reason: "Request body must include sourceSha256 and confirmSha256 as strings.",
        },
        400,
      );
    const shaReason = checkExpectedShas(shas, env);
    if (shaReason) return jsonResponse({ ok: false, reason: shaReason }, 403);

    const url = new URL(request.url);
    if (!["/preflight", "/apply-one", "/postflight"].includes(url.pathname))
      return jsonResponse({ ok: false, reason: "Not found." }, 404);

    const validated = validateBody(raw);
    if (!validated.ok) return jsonResponse({ ok: false, reason: validated.reason }, 400);

    switch (url.pathname) {
      case "/preflight":
        return handlePreflight(env, validated.body);
      case "/apply-one": {
        const sequence = (raw as Partial<ApplyOneRequestBody>).sequence;
        const sequence1Fingerprint = (raw as Partial<ApplyOneRequestBody>).sequence1Fingerprint;
        if (typeof sequence !== "number" || typeof sequence1Fingerprint !== "string")
          return jsonResponse(
            {
              ok: false,
              reason: "apply-one requires numeric sequence and string sequence1Fingerprint.",
            },
            400,
          );
        return handleApplyOne(env, { ...validated.body, sequence, sequence1Fingerprint });
      }
      case "/postflight": {
        const sequence1Fingerprint = (raw as Partial<PostflightRequestBody>).sequence1Fingerprint;
        if (typeof sequence1Fingerprint !== "string")
          return jsonResponse(
            { ok: false, reason: "postflight requires string sequence1Fingerprint." },
            400,
          );
        return handlePostflight(env, { ...validated.body, sequence1Fingerprint });
      }
      default:
        return jsonResponse({ ok: false, reason: "Not found." }, 404);
    }
  },
};
