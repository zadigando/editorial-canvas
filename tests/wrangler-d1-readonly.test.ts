// MM Editorial — read-only Wrangler D1 CLI transport tests (Slice D3A.3).
// No real Cloudflare access: the process runner is always injected/mocked.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compileD1Sql,
  parseWranglerD1Json,
  createReadOnlyD1Database,
  assertLocalWranglerVersion,
  ReadOnlyD1ViolationError,
  WranglerD1TransportError,
  REQUIRED_WRANGLER_VERSION,
  PRODUCTION_ACCOUNT_ID,
  PRODUCTION_DATABASE_NAME,
  type ProcessRunner,
} from "../tools/release-import/wrangler-d1-readonly.ts";

// 1. string bind escapes apostrophes correctly.
test("compileD1Sql escapes apostrophes in string binds", () => {
  const sql = compileD1Sql("SELECT * FROM t WHERE name = ?", ["O'Brien"]);
  assert.equal(sql, "SELECT * FROM t WHERE name = 'O''Brien'");
});

// 2. number/null/boolean binding.
test("compileD1Sql binds numbers, null, and booleans", () => {
  const sql = compileD1Sql("SELECT * FROM t WHERE a = ? AND b = ? AND c = ?", [42, null, true]);
  assert.equal(sql, "SELECT * FROM t WHERE a = 42 AND b = NULL AND c = 1");
});

// 3. multiple anonymous placeholders.
test("compileD1Sql binds multiple anonymous placeholders in order", () => {
  const sql = compileD1Sql("SELECT ?, ?, ?", ["a", "b", "c"]);
  assert.equal(sql, "SELECT 'a', 'b', 'c'");
});

// 4. ordered ?NNN placeholders.
test("compileD1Sql binds ordered ?NNN placeholders, including out of textual order", () => {
  const sql = compileD1Sql("SELECT ?2, ?1", ["first", "second"]);
  assert.equal(sql, "SELECT 'second', 'first'");
});

// 5. question marks inside quoted strings are NOT replaced.
test("compileD1Sql leaves question marks inside quoted strings untouched", () => {
  const sql = compileD1Sql("SELECT ? , 'is this a ?' FROM t", ["x"]);
  assert.equal(sql, "SELECT 'x' , 'is this a ?' FROM t");
});

// 6. question marks inside SQL comments are NOT replaced.
test("compileD1Sql leaves question marks inside line and block comments untouched", () => {
  const sql = compileD1Sql("SELECT ? -- what about ?\n, /* another ? here */ ?", ["a", "b"]);
  assert.equal(sql, "SELECT 'a' -- what about ?\n, /* another ? here */ 'b'");
});

// 7. too few bindings rejected.
test("compileD1Sql rejects too few bound values", () => {
  assert.throws(() => compileD1Sql("SELECT ?, ?", ["only-one"]), WranglerD1TransportError);
});

// 8. too many bindings rejected.
test("compileD1Sql rejects too many bound values", () => {
  assert.throws(() => compileD1Sql("SELECT ?", ["a", "b"]), WranglerD1TransportError);
});

// 9. unsupported binding type rejected.
test("compileD1Sql rejects unsupported bind value types", () => {
  assert.throws(() => compileD1Sql("SELECT ?", [undefined]), WranglerD1TransportError);
  assert.throws(() => compileD1Sql("SELECT ?", [Number.NaN]), WranglerD1TransportError);
  assert.throws(
    () => compileD1Sql("SELECT ?", [Number.POSITIVE_INFINITY]),
    WranglerD1TransportError,
  );
  assert.throws(() => compileD1Sql("SELECT ?", [{ a: 1 }]), WranglerD1TransportError);
  assert.throws(() => compileD1Sql("SELECT ?", [[1, 2]]), WranglerD1TransportError);
});

// 10. valid Wrangler JSON converts to D1Result.
test("parseWranglerD1Json converts a valid Wrangler array into a D1Result", () => {
  const stdout = JSON.stringify([{ results: [{ id: 1 }], success: true, meta: { changes: 0 } }]);
  const result = parseWranglerD1Json(stdout);
  assert.deepEqual(result.results, [{ id: 1 }]);
  assert.equal(result.success, true);
  assert.deepEqual(result.meta, { changes: 0 });
});

// 15. success:false rejected.
test("parseWranglerD1Json rejects success !== true", () => {
  const stdout = JSON.stringify([{ results: [], success: false, meta: {} }]);
  assert.throws(() => parseWranglerD1Json(stdout), WranglerD1TransportError);
});

// 16. malformed JSON rejected.
test("parseWranglerD1Json rejects malformed JSON and wrong top-level shape", () => {
  assert.throws(() => parseWranglerD1Json("not json"), WranglerD1TransportError);
  assert.throws(
    () => parseWranglerD1Json(JSON.stringify({ results: [] })),
    WranglerD1TransportError,
  );
  assert.throws(
    () =>
      parseWranglerD1Json(
        JSON.stringify([
          { success: true, results: [] },
          { success: true, results: [] },
        ]),
      ),
    WranglerD1TransportError,
  );
});

