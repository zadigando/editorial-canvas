#!/usr/bin/env -S node --experimental-strip-types
/**
 * LIVE counterpart to apply-cli.ts — reuses apply-core.ts UNCHANGED and
 * wires its injectable seams to the REAL, REMOTE Cloudflare D1/R2 bindings
 * (mm-editorial-production / mm-editorial-production-media) via Wrangler's
 * `getPlatformProxy()`, executed as plain Node code on the operator's
 * authenticated machine. This never deploys a Worker and never calls the
 * deployed Worker's HTTP API — `getPlatformProxy({ remoteBindings: true })`
 * opens direct remote D1/R2 sessions using the caller's own `wrangler`
 * credentials.
 *
 * Every seam below is identical in shape to apply-cli.ts's local runner:
 * same createEditorialServices(db), same createUploadMediaHandler(...),
 * same runWithEditorialRuntimeEnv(...) cover-upload path, same runApply(...)
 * call. The only difference is where EDITORIAL_DB/EDITORIAL_MEDIA come
 * from — a real remote binding instead of a Miniflare-emulated local one.
 *
 *   npm run releases:import:apply:live -- <source-bundle.json> \
 *     --account-id 7c8a4be2dabda94421a2b5c324182209 \
 *     --plan <private-plan.json> --confirm <canonical-plan-sha256> \
 *     --ledger <path> [--batch mm-editorial-sept-2026]
 *
 * `--preflight-only` connects to the SAME remote bindings but calls
 * apply-core.ts's `runApplyPreflight()` instead of `runApply()` — every
 * global/per-item safety check (source SHA, plan SHA, batch facts,
 * sequence set, BLOCKED items, sequence-1 identity, per-sequence
 * ledger/live-state agreement, fingerprint drift, inline-image absence,
 * cover alt text) runs and is reported, but the run stops before ever
 * fetching a PressManager image, calling uploadCoverImage, creating a
 * draft, or writing the ledger — see the boundary proof in this file's
 * `main()` below (no createUploadMediaHandler/runWithEditorialRuntimeEnv
 * call exists on this path at all).
 *
 *   npm run releases:import:apply:live -- <source-bundle.json> \
 *     --account-id 7c8a4be2dabda94421a2b5c324182209 \
 *     --plan <private-plan.json> --confirm <canonical-plan-sha256> \
 *     --ledger <path> --preflight-only [--batch mm-editorial-sept-2026]
 */
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { resolve } from "node:path";
import { getPlatformProxy } from "wrangler";
import { loadSourceBundle, SourceBundleError } from "./source.ts";
import { loadMmEditorialSept2026Batch } from "./batch-contract.ts";
import { loadApplyPlan, ApplyPlanError } from "./apply-contracts.ts";
import { runApply, runApplyPreflight, type UploadCoverImageResult } from "./apply-core.ts";
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";
import type { R2Bucket } from "../../src/server/editorial/db/r2-types.ts";
import { createEditorialServices } from "../../src/server/editorial/runtime/services.ts";
import { createUploadMediaHandler } from "../../src/server/editorial/admin/media-upload.ts";
import { runWithEditorialRuntimeEnv } from "../../src/server/editorial/runtime/request-context.ts";
import type { EditorialActor } from "../../src/server/editorial/auth/index.ts";

/** The one Cloudflare account this runner is ever allowed to touch. */
export const REQUIRED_ACCOUNT_ID = "7c8a4be2dabda94421a2b5c324182209";
export const LIVE_D1_DATABASE_NAME = "mm-editorial-production";
export const LIVE_D1_DATABASE_ID = "2b7740a3-4e23-478c-bedb-e59b66ee186e";
export const LIVE_R2_BUCKET_NAME = "mm-editorial-production-media";
const EDITORIAL_DB_BINDING = "EDITORIAL_DB";
const EDITORIAL_MEDIA_BINDING = "EDITORIAL_MEDIA";

/**
 * Builds the minimal Wrangler config object this runner writes to a
 * throwaway temp file for `getPlatformProxy({ configPath })` to read — it
 * carries ONLY the two required remote bindings, never touching the real
 * production `wrangler.json`. Exported for the test suite to assert its
 * shape without spawning a child process.
 */
