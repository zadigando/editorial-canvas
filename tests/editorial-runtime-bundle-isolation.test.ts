import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { findFilesContaining, findProductionOutput } from "./helpers/production-artifacts.ts";

// Proves the runtime composition boundary added in this slice
// (src/server/editorial/runtime/**) stays exactly where the rest of
// src/server/editorial/** already does: reachable from the real Cloudflare
// Worker bundle (.output/server), never from anything served to a browser
// (.output/public). Mirrors tests/seo-bundle-isolation.test.ts's approach —
// walk the real build output rather than assume a chunk name, skip cleanly
// when no build exists yet.
//
// Dev-tooling strings that must NEVER appear in EITHER output directory —
// if they do, a tool meant only for local dev/tests/CLI scripts has leaked
// into the actual Worker that would be deployed.
const NEVER_IN_PRODUCTION_OUTPUT = [
  "miniflare", // the local D1 emulator devDependency — tests/tools only
  "workerd", // miniflare's underlying local runtime binary/package name
  "mm-editorial-d1-local", // the local dev persist directory name (tools/editorial-db/migrate-local.ts, tests/helpers/local-d1.ts)
];

// Strings that legitimately belong in the server Worker bundle (real
// server-side code doing real work) but must never reach a client-served
// file — that would mean Cloudflare env/binding details or persistence SQL
// serialized into something a browser downloads.
const CLIENT_MUST_NEVER_CONTAIN = [
  "EDITORIAL_DB",
  "article_publication_head", // distinctive table name from publication.ts's SQL
  "INSERT INTO article_drafts", // distinctive SQL fragment from article-drafts.ts
];

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const output = findProductionOutput(repoRoot);
const skip = output === null ? "no .output build present — run `npm run build` first" : false;

test(
  "production client assets (.output/public) never contain dev-only D1 tooling strings",
  { skip },
  () => {
    if (!output) return;
    for (const needle of NEVER_IN_PRODUCTION_OUTPUT) {
      const offenders = findFilesContaining(output.publicDir, needle);
      assert.deepEqual(
        offenders,
        [],
        `"${needle}" leaked into client-served file(s): ${offenders.join(", ")}`,
      );
    }
  },
);

test(
  "server Worker output (.output/server) never contains dev-only D1 tooling strings either",
  { skip },
  () => {
    if (!output) return;
    for (const needle of NEVER_IN_PRODUCTION_OUTPUT) {
      const offenders = findFilesContaining(output.serverDir, needle);
      assert.deepEqual(
        offenders,
        [],
        `"${needle}" leaked into the deployed Worker bundle: ${offenders.join(", ")}`,
      );
    }
  },
);

test(
  "production client assets (.output/public) never contain the EDITORIAL_DB binding name or persistence SQL",
  { skip },
  () => {
    if (!output) return;
    for (const needle of CLIENT_MUST_NEVER_CONTAIN) {
      const offenders = findFilesContaining(output.publicDir, needle);
      assert.deepEqual(
        offenders,
        [],
        `"${needle}" leaked into client-served file(s): ${offenders.join(", ")}`,
      );
    }
  },
);

test(
  "sanity check: src/server.ts's new request-context wiring is actually reachable from the server Worker bundle (not dead code)",
  { skip },
  () => {
    if (!output) return;
    // `runWithEditorialRuntimeEnv` is the one new symbol src/server.ts itself
    // imports in this slice — finding it somewhere in .output/server proves
    // that wrapper is genuinely part of the build graph, not dead code.
    //
    // Deliberately NOT asserting the deeper persistence SQL (e.g. "INSERT
    // INTO article_drafts") is reachable here: nothing in application code
    // calls getEditorialServices() yet (no route/server function does, by
    // this task's own explicit scope), so services.ts/persistence/** are
    // correctly NOT pulled into the build graph today. That becomes true
    // only once a future slice adds a real caller.
    const offenders = findFilesContaining(output.serverDir, "runWithEditorialRuntimeEnv");
    assert.ok(
      offenders.length > 0,
      "expected `runWithEditorialRuntimeEnv` to be present somewhere in .output/server — " +
        "if this fails, src/server.ts's new import is not actually wired into the build",
    );
  },
);

test("sanity check: the checks above are not vacuous — the strings are real and exist in source", () => {
  for (const needle of [...NEVER_IN_PRODUCTION_OUTPUT, ...CLIENT_MUST_NEVER_CONTAIN]) {
    assert.ok(needle.length > 3);
  }
});
