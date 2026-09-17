#!/usr/bin/env -S node --experimental-strip-types
/**
 * APPLY — the one mutation-capable command in tools/release-import/**.
 *
 * LOCAL EXECUTION ONLY in this task: wires apply-core.ts's injectable
 * seams to a Miniflare-emulated LOCAL D1+R2 pair — the exact same engine
 * `wrangler dev`/`wrangler d1`/`wrangler r2` use, run fully offline — same
 * pattern as tools/editorial-db/migrate-local.ts and
 * tests/helpers/local-media.ts. It NEVER touches a production Cloudflare
 * binding; that live-binding wiring is deliberately deferred to a future
 * task (see the Phase 2 architecture audit, §16-18) — this file's job is
 * only to prove the mechanism end-to-end against a disposable local
 * database, never against real MM Editorial data.
 *
 * This is the ONLY file under tools/release-import/** that imports
 * src/server/editorial/{persistence,admin,runtime,db}/** as executable
 * VALUES (not just types) — tests/release-import.test.ts's import-safety
 * tests enforce that boundary explicitly, so a future change that widens
 * this beyond apply-cli.ts should update those tests deliberately, not by
 * accident.
 *
 *   npm run releases:import:apply:local -- <source-bundle.json> \
 *     --plan <private-plan.json> --confirm <sha256> \
 *     [--batch mm-editorial-sept-2026] [--ledger <path>] [--persist <dir>]
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { resolve } from "node:path";
import { Miniflare } from "miniflare";
import { loadSourceBundle, SourceBundleError } from "./source.ts";
import { loadMmEditorialSept2026Batch } from "./batch-contract.ts";
import { loadApplyPlan, ApplyPlanError } from "./apply-contracts.ts";
import { runApply, type UploadCoverImageResult } from "./apply-core.ts";
import { applyMigrations, loadMigrationsFromDisk } from "../../src/server/editorial/db/migrate.ts";
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";
import type { R2Bucket } from "../../src/server/editorial/db/r2-types.ts";
import { createEditorialServices } from "../../src/server/editorial/runtime/services.ts";
import { createUploadMediaHandler } from "../../src/server/editorial/admin/media-upload.ts";
import { runWithEditorialRuntimeEnv } from "../../src/server/editorial/runtime/request-context.ts";
import type { EditorialActor } from "../../src/server/editorial/auth/index.ts";

function parseArgs(argv: readonly string[]) {
  const positionals: string[] = [];
  let plan: string | null = null;
  let confirm: string | null = null;
  let batch: string | null = null;
  let ledger: string | null = null;
  let persist: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--plan") plan = argv[++i] ?? null;
    else if (argv[i] === "--confirm") confirm = argv[++i] ?? null;
    else if (argv[i] === "--batch") batch = argv[++i] ?? null;
    else if (argv[i] === "--ledger") ledger = argv[++i] ?? null;
    else if (argv[i] === "--persist") persist = argv[++i] ?? null;
    else positionals.push(argv[i]!);
  }
  return { sourcePath: positionals[0], plan, confirm, batch, ledger, persist };
}

/**
 * A trusted, self-asserted local actor — never a real Cloudflare Access
 * identity. Matches the exact pattern tools/editorial-admin/local-preview.mjs
 * already uses for services.lifecycle.publish's actor argument (a plain
 * audit string, not a verified JWT subject). EditorialActor's brand symbol
 * is private to auth/index.ts, so this cast is the same "I am a trusted,
 * reviewed, non-browser caller" declaration that module's own factory
 * function makes internally — never presented as if it came from Access.
 */
function localImportActor(): EditorialActor {
  return {
    id: "release-import:local-apply",
    issuer: "local-apply",
    subject: "release-import",
    email: "release-import@local.invalid",
  } as unknown as EditorialActor;
}

const {
  sourcePath,
  plan: planPath,
  confirm,
  batch,
  ledger,
  persist,
} = parseArgs(process.argv.slice(2));

if (!sourcePath || !planPath || !confirm) {
  console.error(
    "Usage: releases:import:apply:local -- <source-bundle.json> --plan <private-plan.json> --confirm <sha256> [--batch mm-editorial-sept-2026] [--ledger <path>] [--persist <dir>]",
  );
  process.exitCode = 1;
} else if (batch !== null && batch !== "mm-editorial-sept-2026") {
  console.error(
    `Unknown --batch "${batch}" — the only recognized value is "mm-editorial-sept-2026".`,
  );
  process.exitCode = 1;
} else {
  const repoRoot = new URL("../../", import.meta.url).pathname;
  const persistDir =
    persist ?? path.join(repoRoot, ".wrangler", "mm-editorial-release-import-local");
  const ledgerPath = resolve(
    ledger ?? path.join(repoRoot, ".content-release-import", "apply-ledger.json"),
  );
  const migrationsDir = path.join(repoRoot, "src/server/editorial/db/migrations");

  const mf = new Miniflare({
    modules: true,
    cf: false,
    script:
      "export default { async fetch() { return new Response('release-import-apply-local'); } }",
    d1Databases: { DB: "mm-editorial-release-import-local" },
    d1Persist: persistDir,
    r2Buckets: { MEDIA: "mm-editorial-release-import-local" },
    r2Persist: persistDir,
  });

  try {
    const { bundle, sha256, facts } =
      batch === "mm-editorial-sept-2026"
        ? loadMmEditorialSept2026Batch(resolve(sourcePath))
        : loadSourceBundle(resolve(sourcePath));
    const plan = loadApplyPlan(resolve(planPath));

    const db = (await mf.getD1Database("DB")) as unknown as D1Database;
    const bucket = (await mf.getR2Bucket("MEDIA")) as unknown as R2Bucket;
    await applyMigrations(db, loadMigrationsFromDisk(migrationsDir));

    const env = { EDITORIAL_DB: db, EDITORIAL_MEDIA: bucket };
    const actor = localImportActor();
    const uploadHandler = createUploadMediaHandler(async () => actor);

    const services = createEditorialServices(db);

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
          // tsconfig.tests.json's "node" types widen Uint8Array's ArrayBuffer
          // generic in a way lib.dom's BodyInit no longer structurally
          // accepts (a pure TS-lib-versioning mismatch, not a real runtime
          // concern — Uint8Array is a genuine BodyInit member); see
          // tests/media-upload.test.ts's identical cast.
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

    console.log("MM EDITORIAL — RELEASE IMPORT APPLY (LOCAL D1/R2 ONLY — never production)");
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
    console.log(`Local D1/R2 persisted at: ${persistDir}`);
    console.log(`Ledger: ${ledgerPath}`);
  } catch (error) {
    if (error instanceof SourceBundleError || error instanceof ApplyPlanError) {
      console.error(`Integrity failure: ${error.message}`);
    } else {
      console.error(error instanceof Error ? error.stack : String(error));
    }
    process.exitCode = 1;
  } finally {
    await mf.dispose();
  }
}
