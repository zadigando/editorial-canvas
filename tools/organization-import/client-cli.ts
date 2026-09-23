#!/usr/bin/env -S node --experimental-strip-types
/**
 * LOCAL OPERATOR CLIENT for the Phase 2A Organization import Worker
 * (worker.ts, deployed manually as mm-editorial-organization-import-once).
 * Never deploys, configures or deletes the Worker; only talks to an
 * already-deployed one over authenticated HTTPS.
 *
 *   npm run organizations:import:preflight -- --worker-url <url> [--token-file <path>]
 *   npm run organizations:import:apply -- --worker-url <url> \
 *     --confirm <manifest-sha> --confirm-logo-rights <manifest-sha> [--token-file <path>]
 *   npm run organizations:import:postflight -- --worker-url <url> \
 *     --confirm <manifest-sha> [--token-file <path>]
 *
 * Optional everywhere: --ledger <path> (default .content-organization-import/ledger.json).
 *
 * The bearer token comes from ORGANIZATION_IMPORT_TOKEN in the environment or
 * a private --token-file — never a plain argument. There is no database,
 * bucket, or environment override, no --skip-preflight, no publish mode, and
 * no way to accept the current live state as the baseline after the fact.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  productionConfigProblems,
  readTrackedWorkerConfig,
  workerUrlProblem,
  type ImportWorkerConfig,
} from "./config.ts";
import { checkLocalAssets, REPO_ROOT } from "./local-assets.ts";
import { CREATE_ROWS, computeManifestSha256 } from "./manifest.ts";
import {
  appendLedgerEntry,
  DEFAULT_LEDGER_PATH,
  LedgerError,
  loadBaseline,
  loadLedger,
  saveBaseline,
} from "./ledger.ts";
import {
  baselineFingerprint,
  encodeLogoBase64,
  type ApplyOneRequestBody,
  type ApplyOneResponseBody,
  type PostflightRequestBody,
  type PostflightResponseBody,
  type PreflightResponseBody,
} from "./protocol.ts";

export type ClientMode = "preflight" | "apply" | "postflight";

export type ClientOptions = {
  mode: ClientMode;
  workerUrl: string;
  token: string;
  confirm: string | null;
  confirmLogoRights: string | null;
  ledgerPath: string;
  repoRoot?: string;
  fetchImpl?: typeof fetch;
  readConfig?: () => ImportWorkerConfig;
  log?: (line: string) => void;
  now?: () => string;
};

class StopError extends Error {}

/** Returns the process exit code. Never prints the token. */
export async function runClient(options: ClientOptions): Promise<number> {
  const log = options.log ?? ((line: string) => console.log(line));
  const fetchImpl = options.fetchImpl ?? fetch;
  const stop = (message: string): never => {
    throw new StopError(message);
  };

  try {
    // --- Local gates: nothing below contacts production until all pass. ---
    const configProblems = productionConfigProblems(
      (options.readConfig ?? readTrackedWorkerConfig)(),
    );
    if (configProblems.length)
      stop(`Production config guard failed:\n  - ${configProblems.join("\n  - ")}`);
    const urlProblem = workerUrlProblem(options.workerUrl);
    if (urlProblem) stop(urlProblem);

    const manifestSha256 = await computeManifestSha256();
    log(`Manifest SHA-256: ${manifestSha256}`);
    if (options.mode !== "preflight" && options.confirm !== manifestSha256)
      stop(`--confirm must equal the manifest SHA-256 exactly (${manifestSha256}).`);
    if (options.mode === "apply" && options.confirmLogoRights !== manifestSha256)
      stop(
        "--confirm-logo-rights <manifest-sha> is required: it records that the operator confirms usage rights and the approved accessible descriptions for all 21 logos.",
      );

    const assets = await checkLocalAssets(options.repoRoot ?? REPO_ROOT);
    if (!assets.ok) stop(`Local logo preflight failed:\n  - ${assets.problems.join("\n  - ")}`);
    log(`Local logo preflight: ${CREATE_ROWS.length}/${CREATE_ROWS.length} assets verified.`);
    const logos = assets.ok ? assets.logos : new Map();

    const ledgerPath = path.resolve(options.ledgerPath);
    loadLedger(ledgerPath, manifestSha256);

    const post = async <T>(route: string, body: unknown): Promise<T> => {
      let response: Response;
      try {
        response = await fetchImpl(new URL(route, options.workerUrl), {
          method: "POST",
          headers: { authorization: `Bearer ${options.token}`, "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      } catch {
        // A lost response is safe: re-running apply reconciles live state.
        return stop(
          `No response from the Worker for ${route} — stopping. Re-run the same command; live state will be reconciled, never duplicated.`,
        );
      }
      const payload = (await response.json().catch(() => null)) as T | null;
      if (!payload) stop(`Worker returned a non-JSON response (HTTP ${response.status}).`);
      return payload!;
    };

    const printFailure = (label: string, result: { reason: string; blockers?: string[] }) => {
      log(`${label}: ${result.reason}`);
      for (const blocker of result.blockers ?? []) log(`  BLOCKER ${blocker}`);
    };

    const preflight = async () => {
      const result = await post<PreflightResponseBody>("/preflight", { manifestSha256 });
      if (!result.ok) {
        printFailure("PREFLIGHT FAILED", result);
        return null;
      }
      log("PLAN:");
      for (const line of result.plan) {
        const target = "name" in line ? line.name : line.sourceBrandId;
        const extra =
          "mediaId" in line
            ? line.mediaId
            : "detail" in line
              ? line.detail
              : "contentId" in line
                ? line.contentId
                : "";
        log(`  ${line.action.padEnd(16)} ${target}${extra ? `  ${extra}` : ""}`);
      }
      for (const blocker of result.blockers) log(`  BLOCKER ${blocker}`);
      log(`Baseline fingerprint: ${result.baselineFingerprint}`);
      return result;
    };

    if (options.mode === "preflight") {
      const result = await preflight();
      return result && result.blockers.length === 0 ? 0 : 1;
    }

    /** The pre-apply baseline file, re-verified against its own recorded
     * fingerprint so a corrupted or hand-edited file is never trusted. */
    const loadVerifiedBaseline = async () => {
      const file = loadBaseline(ledgerPath, manifestSha256);
      if (!file) return null;
      if ((await baselineFingerprint(file.baseline)) !== file.baselineFingerprint)
        stop(
          "The pre-apply baseline file fails its own integrity check — stopping for human review.",
        );
      return file;
    };

    if (options.mode === "postflight") {
      const file = await loadVerifiedBaseline();
      if (!file)
        stop(
          "No pre-apply baseline file next to the ledger — postflight cannot prove the 10 baseline Organizations were unaltered, and it never substitutes the current live state. Restore the baseline file, or stop for human review.",
        );
      const body: PostflightRequestBody = {
        manifestSha256,
        baseline: file!.baseline,
        ledger: loadLedger(ledgerPath, manifestSha256).entries,
      };
      const result = await post<PostflightResponseBody>("/postflight", body);
      if (!result.ok) {
        printFailure("POSTFLIGHT FAILED", result);
        return 1;
      }
      for (const item of result.verified)
        log(
          `  VERIFIED ${item.sourceBrandId}  ${item.contentId}${item.mediaId ? `  ${item.mediaId}` : ""}`,
        );
      for (const note of result.notes) log(`  NOTE ${note}`);
      log(`POSTFLIGHT OK — ${result.verified.length} operations verified; nothing was published.`);
      return 0;
    }

    // --- apply: always its own fresh preflight first; no skip exists. ---
    const pre = await preflight();
    if (!pre || pre.blockers.length) {
      log("Apply aborted: preflight did not pass. Nothing was written.");
      return 1;
    }
    const existingBaseline = await loadVerifiedBaseline();
    if (existingBaseline && existingBaseline.baselineFingerprint !== pre.baselineFingerprint)
      stop(
        "Baseline Organizations changed since the first apply run captured them — stopping for human review. Nothing was written.",
      );
    // The baseline may only be captured from the untouched initial state. If
    // any Phase 2A write already happened (a reconciled/resumed draft or FPT
    // already applied) and the file is gone, live state could already include
    // drift, so it is never re-captured — stop for human review instead.
    const touched = pre.plan.some((line) =>
      ["RECONCILED", "RESUME_CREATED", "ALREADY_APPLIED"].includes(line.action),
    );
    if (!existingBaseline && touched)
      stop(
        "No pre-apply baseline file, but live state shows Phase 2A writes already happened — refusing to re-capture a baseline from possibly-drifted live state. Restore the baseline file, or stop for human review. Nothing was written.",
      );
    if (!existingBaseline)
      saveBaseline(ledgerPath, {
        schemaVersion: 1,
        manifestSha256,
        baselineFingerprint: pre.baselineFingerprint,
        capturedAt: (options.now ?? (() => new Date().toISOString()))(),
        baseline: pre.baseline,
      });

    const applyOne = async (label: string, operation: ApplyOneRequestBody["operation"]) => {
      const body: ApplyOneRequestBody = {
        manifestSha256,
        confirmLogoRightsSha256: options.confirmLogoRights!,
        baselineFingerprint: pre.baselineFingerprint,
        operation,
      };
      const result = await post<ApplyOneResponseBody>("/apply-one", body);
      if (!result.ok) {
        printFailure(`${label} FAILED`, result);
        stop(
          "Stopping at the first failure — no later operation was attempted. Already-applied drafts were left in place.",
        );
      } else {
        // Ledger is appended ONLY after a successful Worker response.
        appendLedgerEntry(ledgerPath, result.entry);
        log(
          `  ${result.entry.action.padEnd(16)} ${label}  ${result.entry.contentId} v${result.entry.draftVersion}`,
        );
      }
    };

    for (const row of CREATE_ROWS)
      await applyOne(row.sourceBrandId, {
        kind: "create",
        sourceBrandId: row.sourceBrandId,
        logoBase64: encodeLogoBase64(logos.get(row.sourceBrandId)!.bytes),
      });
    await applyOne("brand-fpt-industrial", { kind: "update-fpt" });

    log("All 22 operations processed — running automatic postflight.");
    return runClient({ ...options, mode: "postflight" });
  } catch (error) {
    if (error instanceof StopError || error instanceof LedgerError) {
      log(error.message);
      return 1;
    }
    throw error;
  }
}

function parseArgs(argv: readonly string[]) {
  const values = new Map<string, string>();
  const known = new Set([
    "--worker-url",
    "--token-file",
    "--confirm",
    "--confirm-logo-rights",
    "--ledger",
  ]);
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i]!;
    if (known.has(arg) && argv[i + 1] !== undefined) values.set(arg, argv[++i]!);
    else throw new StopError(`Unknown or incomplete argument: ${arg}`);
  }
  return { mode: argv[0], values };
}

function readToken(tokenFile: string | undefined): string {
  if (tokenFile) return readFileSync(path.resolve(tokenFile), "utf8").trim();
  const fromEnv = process.env["ORGANIZATION_IMPORT_TOKEN"]?.trim();
  if (fromEnv) return fromEnv;
  throw new StopError(
    "No bearer token — set ORGANIZATION_IMPORT_TOKEN in the environment or pass --token-file <path>.",
  );
}

async function main(): Promise<number> {
  const { mode, values } = parseArgs(process.argv.slice(2));
  if (mode !== "preflight" && mode !== "apply" && mode !== "postflight")
    throw new StopError(
      "Usage: client-cli.ts <preflight|apply|postflight> --worker-url <url> [...]",
    );
  const workerUrl = values.get("--worker-url");
  if (!workerUrl) throw new StopError("--worker-url is required.");
  return runClient({
    mode,
    workerUrl,
    token: readToken(values.get("--token-file")),
    confirm: values.get("--confirm") ?? null,
    confirmLogoRights: values.get("--confirm-logo-rights") ?? null,
    ledgerPath: values.get("--ledger") ?? path.join(REPO_ROOT, DEFAULT_LEDGER_PATH),
  });
}

if (process.argv[1]?.endsWith(path.join("organization-import", "client-cli.ts"))) {
  process.exitCode = await main().catch((error) => {
    console.error(
      error instanceof StopError
        ? error.message
        : error instanceof Error
          ? error.message
          : String(error),
    );
    return 1;
  });
}
