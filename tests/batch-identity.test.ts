import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  SEQUENCE_1_GOLD_CONTENT_ID,
  BatchIdentitySourceError,
  resolveBatchContentIds,
  loadBatchIdentity,
} from "../tools/release-import/batch-identity.ts";
import { deterministicContentId } from "../tools/release-import/identity.ts";

test("resolveBatchContentIds: sequence 1 is always the gold ID, others use the deterministic scheme", () => {
  const items = [
    { sequence: 1, gmailMessageId: "ignored-for-seq-1" },
    { sequence: 3, gmailMessageId: "synthetic-msg-3" },
    { sequence: 2, gmailMessageId: "synthetic-msg-2" },
  ];
  const resolved = resolveBatchContentIds(items);
  assert.deepEqual(
    resolved.map((r) => r.sequence),
    [1, 2, 3],
  );
  assert.equal(resolved[0]!.contentId, SEQUENCE_1_GOLD_CONTENT_ID);
  assert.equal(resolved[1]!.contentId, deterministicContentId("synthetic-msg-2"));
  assert.equal(resolved[2]!.contentId, deterministicContentId("synthetic-msg-3"));
});

test("resolveBatchContentIds never invents an ID for a sequence it wasn't given", () => {
  const resolved = resolveBatchContentIds([{ sequence: 5, gmailMessageId: "only-one" }]);
  assert.equal(resolved.length, 1);
  assert.equal(resolved[0]!.sequence, 5);
});

function withTempDir(run: (dir: string) => void) {
  const dir = mkdtempSync(path.join(tmpdir(), "mm-batch-identity-"));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("loadBatchIdentity prefers a ledger file (direct contentId, no hashing) when present", () => {
  withTempDir((dir) => {
    const ledgerPath = path.join(dir, "apply-ledger.json");
    writeFileSync(
      ledgerPath,
      JSON.stringify({
        schemaVersion: 1,
        entries: [
          { sequence: 2, contentId: "release-import:synthetic-ledger-2" },
          { sequence: 3, contentId: "release-import:synthetic-ledger-3" },
        ],
      }),
    );
    const resolved = loadBatchIdentity([ledgerPath]);
    assert.deepEqual(
      resolved.map((r) => [r.sequence, r.contentId]),
      [
        [1, SEQUENCE_1_GOLD_CONTENT_ID],
        [2, "release-import:synthetic-ledger-2"],
        [3, "release-import:synthetic-ledger-3"],
      ],
    );
  });
});

test("loadBatchIdentity falls back to a Phase 1 report shape when no ledger is found", () => {
  withTempDir((dir) => {
    const missingLedger = path.join(dir, "apply-ledger.json");
    const reportPath = path.join(dir, "final-phase1-report.json");
    writeFileSync(
      reportPath,
      JSON.stringify({
        items: [
          { sequence: 1, gmailMessageId: "synthetic-gold" },
          { sequence: 2, gmailMessageId: "synthetic-report-2" },
        ],
      }),
    );
    const resolved = loadBatchIdentity([missingLedger, reportPath]);
    assert.deepEqual(
      resolved.map((r) => r.sequence),
      [1, 2],
    );
    assert.equal(resolved[0]!.contentId, SEQUENCE_1_GOLD_CONTENT_ID);
    assert.equal(resolved[1]!.contentId, deterministicContentId("synthetic-report-2"));
  });
});

test("loadBatchIdentity throws a precise error naming what was tried when nothing usable exists", () => {
  withTempDir((dir) => {
    const missing = path.join(dir, "does-not-exist.json");
    assert.throws(
      () => loadBatchIdentity([missing]),
      (error: unknown) => {
        assert.ok(error instanceof BatchIdentitySourceError);
        assert.match(error.message, /does-not-exist\.json/);
        return true;
      },
    );
  });
});
