import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { refuseIfPlanPathExists } from "../tools/wordpress-hydration/apply-cli.ts";
import { sha256 } from "../tools/wordpress-hydration/core.ts";

function withTempDir<T>(fn: (dir: string) => T): T {
  const dir = mkdtempSync(path.join(tmpdir(), "hydration-plan-immutability-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("first write to a fresh path is allowed (no existing file to refuse)", () => {
  withTempDir((dir) => {
    const out = path.join(dir, "new-plan.json");
    assert.doesNotThrow(() => refuseIfPlanPathExists(out));
  });
});

test("second generation to the same path refuses", () => {
  withTempDir((dir) => {
    const out = path.join(dir, "plan.json");
    writeFileSync(out, "original bytes");
    assert.throws(() => refuseIfPlanPathExists(out), /refusing to overwrite existing plan/);
  });
});

test("refusal message reports the existing file's real SHA-256", () => {
  withTempDir((dir) => {
    const out = path.join(dir, "plan.json");
    const bytes = "frozen plan bytes";
    writeFileSync(out, bytes);
    const expectedSha = sha256(Buffer.from(bytes));
    assert.throws(() => refuseIfPlanPathExists(out), new RegExp(expectedSha));
  });
});

test("existing plan bytes are unchanged after a refused regeneration attempt", () => {
  withTempDir((dir) => {
    const out = path.join(dir, "plan.json");
    const original = "frozen plan bytes — must survive";
    writeFileSync(out, original);
    assert.throws(() => refuseIfPlanPathExists(out));
    assert.equal(readFileSync(out, "utf8"), original);
  });
});

test("existing sidecar .sha256 is untouched by a refused regeneration attempt", () => {
  withTempDir((dir) => {
    const out = path.join(dir, "plan.json");
    const sidecar = `${out}.sha256`;
    writeFileSync(out, "frozen plan bytes");
    const sidecarContents = `${sha256(Buffer.from("frozen plan bytes"))}  plan.json\n`;
    writeFileSync(sidecar, sidecarContents);
    assert.throws(() => refuseIfPlanPathExists(out));
    assert.equal(readFileSync(sidecar, "utf8"), sidecarContents);
  });
});

test("a distinct new path succeeds even when a sibling plan already exists", () => {
  withTempDir((dir) => {
    const existing = path.join(dir, "plan-a.json");
    const fresh = path.join(dir, "plan-b.json");
    writeFileSync(existing, "plan a bytes");
    assert.doesNotThrow(() => refuseIfPlanPathExists(fresh));
  });
});

test("deterministic plan bytes still produce a deterministic SHA-256", () => {
  const bytesA = Buffer.from(JSON.stringify({ a: 1, b: [1, 2, 3] }));
  const bytesB = Buffer.from(JSON.stringify({ a: 1, b: [1, 2, 3] }));
  assert.equal(sha256(bytesA), sha256(bytesB));
});
