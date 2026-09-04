import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// Absolute_privacy_rule regression: a CPF must never appear anywhere in
// the repository this SEO pass could plausibly touch. The CNPJ
// (07.242.273/0001-91) is allowed and expected; a CPF has the shape
// ###.###.###-## (11 digits, dash before the last two) instead of the
// CNPJ's ##.###.###/####-## (14 digits, slash before the last block).
const CPF_PATTERN = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/;

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  "graphify-out",
  ".output",
  ".wrangler",
  "dist",
  ".content-probe",
]);
const TEXT_EXTENSIONS = new Set([".ts", ".tsx", ".md", ".json", ".txt", ".css", ".html"]);

function walk(dir: string, files: string[]): string[] {
  for (const entry of readdirSync(dir)) {
    if (IGNORED_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const stats = statSync(full);
    if (stats.isDirectory()) walk(full, files);
    else if (TEXT_EXTENSIONS.has(entry.slice(entry.lastIndexOf(".")))) files.push(full);
  }
  return files;
}

test("no CPF pattern exists anywhere in the repository's tracked text files", () => {
  const root = new URL("..", import.meta.url).pathname;
  const files = walk(root, []);
  assert.ok(files.length > 50, "sanity check: repo walk should find a substantial file set");
  const offenders: string[] = [];
  for (const file of files) {
    const content = readFileSync(file, "utf8");
    if (CPF_PATTERN.test(content)) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});

test("the CNPJ remains present and correctly formatted (sanity check the pattern itself is not over-broad)", () => {
  const siteConfig = readFileSync(new URL("../src/config/site.ts", import.meta.url), "utf8");
  assert.match(siteConfig, /07\.242\.273\/0001-91/);
  assert.doesNotMatch(siteConfig, CPF_PATTERN);
});
