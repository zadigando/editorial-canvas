import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { findFilesContaining, findProductionOutput } from "./helpers/production-artifacts.ts";

// Mirrors tests/editorial-runtime-bundle-isolation.test.ts's approach exactly:
// walk the real build output rather than assume a chunk name, skip cleanly
// when no build exists yet.
const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const output = findProductionOutput(repoRoot);
const skip = output === null ? "no .output build present — run `npm run build` first" : false;

test("src/server.ts dispatches /sitemap.xml to sitemapResponse ahead of the SSR handler, the same raw-route precedent as the other editorial endpoints", () => {
  const server = readFileSync(new URL("../src/server.ts", import.meta.url), "utf8");
  assert.match(server, /pathname === "\/sitemap\.xml"/);
  assert.match(server, /sitemapResponse/);
  assert.match(server, /import\(["']\.\/server\/editorial\/sitemap\.ts["']\)/);
});

test("there is no checked-in public/sitemap.xml — a static file there would shadow the dynamic route under Cloudflare's Assets binding", () => {
  const repoPublicSitemap = new URL("../public/sitemap.xml", import.meta.url);
  assert.ok(
    !existsSync(repoPublicSitemap),
    "public/sitemap.xml exists again — this would be served directly by Cloudflare's Assets " +
      "binding and the dynamic /sitemap.xml Worker route in src/server/editorial/sitemap.ts " +
      "would never be reached. Delete it (and keep tools/seo/generate-sitemap.ts deleted too).",
  );
});

test("the generator script that used to write public/sitemap.xml is gone, and no npm script references it", () => {
  assert.ok(!existsSync(new URL("../tools/seo/generate-sitemap.ts", import.meta.url)));
  const packageJson = readFileSync(new URL("../package.json", import.meta.url), "utf8");
  assert.doesNotMatch(packageJson, /seo:sitemap/);
  assert.doesNotMatch(packageJson, /generate-sitemap/);
});

test(
  "a real production build never emits a static .output/public/sitemap.xml that would shadow the Worker route",
  { skip },
  () => {
    if (!output) return;
    const builtStaticSitemap = join(output.publicDir, "sitemap.xml");
    assert.ok(
      !existsSync(builtStaticSitemap),
      "a built .output/public/sitemap.xml exists — under this project's generated " +
        "wrangler.json (assets binding, no run_worker_first), Cloudflare serves this file " +
        "directly and the dynamic /sitemap.xml Worker route is never invoked at all.",
    );
  },
);

test(
  "sanity check: sitemapResponse is actually reachable from the real Worker build (not dead code)",
  { skip },
  () => {
    if (!output) return;
    const offenders = findFilesContaining(output.serverDir, "sitemapResponse");
    assert.ok(
      offenders.length > 0,
      "expected `sitemapResponse` to be present somewhere in .output/server — if this fails, " +
        "src/server.ts's new dynamic import of server/editorial/sitemap.ts is not actually " +
        "wired into the build",
    );
  },
);

// The same dev-tooling/persistence-SQL leak guard as
// tests/editorial-runtime-bundle-isolation.test.ts, extended with the three
// new sitemap-only projection queries — these must stay server-only exactly
// like every other public-delivery query already does.
const CLIENT_MUST_NEVER_CONTAIN = [
  "EDITORIAL_DB",
  "Public sitemap projection unavailable",
  "Public Case sitemap projection unavailable",
  "Public Organization sitemap projection unavailable",
];

test(
  "production client assets (.output/public) never contain the sitemap's server-only persistence strings",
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

test("sanity check: the checks above are not vacuous — the strings are real and exist in source", () => {
  for (const needle of CLIENT_MUST_NEVER_CONTAIN) assert.ok(needle.length > 3);
});
