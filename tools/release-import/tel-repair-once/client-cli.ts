#!/usr/bin/env -S node --experimental-strip-types
/**
 * LOCAL OPERATOR CLIENT for the temporary contact-tel-link repair Worker
 * bridge (worker.ts, deployed as mm-editorial-release-tel-repair-once).
 * This file never deploys or deletes the Worker; it only talks to an
 * already-deployed one over authenticated HTTPS. See README.md in this
 * directory for the full intended operator flow.
 *
 * Resolves the exact 23 batch target IDs LOCALLY via the existing, already-
 * approved loadBatchIdentity() (never sends a Gmail message ID or any body/
 * contact text — only {sequence, contentId} plus a digest of that array).
 *
 *   node client-cli.ts dry-run --worker-url <https://...workers.dev> \
 *     [--token-file <path>] [--identity <path>...]
 *
 *   node client-cli.ts apply   --worker-url <https://...workers.dev> \
 *     [--token-file <path>] [--identity <path>...]
 *
 * The bearer token is read from RELEASE_TEL_REPAIR_TOKEN in the
 * environment, or from --token-file (a private, gitignored local file) —
 * never as a plain command-line argument.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { resolve } from "node:path";
import { loadBatchIdentity, BatchIdentitySourceError } from "../batch-identity.ts";
import {
  validateTargetSet,
  CONFIRM_APPLY_TOKEN,
  type RepairRequestBody,
  type RepairResponseBody,
} from "./protocol.ts";
import type { RepairItemResult } from "../repair-tel-links-core.ts";

type Args = {
  mode: "dry-run" | "apply" | null;
  workerUrl: string | null;
  tokenFile: string | null;
  identityPaths: string[];
};

function parseArgs(argv: readonly string[]): Args {
  const mode = (argv[0] as Args["mode"]) ?? null;
  let workerUrl: string | null = null;
  let tokenFile: string | null = null;
  const identityPaths: string[] = [];
  for (let i = 1; i < argv.length; i++) {
    if (argv[i] === "--worker-url") workerUrl = argv[++i] ?? null;
    else if (argv[i] === "--token-file") tokenFile = argv[++i] ?? null;
    else if (argv[i] === "--identity") identityPaths.push(argv[++i] ?? "");
  }
  return { mode, workerUrl, tokenFile, identityPaths };
}

function readToken(tokenFile: string | null): string {
  if (tokenFile) return readFileSync(resolve(tokenFile), "utf8").trim();
  const fromEnv = process.env["RELEASE_TEL_REPAIR_TOKEN"];
  if (fromEnv?.trim()) return fromEnv.trim();
  throw new Error(
    "No bearer token available — set RELEASE_TEL_REPAIR_TOKEN in the environment or pass --token-file <path>.",
  );
}

function usageAndExit(): never {
  console.error(
    "Usage: client-cli.ts <dry-run|apply> --worker-url <https://...workers.dev> [--token-file <path>] [--identity <path>...]",
  );
  process.exitCode = 1;
  throw new Error("usage");
}

function summarizeLine(item: RepairItemResult): string {
  switch (item.status) {
    case "missing":
      return `[seq ${item.sequence}] ${item.contentId}: MISSING (no draft found)`;
    case "no-change":
      return (
        `[seq ${item.sequence}] ${item.contentId}: no-change ` +
        `(v${item.draftVersion}, eligible=${item.eligibleTelLines}, ` +
        `already-linked=${item.alreadyLinkedTelLines}, invalid=${item.invalidTelLines.length})`
      );
    case "would-change":
    case "changed":
      return (
        `[seq ${item.sequence}] ${item.contentId}: ${item.status} ` +
        `(v${item.draftVersion}, eligible=${item.eligibleTelLines}, ` +
        `already-linked=${item.alreadyLinkedTelLines}, changed=${item.changedTelLines}, ` +
        `invalid=${item.invalidTelLines.length}, new hrefs=[${item.newHrefs.join(", ")}], ` +
        `structurally-equivalent-otherwise=${item.byteStructurallyEquivalentOtherwise})`
      );
    case "save-failed":
      return `[seq ${item.sequence}] ${item.contentId}: SAVE-FAILED — ${item.reason}`;
  }
}

/** True iff nothing in this run's results should fail the CLI's exit code
 * for its mode — a dry-run's "would-change" is expected and fine. */