export function buildLiveWranglerConfig(accountId: string) {
  return {
    name: "mm-editorial-release-import-live-apply",
    compatibility_date: "2026-09-13",
    account_id: accountId,
    d1_databases: [
      {
        binding: EDITORIAL_DB_BINDING,
        database_name: LIVE_D1_DATABASE_NAME,
        database_id: LIVE_D1_DATABASE_ID,
        remote: true,
      },
    ],
    r2_buckets: [
      {
        binding: EDITORIAL_MEDIA_BINDING,
        bucket_name: LIVE_R2_BUCKET_NAME,
        remote: true,
      },
    ],
  };
}

function parseArgs(argv: readonly string[]) {
  const positionals: string[] = [];
  let accountId: string | null = null;
  let plan: string | null = null;
  let confirm: string | null = null;
  let batch: string | null = null;
  let ledger: string | null = null;
  let preflightOnly = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--account-id") accountId = argv[++i] ?? null;
    else if (argv[i] === "--plan") plan = argv[++i] ?? null;
    else if (argv[i] === "--confirm") confirm = argv[++i] ?? null;
    else if (argv[i] === "--batch") batch = argv[++i] ?? null;
    else if (argv[i] === "--ledger") ledger = argv[++i] ?? null;
    else if (argv[i] === "--preflight-only") preflightOnly = true;
    else positionals.push(argv[i]!);
  }
  return { sourcePath: positionals[0], accountId, plan, confirm, batch, ledger, preflightOnly };
}

/** A trusted, self-asserted live-operator actor — never a real Cloudflare
 * Access identity. Same "I am a trusted, reviewed, non-browser caller"
 * declaration apply-cli.ts's localImportActor() makes for the local runner. */
function liveImportActor(): EditorialActor {
  return {
    id: "release-import:live-apply",
    issuer: "live-apply",
    subject: "release-import",
    email: "release-import@local.invalid",
  } as unknown as EditorialActor;
}

const USAGE =
  "Usage: releases:import:apply:live -- <source-bundle.json> --account-id 7c8a4be2dabda94421a2b5c324182209 --plan <private-plan.json> --confirm <canonical-plan-sha256> --ledger <path> [--preflight-only] [--batch mm-editorial-sept-2026]";

const {
  sourcePath,
  accountId,
  plan: planPath,
  confirm,
  batch,
  ledger,
  preflightOnly,
} = parseArgs(process.argv.slice(2));

// Only run when executed directly (`node apply-live-cli.ts ...`) — never as
// a side effect of another module importing this file (e.g. the test
// suite importing `buildLiveWranglerConfig`/`REQUIRED_ACCOUNT_ID`).
const isMainModule = process.argv[1]?.endsWith("apply-live-cli.ts") ?? false;

