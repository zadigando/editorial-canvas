#!/usr/bin/env -S node --experimental-strip-types
/**
 * LOCAL OPERATOR CLIENT for the temporary one-shot release-import Worker
 * bridge (worker.ts, deployed as mm-editorial-release-import-once). This
 * is the ONLY place the private source bundle/plan/ledger ever live on
 * disk — the Worker itself persists none of it (see worker.ts's own doc
 * comment). This file never deploys or deletes the Worker; it only talks
 * to an already-deployed one over authenticated HTTPS.
 *
 *   node client-cli.ts preflight --source <bundle.json> --plan <plan.json> \
 *     --ledger <ledger.json> --worker-url <https://...workers.dev> \
 *     --confirm <canonical-plan-sha256> [--token-file <path>]
 *
 *   node client-cli.ts apply     --source ... --plan ... --ledger ... \
 *     --worker-url ... --confirm ... [--token-file <path>]
 *
 *   node client-cli.ts postflight --source ... --plan ... --ledger ... \
 *     --worker-url ... --confirm ... [--token-file <path>]
 *
 * The bearer token is read from RELEASE_IMPORT_TOKEN in the environment,
 * or from --token-file (a private, gitignored local file) — never as a
 * plain command-line argument, so it never lands in shell history/process
 * listings any more than strictly unavoidable.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { loadSourceBundle, SourceBundleError } from "../source.ts";
import { loadApplyPlan, ApplyPlanError, type ApplyPlan } from "../apply-contracts.ts";
import { loadLedger, appendLedgerEntry, findLedgerEntry, LedgerError } from "../ledger.ts";
import type {
  PreflightRequestBody,
  PreflightResponseBody,
  ApplyOneRequestBody,
  ApplyOneResponseBody,
  PostflightRequestBody,
  PostflightResponseBody,
} from "./protocol.ts";

type Args = {
  mode: "preflight" | "apply" | "postflight" | null;
  source: string | null;
  plan: string | null;
  ledger: string | null;
  workerUrl: string | null;
  confirm: string | null;
  tokenFile: string | null;
};

function parseArgs(argv: readonly string[]): Args {
  const mode = (argv[0] as Args["mode"]) ?? null;
  let source: string | null = null;
  let plan: string | null = null;
  let ledger: string | null = null;
  let workerUrl: string | null = null;
  let confirm: string | null = null;
  let tokenFile: string | null = null;
  for (let i = 1; i < argv.length; i++) {
    if (argv[i] === "--source") source = argv[++i] ?? null;
    else if (argv[i] === "--plan") plan = argv[++i] ?? null;
    else if (argv[i] === "--ledger") ledger = argv[++i] ?? null;
    else if (argv[i] === "--worker-url") workerUrl = argv[++i] ?? null;
    else if (argv[i] === "--confirm") confirm = argv[++i] ?? null;
    else if (argv[i] === "--token-file") tokenFile = argv[++i] ?? null;
  }
  return { mode, source, plan, ledger, workerUrl, confirm, tokenFile };
}

function readToken(tokenFile: string | null): string {
  if (tokenFile) return readFileSync(resolve(tokenFile), "utf8").trim();
  const fromEnv = process.env["RELEASE_IMPORT_TOKEN"];
  if (fromEnv?.trim()) return fromEnv.trim();
  throw new Error(
    "No bearer token available — set RELEASE_IMPORT_TOKEN in the environment or pass --token-file <path>.",
  );
}

/** Sidecar next to the ledger recording the sequence-1 fingerprint an
 * `apply` run captured at its own preflight — read back by a later
 * standalone `postflight` invocation so it checks against THAT baseline,
 * not merely "no drift during this postflight's own preflight call". */
function sequence1FingerprintSidecarPath(ledgerPath: string): string {
  return `${ledgerPath}.sequence1-fingerprint`;
}

async function postJson<TResponse>(
  workerUrl: string,
  path: string,
  token: string,
  body: unknown,
): Promise<TResponse> {
  const response = await fetch(new URL(path, workerUrl), {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => null)) as TResponse | null;
  if (!payload) throw new Error(`Worker returned a non-JSON response (HTTP ${response.status}).`);
  return payload;
}

