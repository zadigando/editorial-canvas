import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { findFilesContaining, findProductionOutput } from "./helpers/production-artifacts.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const output = findProductionOutput(root);
const skip = output === null ? "run npm run build to inspect actual artifacts" : false;
const privateMarkers = [
  "EDITORIAL_ACCESS_ISSUER",
  "EDITORIAL_ACCESS_AUDIENCE",
  "EDITORIAL_EDITOR_EMAILS",
  "Cf-Access-Jwt-Assertion",
  "cdn-cgi/access/certs",
  "cloudflare-access:",
  "EditorialAuthenticationError",
  "EditorialAuthorizationError",
  "EditorialAuthConfigurationError",
  "createRemoteJWKSet",
  "mm-auth-test.cloudflareaccess.com",
  "editor-a@example.test",
  "createAdminOperations",
  "UPDATE article_drafts",
  "Unable to list editorial drafts",
  "Invalid published revision",
];

test(
  "auth configuration, credentials, actor construction and JWKS never reach client artifacts (including maps)",
  { skip },
  () => {
    if (!output) return;
    function inspect(dir: string) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const file = join(dir, entry.name);
        if (entry.isDirectory()) inspect(file);
        else if (/\.(?:[cm]?js|css|html|json|map)$/.test(entry.name)) {
          const text = readFileSync(file, "utf8");
          for (const marker of privateMarkers)
            assert.ok(!text.includes(marker), `${marker} leaked into ${file}`);
        }
      }
    }
    inspect(output.publicDir);
  },
);

test(
  "built Worker includes the real request credential capture, but no test signing keys",
  { skip },
  () => {
    if (!output) return;
    assert.ok(findFilesContaining(output.serverDir, "Cf-Access-Jwt-Assertion").length > 0);
    for (const marker of ["accessTestKey", "otherTestKey", "mm-auth-test.cloudflareaccess.com"]) {
      assert.deepEqual(findFilesContaining(output.serverDir, marker), []);
    }
  },
);
