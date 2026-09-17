#!/usr/bin/env -S node --experimental-strip-types
/**
 * ONE-SHOT REPAIR — converts already-canonical press-contact "Tel: <phone>"
 * paragraphs from plain text into canonical `tel:` links across the known
 * 23-item Release import batch. Default mode is --dry-run (non-mutating);
 * --apply is the one mutation-capable mode, and even then only ever writes
 * through the existing optimistic-concurrency draft save path — never raw
 * SQL, never a published revision, never a publish.
 *
 * LOCAL EXECUTION ONLY: this file wires repair-tel-links-core.ts's
 * injectable RepairServices seam to a Miniflare-emulated LOCAL D1 — same
 * pattern as apply-cli.ts. It never touches a production Cloudflare
 * binding.
 *
 * This is one of the few files under tools/release-import/** that imports
 * src/server/editorial/{persistence,runtime,db}/** as executable VALUES
 * (not just types) — see tests/release-import.test.ts's import-safety
 * tests for the enforced boundary.
 *
 *   npm run releases:import:repair-tel-links -- [--dry-run|--apply]
 *     [--persist <dir>] [--identity <path>...]
 */
import path from "node:path";
import { resolve } from "node:path";
import { Miniflare } from "miniflare";
import { loadBatchIdentity, BatchIdentitySourceError } from "./batch-identity.ts";
import { runContactTelRepair, type RepairItemResult } from "./repair-tel-links-core.ts";
import { applyMigrations, loadMigrationsFromDisk } from "../../src/server/editorial/db/migrate.ts";
import type { D1Database } from "../../src/server/editorial/db/d1-types.ts";
import { createEditorialServices } from "../../src/server/editorial/runtime/services.ts";

function parseArgs(argv: readonly string[]) {
  let mode: "dry-run" | "apply" = "dry-run";
  let persist: string | null = null;
  const identityPaths: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--dry-run") mode = "dry-run";
    else if (argv[i] === "--apply") mode = "apply";
    else if (argv[i] === "--persist") persist = argv[++i] ?? null;
    else if (argv[i] === "--identity") identityPaths.push(argv[++i] ?? "");
  }
  return { mode, persist, identityPaths };
}

function summarizeLine(item: RepairItemResult): string {
  switch (item.status) {
    case "missing":
      return `[seq ${item.sequence}] ${item.contentId}: NOT FOUND (no draft in this D1)`;
    case "no-change":
      return (
        `[seq ${item.sequence}] ${item.contentId}: no change ` +
        `(draft v${item.draftVersion}, eligible=${item.eligibleTelLines}, ` +
        `already-linked=${item.alreadyLinkedTelLines}, invalid=${item.invalidTelLines.length})`
      );
    case "would-change":
    case "changed":
      return (
        `[seq ${item.sequence}] ${item.contentId}: ${item.status} ` +
        `(draft v${item.draftVersion}, eligible=${item.eligibleTelLines}, ` +
        `already-linked=${item.alreadyLinkedTelLines}, ${item.status === "changed" ? "changed" : "would-change"}=${item.changedTelLines}, ` +
        `invalid=${item.invalidTelLines.length}, new hrefs=[${item.newHrefs.join(", ")}], ` +
        `structurally-equivalent-otherwise=${item.byteStructurallyEquivalentOtherwise})`
      );
    case "save-failed":
      return `[seq ${item.sequence}] ${item.contentId}: SAVE FAILED — ${item.reason}`;
  }
}

const { mode, persist, identityPaths } = parseArgs(process.argv.slice(2));
const repoRoot = new URL("../../", import.meta.url).pathname;
const persistDir = persist ?? path.join(repoRoot, ".wrangler", "mm-editorial-release-import-local");
const migrationsDir = path.join(repoRoot, "src/server/editorial/db/migrations");
const candidatePaths = (
  identityPaths.length
    ? identityPaths
    : [
        path.join(repoRoot, ".content-release-import", "apply-ledger.json"),
        path.join(repoRoot, ".content-release-import", "final-phase1-report.json"),
        path.join(repoRoot, ".content-release-import", "gold-validation-report.json"),
        path.join(repoRoot, ".content-release-import", "report.json"),
      ]
).map((p) => resolve(p));

const mf = new Miniflare({
  modules: true,
  cf: false,
  script: "export default { async fetch() { return new Response('repair-tel-links-local'); } }",
  d1Databases: { DB: "mm-editorial-release-import-local" },
  d1Persist: persistDir,
});

try {
  const targets = loadBatchIdentity(candidatePaths);

  const db = (await mf.getD1Database("DB")) as unknown as D1Database;
  await applyMigrations(db, loadMigrationsFromDisk(migrationsDir));
  const services = createEditorialServices(db);

  const result = await runContactTelRepair({
    services,
    targets,
    now: new Date().toISOString(),
    mode,
  });

  console.log(`MM EDITORIAL — CONTACT TEL LINK REPAIR (${mode.toUpperCase()}, LOCAL D1 ONLY)`);
  console.log("=".repeat(70));
  console.log(`Batch size: ${targets.length} known content IDs`);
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
  console.log(`Local D1 persisted at: ${persistDir}`);
  if (mode === "dry-run")
    console.log("Nothing was mutated (dry-run). Re-run with --apply to save.");
} catch (error) {
  if (error instanceof BatchIdentitySourceError) {
    console.error(`Batch identity resolution failed: ${error.message}`);
  } else {
    console.error(error instanceof Error ? error.stack : String(error));
  }
  process.exitCode = 1;
} finally {
  await mf.dispose();
}