function isClean(items: readonly RepairItemResult[]): boolean {
  return items.every((item) => {
    if (item.status === "missing" || item.status === "save-failed") return false;
    if (item.invalidTelLines.length > 0) return false;
    if (
      (item.status === "would-change" || item.status === "changed") &&
      !item.byteStructurallyEquivalentOtherwise
    )
      return false;
    return true;
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.mode || !["dry-run", "apply"].includes(args.mode)) usageAndExit();
  if (!args.workerUrl) usageAndExit();

  const token = readToken(args.tokenFile);
  const repoRoot = new URL("../../../", import.meta.url).pathname;
  const candidatePaths = (
    args.identityPaths.length
      ? args.identityPaths
      : [
          path.join(repoRoot, ".content-release-import", "apply-ledger.json"),
          path.join(repoRoot, ".content-release-import", "final-phase1-report.json"),
          path.join(repoRoot, ".content-release-import", "gold-validation-report.json"),
          path.join(repoRoot, ".content-release-import", "report.json"),
        ]
  ).map((p) => resolve(p));
  const targets = loadBatchIdentity(candidatePaths);

  const validated = await validateTargetSet(targets);
  if (!validated.ok) {
    console.error(`Local target-set validation failed: ${validated.reason}`);
    process.exitCode = 1;
    return;
  }

  const body: RepairRequestBody = {
    targets: validated.value.targets,
    expectedDigest: validated.value.digest,
    ...(args.mode === "apply" ? { confirm: CONFIRM_APPLY_TOKEN } : {}),
  };

  const response = await fetch(new URL(`/${args.mode}`, args.workerUrl), {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = (await response.json().catch(() => null)) as RepairResponseBody | null;
  if (!result) {
    console.error(`Worker returned a non-JSON response (HTTP ${response.status}).`);
    process.exitCode = 1;
    return;
  }
  if (!result.ok) {
    console.error(`Worker rejected the request: ${result.reason}`);
    process.exitCode = 1;
    return;
  }

  console.log(`MM EDITORIAL — CONTACT TEL LINK REPAIR (${result.mode.toUpperCase()}, REMOTE)`);
  console.log("=".repeat(70));
  console.log(`Target-set digest: ${result.targetDigest}`);
  console.log(`Batch size: ${result.items.length} targets`);
  for (const item of result.items) console.log(summarizeLine(item));
  const counts = result.items.reduce<Record<string, number>>((acc, item) => {
    acc[item.status] = (acc[item.status] ?? 0) + 1;
    return acc;
  }, {});
  console.log("");
  console.log(
    `Totals: ${Object.entries(counts)
      .map(([status, count]) => `${status}=${count}`)
      .join(" ")}`,
  );

  if (!isClean(result.items)) {
    console.error(
      "One or more items are missing, invalid, structurally-inequivalent, or save-failed — see above.",
    );
    process.exitCode = 1;
    return;
  }
  console.log(
    result.mode === "dry-run"
      ? "Dry-run clean. Nothing was mutated."
      : "Apply completed cleanly. Re-run dry-run to confirm no remaining changes.",
  );
}

// Only run when executed directly — never as a side effect of a test
// dynamically importing this module.
const isMainModule = process.argv[1]?.endsWith("client-cli.ts") ?? false;
if (isMainModule) {
  await main().catch((error) => {
    if (error instanceof BatchIdentitySourceError) {
      console.error(`Batch identity resolution failed: ${error.message}`);
    } else if (error instanceof Error && error.message !== "usage") {
      console.error(error.stack ?? error.message);
    }
    process.exitCode ||= 1;
  });
}