function usageAndExit(): never {
  console.error(
    "Usage: client-cli.ts <preflight|apply|postflight> --source <bundle.json> --plan <plan.json> --ledger <ledger.json> --worker-url <url> --confirm <sha256> [--token-file <path>]",
  );
  process.exitCode = 1;
  throw new Error("usage");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.mode || !["preflight", "apply", "postflight"].includes(args.mode)) usageAndExit();
  if (!args.source || !args.plan || !args.ledger || !args.workerUrl || !args.confirm)
    usageAndExit();

  const token = readToken(args.tokenFile);
  const { bundle, sha256, facts } = loadSourceBundle(resolve(args.source));
  const plan: ApplyPlan = loadApplyPlan(resolve(args.plan));
  const ledgerPath = resolve(args.ledger);
  const ledger = loadLedger(ledgerPath);
  const sidecarPath = sequence1FingerprintSidecarPath(ledgerPath);

  const baseBody: PreflightRequestBody = {
    sourceBundle: bundle,
    sourceSha256: sha256,
    batchFacts: facts,
    plan,
    confirmSha256: args.confirm,
    ledger,
  };

  async function runPreflight(): Promise<PreflightResponseBody> {
    const result = await postJson<PreflightResponseBody>(
      args.workerUrl!,
      "/preflight",
      token,
      baseBody,
    );
    console.log("PREFLIGHT:", JSON.stringify(result, null, 2));
    if (result.ok) writeFileSync(sidecarPath, result.sequence1Fingerprint, "utf8");
    return result;
  }

  async function runPostflight(sequence1Fingerprint: string): Promise<PostflightResponseBody> {
    const body: PostflightRequestBody = {
      ...baseBody,
      ledger: loadLedger(ledgerPath),
      sequence1Fingerprint,
    };
    const result = await postJson<PostflightResponseBody>(
      args.workerUrl!,
      "/postflight",
      token,
      body,
    );
    console.log("POSTFLIGHT:", JSON.stringify(result, null, 2));
    return result;
  }

  if (args.mode === "preflight") {
    const result = await runPreflight();
    process.exitCode = result.ok && result.stoppedAtSequence === null ? 0 : 1;
    return;
  }

  if (args.mode === "postflight") {
    const sequence1Fingerprint = existsSync(sidecarPath)
      ? readFileSync(sidecarPath, "utf8").trim()
      : null;
    if (!sequence1Fingerprint) {
      console.error(
        "WARNING: no sequence-1 fingerprint sidecar found from a prior `apply` run — running a fresh /preflight and checking against THAT baseline only (this cannot detect drift that happened before this exact moment).",
      );
      const pre = await runPreflight();
      if (!pre.ok) {
        process.exitCode = 1;
        return;
      }
      const result = await runPostflight(pre.sequence1Fingerprint);
      process.exitCode = result.ok ? 0 : 1;
      return;
    }
    const result = await runPostflight(sequence1Fingerprint);
    process.exitCode = result.ok ? 0 : 1;
    return;
  }

  // mode === "apply"
  const preflight = await runPreflight();
  if (!preflight.ok) {
    console.error("Apply aborted: preflight failed.");
    process.exitCode = 1;
    return;
  }
  if (preflight.stoppedAtSequence !== null) {
    console.error(
      `Apply aborted: preflight found a stop condition at sequence ${preflight.stoppedAtSequence}: ${preflight.stopReason}`,
    );
    process.exitCode = 1;
    return;
  }

  const items = [...plan.items].sort((a, b) => a.sequence - b.sequence);
  for (const item of items) {
    const currentLedger = loadLedger(ledgerPath);
    if (findLedgerEntry(currentLedger, item.sequence)) {
      console.log(`Sequence ${item.sequence}: already in local ledger — skipping.`);
      continue;
    }
    const requestBody: ApplyOneRequestBody = {
      ...baseBody,
      ledger: currentLedger,
      sequence: item.sequence,
      sequence1Fingerprint: preflight.sequence1Fingerprint,
    };
    const result = await postJson<ApplyOneResponseBody>(
      args.workerUrl!,
      "/apply-one",
      token,
      requestBody,
    );
    if (!result.ok) {
      console.error(`Sequence ${item.sequence} FAILED: ${result.reason}`);
      console.error("Stopping — no further sequences will be attempted.");
      process.exitCode = 1;
      return;
    }
    if (result.status === "skip") {
      console.log(`Sequence ${item.sequence}: Worker reports already applied — skipping.`);
      continue;
    }
    // status === "applied" | "reconciled" — append the returned entry to
    // the LOCAL ledger ONLY after a successful response, never before.
    appendLedgerEntry(ledgerPath, result.entry);
    console.log(
      `Sequence ${item.sequence}: ${result.status} (contentId ${result.entry.contentId}).`,
    );
  }

  console.log("All sequences processed — running automatic postflight.");
  const post = await runPostflight(preflight.sequence1Fingerprint);
  process.exitCode = post.ok ? 0 : 1;
}

// Only run when executed directly — never as a side effect of a test
// dynamically importing this module (which may do so to exercise the full
// CLI against an in-process Worker fetch handler, with process.argv[1]
// deliberately set to satisfy this guard).
const isMainModule = process.argv[1]?.endsWith("client-cli.ts") ?? false;
if (isMainModule) {
  await main().catch((error) => {
    if (
      error instanceof SourceBundleError ||
      error instanceof ApplyPlanError ||
      error instanceof LedgerError
    ) {
      console.error(`Integrity failure: ${error.message}`);
    } else if (error instanceof Error && error.message !== "usage") {
      console.error(error.stack ?? error.message);
    }
    process.exitCode ||= 1;
  });
}
