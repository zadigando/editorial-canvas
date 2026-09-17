import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { loadSourceBundle, SourceBundleError } from "./source.ts";
import { buildDryRunItems, unavailableDuplicateLookup } from "./build-plan.ts";
import { buildEditorialDocument } from "./build-document.ts";
import { parsePressRelease } from "./parse-pressmanager.ts";
import { compareToGoldStandard, type GoldStandardActual } from "./compare-gold.ts";
import { computeTotals, formatHumanReport, formatJsonReport } from "./report.ts";
import type { DryRunReport } from "./contracts.ts";

/**
 * Dry-run planning CLI only. This file — and every module it imports —
 * never imports anything from src/server/editorial/persistence/**,
 * src/server/editorial/admin/**, D1/R2 binding types, or wrangler. There is
 * structurally no code path here that can create/save/publish a Release,
 * upload media, or touch Cloudflare — not merely a policy choice enforced
 * by convention. Usage:
 *
 *   npm run releases:import:plan -- <source-bundle.json> [--out <report.json>] [--gold <gold-standard.json>]
 */
function parseArgs(argv: readonly string[]) {
  const positionals: string[] = [];
  let out: string | null = null;
  let gold: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--out") out = argv[++i] ?? null;
    else if (argv[i] === "--gold") gold = argv[++i] ?? null;
    else positionals.push(argv[i]!);
  }
  return { sourcePath: positionals[0], out, gold };
}

const { sourcePath, out, gold } = parseArgs(process.argv.slice(2));
if (!sourcePath) {
  console.error(
    "Usage: releases:import:plan -- <source-bundle.json> [--out <report.json>] [--gold <gold-standard.json>]",
  );
  process.exitCode = 1;
} else {
  try {
    const { bundle, sha256, facts } = loadSourceBundle(resolve(sourcePath));

    let goldActual: GoldStandardActual | null = null;
    if (gold) {
      const { readFileSync } = await import("node:fs");
      goldActual = JSON.parse(readFileSync(resolve(gold), "utf8")) as GoldStandardActual;
    }

    const items = await buildDryRunItems(bundle, unavailableDuplicateLookup);

    const goldMessage = bundle.messages.find((message) => message.sequence === 1)!;
    const goldParsed = parsePressRelease(goldMessage.body, goldMessage.subject.trim());
    const goldWarnings: string[] = [];
    let goldDocument = null;
    try {
      goldDocument = buildEditorialDocument(goldParsed.bodyBlocks, goldWarnings);
    } catch {
      goldDocument = null;
    }
    const goldStandardDiff = compareToGoldStandard(goldDocument, "", goldActual);

    const report: DryRunReport = {
      bundleIntegrity: {
        sha256,
        schemaVersion: facts.schemaVersion,
        messageCount: facts.messageCount,
        sequencesValid: facts.sequencesValid,
        uniqueGmailIds: facts.uniqueGmailIds,
        uniqueSubjects: facts.uniqueSubjects,
        goldStandardCount: facts.goldStandardCount,
        goldStandardSequence: facts.goldStandardSequence,
        allBodiesNonEmpty: facts.allBodiesNonEmpty,
      },
      goldStandardDiff,
      items,
      totals: computeTotals(items),
    };

    console.log(formatHumanReport(report));

    if (out) {
      const outPath = resolve(out);
      await mkdir(dirname(outPath), { recursive: true });
      await writeFile(outPath, formatJsonReport(report) + "\n", "utf8");
      console.log(
        `\nJSON report written to ${outPath} — remember this may contain private, real Release content: never commit it.`,
      );
    }

    if (items.some((item) => item.errors.length)) process.exitCode = 1;
  } catch (error) {
    if (error instanceof SourceBundleError) {
      console.error(`Source bundle integrity failure: ${error.message}`);
    } else {
      console.error(error instanceof Error ? error.stack : String(error));
    }
    process.exitCode = 1;
  }
}
