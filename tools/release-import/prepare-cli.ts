import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { loadSourceBundle, SourceBundleError } from "./source.ts";
import { loadMmEditorialSept2026Batch } from "./batch-contract.ts";
import { loadCmsSnapshot, CmsSnapshotError, type CmsSnapshot } from "./cms-snapshot.ts";
import { buildApplyPlan, planSha256 } from "./prepare.ts";

/**
 * PREPARE-only CLI. Produces a private, gitignored apply plan for every
 * sequence except sequence 1 (see prepare.ts) — never mutates anything,
 * never touches D1/R2/Cloudflare. Deliberately does not import anything
 * under src/server/editorial/** — see tests/release-import.test.ts's
 * import-safety test.
 *
 *   npm run releases:import:prepare -- <source-bundle.json> \
 *     --out <private-plan.json> [--cms-snapshot <snapshot.json>] \
 *     [--batch mm-editorial-sept-2026]
 *
 * --cms-snapshot is what lets sequence-1 protection be provable later at
 * apply time (see apply-core.ts) — without it, the plan still builds, but
 * `sequence1.expectedContentId` stays null and apply refuses to run.
 */
function parseArgs(argv: readonly string[]) {
  const positionals: string[] = [];
  let out: string | null = null;
  let cmsSnapshot: string | null = null;
  let batch: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--out") out = argv[++i] ?? null;
    else if (argv[i] === "--cms-snapshot") cmsSnapshot = argv[++i] ?? null;
    else if (argv[i] === "--batch") batch = argv[++i] ?? null;
    else positionals.push(argv[i]!);
  }
  return { sourcePath: positionals[0], out, cmsSnapshot, batch };
}

const { sourcePath, out, cmsSnapshot, batch } = parseArgs(process.argv.slice(2));
if (!sourcePath || !out) {
  console.error(
    "Usage: releases:import:prepare -- <source-bundle.json> --out <private-plan.json> [--cms-snapshot <snapshot.json>] [--batch mm-editorial-sept-2026]",
  );
  process.exitCode = 1;
} else if (batch !== null && batch !== "mm-editorial-sept-2026") {
  console.error(
    `Unknown --batch "${batch}" — the only recognized value is "mm-editorial-sept-2026".`,
  );
  process.exitCode = 1;
} else {
  try {
    const { bundle, sha256, facts } =
      batch === "mm-editorial-sept-2026"
        ? loadMmEditorialSept2026Batch(resolve(sourcePath))
        : loadSourceBundle(resolve(sourcePath));

    let snapshot: CmsSnapshot | null = null;
    if (cmsSnapshot) snapshot = loadCmsSnapshot(resolve(cmsSnapshot));

    const now = new Date().toISOString();
    const plan = await buildApplyPlan(bundle, sha256, facts, now, snapshot);
    const sha = planSha256(plan);

    const outPath = resolve(out);
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, JSON.stringify(plan, null, 2) + "\n", "utf8");

    const blocked = plan.items.filter((item) => item.status === "BLOCKED");
    const withCover = plan.items.filter((item) => item.cover !== null);
    const needsReview = plan.items.filter((item) => item.cover?.accessibilityReviewRequired);
    const byTemplate = plan.items.reduce<Record<string, number>>((counts, item) => {
      counts[item.template] = (counts[item.template] ?? 0) + 1;
      return counts;
    }, {});

    console.log("MM EDITORIAL — RELEASE IMPORT PREPARE (Phase 2, no mutation)");
    console.log("=".repeat(70));
    console.log(`Source SHA-256: ${sha256}`);
    console.log(`Plan SHA-256:   ${sha}`);
    console.log(
      `Candidate sequences: ${plan.expectedSequences.length} (${plan.expectedSequences[0]}..${plan.expectedSequences[plan.expectedSequences.length - 1]})`,
    );
    console.log(
      `Sequence 1: "${plan.sequence1.title}" — expectedContentId=${plan.sequence1.expectedContentId ?? "UNRESOLVED (no --cms-snapshot supplied — apply will refuse to run)"}`,
    );
    console.log(
      `Template distribution: ${Object.entries(byTemplate)
        .map(([template, count]) => `${template}=${count}`)
        .join(" ")}`,
    );
    console.log(`Items with a proposed cover: ${withCover.length} / ${plan.items.length}`);
    console.log(
      `Items with no related image (cover=null): ${plan.items.length - withCover.length}`,
    );
    console.log(
      `Proposed covers needing accessibility review (still unconfirmed): ${needsReview.length}`,
    );
    console.log(
      `BLOCKED items: ${blocked.length ? blocked.map((item) => item.sequence).join(", ") : "none"}`,
    );
    console.log("");
    console.log(`Plan written to ${outPath} — private, gitignored, never commit this file.`);
  } catch (error) {
    if (error instanceof SourceBundleError || error instanceof CmsSnapshotError) {
      console.error(`Integrity failure: ${error.message}`);
    } else {
      console.error(error instanceof Error ? error.stack : String(error));
    }
    process.exitCode = 1;
  }
}
