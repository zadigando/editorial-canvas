import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createReadClient } from "./read-client.ts";
import { runProbe } from "./probe.ts";
import { SAMPLE, SOURCE_SITE } from "./sample.ts";

if (process.argv.length > 2)
  throw new Error("No CLI overrides: the probe uses the reviewed fixed eight-post sample");
const result = await runProbe(
  createReadClient({ baseUrl: SOURCE_SITE }),
  SAMPLE,
  new Date().toISOString(),
);
// Generated untrusted JSON only. Never serve, render or import these files in the app.
const output = resolve(import.meta.dirname, "../../.content-probe");
await mkdir(output, { recursive: true });
await writeFile(resolve(output, "raw-staging.json"), JSON.stringify(result.raw, null, 2) + "\n");
await writeFile(resolve(output, "report.json"), JSON.stringify(result.report, null, 2) + "\n");
console.log(
  JSON.stringify(
    {
      ...result.report.summary,
      snapshotValid: result.report.domainSnapshot.valid,
      assemblies: result.report.articleAssemblies.map((item) => ({
        postId: item.postId,
        status: item.status,
        ...("readiness" in item
          ? {
              valid: item.valid,
              readiness: item.readiness.state,
              diagnostics: item.readiness.diagnostics.length,
              publication: item.publication,
              deliverable: item.deliverable,
            }
          : {}),
      })),
      bodies: result.report.bodyNormalizations.map(({ postId, result }) => ({
        postId,
        status: result.status,
        blocks: result.document?.blocks.length ?? 0,
        images: result.document?.blocks.filter((b) => b.type === "image").length ?? 0,
        embeds: result.document?.blocks.filter((b) => b.type === "embed").length ?? 0,
        diagnostics: result.diagnostics.length,
      })),
      report: ".content-probe/report.json",
      rawStaging: ".content-probe/raw-staging.json",
    },
    null,
    2,
  ),
);
if (result.report.diagnostics.some((item) => item.severity === "error")) process.exitCode = 1;
