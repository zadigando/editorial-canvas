import assert from "node:assert/strict";
import { test } from "node:test";
import { parseArgs, scopeToOnly, scopeToOnlyIds } from "../tools/wordpress-hydration/apply-cli.ts";

const SHA = "c".repeat(64);

test("apply requires --confirm-plan", () => {
  assert.throws(() => parseArgs(["apply", "--plan", "p.json", "--max-operations", "5"]), /requires --confirm-plan/);
});

test("apply requires --max-operations", () => {
  assert.throws(() => parseArgs(["apply", "--plan", "p.json", "--confirm-plan", SHA]), /explicit --max-operations/);
});

test("--confirm-plan must be a full 64-hex SHA-256, never a prefix", () => {
  assert.throws(() => parseArgs(["apply", "--plan", "p.json", "--confirm-plan", "abc123", "--max-operations", "5"]), /64-hex/);
});

test("dry-run/verify/postflight require --plan", () => {
  assert.throws(() => parseArgs(["dry-run"]), /requires --plan/);
  assert.throws(() => parseArgs(["verify"]), /requires --plan/);
  assert.throws(() => parseArgs(["postflight"]), /requires --plan/);
});

test("audit/plan require --source-archive-plan-sha256, never a hardcoded default", () => {
  assert.throws(() => parseArgs(["audit"]), /source-archive-plan-sha256/);
  assert.throws(() => parseArgs(["plan", "--out", "out.json"]), /source-archive-plan-sha256/);
});

test("plan requires --out", () => {
  assert.throws(() => parseArgs(["plan", "--source-archive-plan-sha256", SHA]), /requires --out/);
});

test("unknown mode is rejected", () => {
  assert.throws(() => parseArgs(["hydrate-now"]), /usage:/);
});

test("--max-operations is bounded", () => {
  assert.throws(() => parseArgs(["apply", "--plan", "p.json", "--confirm-plan", SHA, "--max-operations", "0"]));
  assert.throws(() => parseArgs(["apply", "--plan", "p.json", "--confirm-plan", SHA, "--max-operations", "10000"]));
});

test("a valid apply invocation parses cleanly", () => {
  const args = parseArgs(["apply", "--plan", "p.json", "--confirm-plan", SHA, "--max-operations", "25"]);
  assert.equal(args.mode, "apply");
  assert.equal(args.maxOperations, 25);
  assert.equal(args.confirmPlan, SHA);
});

test("--only is parsed for a single-item canary apply", () => {
  const args = parseArgs(["apply", "--plan", "p.json", "--confirm-plan", SHA, "--max-operations", "1", "--only", "wp-post:11319"]);
  assert.equal(args.only, "wp-post:11319");
});

test("--only defaults to null when omitted", () => {
  const args = parseArgs(["dry-run", "--plan", "p.json"]);
  assert.equal(args.only, null);
});

const ALL = [
  { contentId: "wp-post:1", status: "pending" as const },
  { contentId: "wp-post:2", status: "pending" as const },
  { contentId: "wp-post:3", status: "drifted" as const },
];
const IDS = ALL.map((r) => r.contentId);

test("scopeToOnly with no --only returns everything unfiltered", () => {
  assert.deepEqual(scopeToOnly(ALL, null, IDS), ALL);
});

test("scopeToOnly never returns more than one item when --only is set — the single-item canary guarantee", () => {
  const scoped = scopeToOnly(ALL, "wp-post:1", IDS);
  assert.equal(scoped.length, 1);
  assert.equal(scoped[0]!.contentId, "wp-post:1");
});

test("scopeToOnly refuses an id that is not part of the plan at all, rather than silently returning nothing", () => {
  assert.throws(() => scopeToOnly(ALL, "wp-post:99999", IDS), /is not part of this plan/);
});

test("scopeToOnly refuses an id present in the plan but absent from perItem (defensive, should never happen)", () => {
  assert.throws(() => scopeToOnly(ALL, "wp-post:4", [...IDS, "wp-post:4"]), /matched no item/);
});

test("scopeToOnlyIds with no ids returns everything unfiltered", () => {
  assert.deepEqual(scopeToOnlyIds(ALL, null, IDS), ALL);
  assert.deepEqual(scopeToOnlyIds(ALL, [], IDS), ALL);
});

test("scopeToOnlyIds returns exactly the named batch, e.g. the 4-item QA correction batch, never more", () => {
  const scoped = scopeToOnlyIds(ALL, ["wp-post:1", "wp-post:3"], IDS);
  assert.deepEqual(scoped.map((r) => r.contentId).sort(), ["wp-post:1", "wp-post:3"]);
});

test("scopeToOnlyIds refuses a batch containing any id not part of the plan, rather than silently dropping it", () => {
  assert.throws(() => scopeToOnlyIds(ALL, ["wp-post:1", "wp-post:99999"], IDS), /not part of this plan/);
});

test("scopeToOnlyIds refuses a duplicate id in the batch", () => {
  assert.throws(() => scopeToOnlyIds(ALL, ["wp-post:1", "wp-post:1"], IDS), /duplicate/);
});

test("--only and --only-ids are mutually exclusive", () => {
  assert.throws(() => parseArgs(["dry-run", "--plan", "p.json", "--only", "wp-post:1", "--only-ids", "wp-post:2,wp-post:3"]), /mutually exclusive/);
});

test("--only-ids parses a comma-separated batch", () => {
  const args = parseArgs(["apply", "--plan", "p.json", "--confirm-plan", SHA, "--max-operations", "4", "--only-ids", "wp-post:11347,wp-post:11350,wp-post:11352,wp-post:11354"]);
  assert.deepEqual(args.onlyIds, ["wp-post:11347", "wp-post:11350", "wp-post:11352", "wp-post:11354"]);
});

test("--correction-only is a boolean flag (no value consumed) and defaults to false", () => {
  const withFlag = parseArgs(["plan", "--source-archive-plan-sha256", SHA, "--out", "o.json", "--allow-already-hydrated", "wp-post:1", "--correction-only"]);
  assert.equal(withFlag.correctionOnly, true);
  const without = parseArgs(["plan", "--source-archive-plan-sha256", SHA, "--out", "o.json"]);
  assert.equal(without.correctionOnly, false);
});

test("--correction-only requires --allow-already-hydrated", () => {
  assert.throws(() => parseArgs(["plan", "--source-archive-plan-sha256", SHA, "--out", "o.json", "--correction-only"]), /requires --allow-already-hydrated/);
});

test("--correction-only is only valid for audit/plan modes", () => {
  assert.throws(() => parseArgs(["dry-run", "--plan", "p.json", "--allow-already-hydrated", "wp-post:1", "--correction-only"]), /only valid for audit\/plan/);
});

test("--correction-only given twice is rejected", () => {
  assert.throws(() => parseArgs(["plan", "--source-archive-plan-sha256", SHA, "--out", "o.json", "--allow-already-hydrated", "wp-post:1", "--correction-only", "--correction-only"]), /given twice/);
});