async function main() {
  if (!sourcePath || !accountId || !planPath || !confirm || !ledger) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  if (accountId !== REQUIRED_ACCOUNT_ID) {
    console.error(
      `Refusing: --account-id "${accountId}" does not match the only approved account ("${REQUIRED_ACCOUNT_ID}").`,
    );
    process.exitCode = 1;
    return;
  }
  if (batch !== null && batch !== "mm-editorial-sept-2026") {
    console.error(
      `Unknown --batch "${batch}" — the only recognized value is "mm-editorial-sept-2026".`,
    );
    process.exitCode = 1;
    return;
  }

  const ledgerPath = resolve(ledger);
  const tempConfigDir = mkdtempSync(path.join(tmpdir(), "mm-editorial-live-apply-"));
  const tempConfigPath = path.join(tempConfigDir, "wrangler.json");
  writeFileSync(tempConfigPath, JSON.stringify(buildLiveWranglerConfig(accountId), null, 2));

  let dispose: (() => Promise<void>) | null = null;
  try {
    const { bundle, sha256, facts } =
      batch === "mm-editorial-sept-2026"
        ? loadMmEditorialSept2026Batch(resolve(sourcePath))
        : loadSourceBundle(resolve(sourcePath));
    const plan = loadApplyPlan(resolve(planPath));

    const proxy = await getPlatformProxy<{
      EDITORIAL_DB: D1Database;
      EDITORIAL_MEDIA: R2Bucket;
    }>({
      configPath: tempConfigPath,
      remoteBindings: true,
      persist: false,
    });
    dispose = proxy.dispose;
    const env = proxy.env;

    const actor = liveImportActor();
    const services = createEditorialServices(env.EDITORIAL_DB);

    if (preflightOnly) {
      // Deliberately NO createUploadMediaHandler/runWithEditorialRuntimeEnv
      // call anywhere on this path — the upload path is never constructed,
      // not merely "not called", so there is nothing here that could reach
      // R2 or PressManager even by accident. uploadCoverImage is a
      // hard-fail stub: runApplyPreflight() never invokes it, and if that
      // ever regressed this throws instead of silently mutating anything.
      const result = await runApplyPreflight({
        bundle,
        sourceSha256: sha256,
        batchFacts: facts,
        plan,
        confirmSha256: confirm,
        services,
        actorId: actor.id,
        now: () => new Date().toISOString(),
        ledgerPath,
        uploadCoverImage: async () => {
          throw new Error(
            "uploadCoverImage must never be invoked in --preflight-only mode — this is a mutation boundary violation.",
          );
        },
      });

      console.log(
        "MM EDITORIAL — RELEASE IMPORT PREFLIGHT (LIVE, READ-ONLY — remote mm-editorial-production)",
      );
      console.log("=".repeat(70));
      if (!result.ok) {
        console.error(`Preflight FAILED: ${result.reason}`);
        process.exitCode = 1;
      } else {
        console.log(
          `Ready to apply: ${result.readySequences.length} (${result.readySequences.join(", ") || "none"})`,
        );
        console.log(
          `Already applied (skip on real run): ${result.skippedSequences.length} (${result.skippedSequences.join(", ") || "none"})`,
        );
        if (result.stoppedAtSequence !== null) {
          console.error(`WOULD STOP at sequence ${result.stoppedAtSequence}: ${result.stopReason}`);
          process.exitCode = 1;
        } else {
          console.log("All plan items would proceed with no stop condition.");
        }
      }
      console.log(`Ledger (read-only): ${ledgerPath}`);
      return;
    }

    const uploadHandler = createUploadMediaHandler(async () => actor);

    const result = await runApply({
      bundle,
      sourceSha256: sha256,
      batchFacts: facts,
      plan,
      confirmSha256: confirm,
      services,
      actorId: actor.id,
      now: () => new Date().toISOString(),
      ledgerPath,
      uploadCoverImage: async (bytes, contentType) => {
        const request = new Request("https://release-import.local/api/admin-media-upload", {
          method: "POST",
          headers: { "content-type": contentType },
          // Same TS-lib-versioning cast apply-cli.ts's identical closure uses
          // — see that file's comment and tests/media-upload.test.ts.
          body: bytes as BodyInit,
        });
        const response = await runWithEditorialRuntimeEnv(env, () => uploadHandler(request));
        const payload = (await response.json().catch(() => null)) as {
          mediaId?: string;
          width?: number;
          height?: number;
          error?: string;
        } | null;
        if (response.ok && payload?.mediaId && payload.width && payload.height)
          return {
            ok: true,
            mediaId: payload.mediaId,
            width: payload.width,
            height: payload.height,
          } satisfies UploadCoverImageResult;
        return {
          ok: false,
          reason: `HTTP ${response.status}${payload?.error ? ` (${payload.error})` : ""}`,
        } satisfies UploadCoverImageResult;
      },
    });

    console.log("MM EDITORIAL — RELEASE IMPORT APPLY (LIVE — remote mm-editorial-production)");
    console.log("=".repeat(70));
    if (!result.ok) {
      console.error(`Preflight FAILED: ${result.reason}`);
      process.exitCode = 1;
    } else {
      console.log(
        `Applied: ${result.appliedSequences.length} (${result.appliedSequences.join(", ") || "none"})`,
      );
      console.log(
        `Skipped (already applied): ${result.skippedSequences.length} (${result.skippedSequences.join(", ") || "none"})`,
      );
      if (result.stoppedAtSequence !== null) {
        console.error(`STOPPED at sequence ${result.stoppedAtSequence}: ${result.stopReason}`);
        process.exitCode = 1;
      } else {
        console.log("All plan items processed with no stop condition.");
      }
    }
    console.log(`Ledger: ${ledgerPath}`);
  } catch (error) {
    if (error instanceof SourceBundleError || error instanceof ApplyPlanError) {
      console.error(`Integrity failure: ${error.message}`);
    } else {
      console.error(error instanceof Error ? error.stack : String(error));
    }
    process.exitCode = 1;
  } finally {
    if (dispose) await dispose();
    rmSync(tempConfigDir, { recursive: true, force: true });
  }
}

if (isMainModule) await main();