function makeRunner(stdout: string): ProcessRunner {
  return async () => ({ stdout, stderr: "" });
}

// 11. first() returns first row.
test("first() returns the first row", async () => {
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner: makeRunner(
      JSON.stringify([{ results: [{ id: 1, name: "a" }], success: true, meta: {} }]),
    ),
  });
  const row = await db.prepare("SELECT * FROM t").first<{ id: number; name: string }>();
  assert.deepEqual(row, { id: 1, name: "a" });
});

// 12. first() returns null for zero rows.
test("first() returns null when there are zero rows", async () => {
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner: makeRunner(JSON.stringify([{ results: [], success: true, meta: {} }])),
  });
  const row = await db.prepare("SELECT * FROM t").first();
  assert.equal(row, null);
});

// 13. first(column) returns value.
test("first(column) returns the requested column's value", async () => {
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner: makeRunner(JSON.stringify([{ results: [{ id: 7 }], success: true, meta: {} }])),
  });
  const value = await db.prepare("SELECT id FROM t").first<number>("id");
  assert.equal(value, 7);
});

// 14. first(column) rejects missing column.
test("first(column) throws when the column is not present on the row", async () => {
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner: makeRunner(JSON.stringify([{ results: [{ id: 7 }], success: true, meta: {} }])),
  });
  await assert.rejects(db.prepare("SELECT id FROM t").first("missing"), WranglerD1TransportError);
});

// 17/18/19. run()/batch()/exec() throw READ-ONLY violation.
test("run(), batch(), and exec() all throw a loud READ-ONLY violation", async () => {
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner: makeRunner(JSON.stringify([{ results: [], success: true, meta: {} }])),
  });
  await assert.rejects(db.prepare("UPDATE t SET a = 1").run(), ReadOnlyD1ViolationError);
  await assert.rejects(db.batch([]), ReadOnlyD1ViolationError);
  await assert.rejects(db.exec("DELETE FROM t"), ReadOnlyD1ViolationError);
});

// 20. child process uses argument array / no shell.
test("the process runner receives an argument array, never a shell string", async () => {
  type Captured = { command: string; args: readonly string[] };
  let captured: Captured | undefined;
  const runner: ProcessRunner = async (command, args) => {
    captured = { command, args };
    return { stdout: JSON.stringify([{ results: [], success: true, meta: {} }]), stderr: "" };
  };
  const db = createReadOnlyD1Database({
    wranglerBinPath: "node_modules/.bin/wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner,
  });
  await db.prepare("SELECT ?").bind("x").all();
  assert.ok(captured !== undefined);
  const found: Captured = captured;
  assert.equal(found.command, "node_modules/.bin/wrangler");
  assert.ok(Array.isArray(found.args));
  assert.ok(!found.args.some((arg: string) => arg.includes(" && ") || arg.includes(";")));
});

// 21. exact account/database/config are used.
test("the runner is invoked with the hard-bound account, database, and config path", async () => {
  let captured: readonly string[] = [];
  let capturedEnv: NodeJS.ProcessEnv = {};
  const runner: ProcessRunner = async (_command, args, options) => {
    captured = args;
    capturedEnv = options.env;
    return { stdout: JSON.stringify([{ results: [], success: true, meta: {} }]), stderr: "" };
  };
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner,
  });
  await db.prepare("SELECT 1").all();
  assert.ok(captured.includes(PRODUCTION_DATABASE_NAME));
  assert.ok(captured.includes(".wrangler/production-d1.jsonc"));
  assert.ok(captured.includes("--remote"));
  assert.ok(captured.includes("--json"));
  assert.equal(capturedEnv["CLOUDFLARE_ACCOUNT_ID"], PRODUCTION_ACCOUNT_ID);
});

// 22. subprocess timeout is configured.
test("the runner is invoked with a finite timeout", async () => {
  let capturedTimeout = -1;
  const runner: ProcessRunner = async (_command, _args, options) => {
    capturedTimeout = options.timeoutMs;
    return { stdout: JSON.stringify([{ results: [], success: true, meta: {} }]), stderr: "" };
  };
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    timeoutMs: 30_000,
    runner,
  });
  await db.prepare("SELECT 1").all();
  assert.ok(Number.isFinite(capturedTimeout) && capturedTimeout > 0);
});

// 23. wrong local Wrangler version rejected.
test("assertLocalWranglerVersion rejects a mismatched local Wrangler version", async () => {
  const wrongVersionRunner: ProcessRunner = async () => ({
    stdout: "4.0.0\n",
    stderr: "",
  });
  await assert.rejects(
    assertLocalWranglerVersion(wrongVersionRunner, "wrangler"),
    WranglerD1TransportError,
  );
  const correctVersionRunner: ProcessRunner = async () => ({
    stdout: `${REQUIRED_WRANGLER_VERSION}\n`,
    stderr: "",
  });
  await assert.doesNotReject(assertLocalWranglerVersion(correctVersionRunner, "wrangler"));
});
