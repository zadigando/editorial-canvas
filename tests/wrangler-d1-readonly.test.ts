// MM Editorial — read-only Wrangler D1 CLI transport tests (Slice D3A.3-D3A.5).
// No real Cloudflare access: the process runner is always injected/mocked.
import assert from "node:assert/strict";
import { test } from "node:test";
import { EventEmitter } from "node:events";
import {
  compileD1Sql,
  parseWranglerD1Json,
  createReadOnlyD1Database,
  createExecFileProcessRunner,
  assertLocalWranglerVersion,
  assertReadOnlySql,
  ReadOnlyD1ViolationError,
  WranglerD1TransportError,
  WranglerProcessError,
  REQUIRED_WRANGLER_VERSION,
  MAX_QUERY_ATTEMPTS,
  DEFAULT_KILL_GRACE_MS,
  PRODUCTION_ACCOUNT_ID,
  PRODUCTION_DATABASE_NAME,
  type ProcessRunner,
  type DelayFn,
  type SpawnFn,
  type SpawnedProcess,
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

// --- D3A.3: SQL-level read-only guard, independent of caller discipline ---

function countingRunner(stdout: string): { runner: ProcessRunner; callCount: () => number } {
  let calls = 0;
  const runner: ProcessRunner = async () => {
    calls++;
    return { stdout, stderr: "" };
  };
  return { runner, callCount: () => calls };
}

// 1. SELECT through .all() still executes.
test("assertReadOnlySql allows a plain SELECT", () => {
  assert.doesNotThrow(() => assertReadOnlySql("SELECT * FROM drafts WHERE content_id = ?"));
});

test("a SELECT via .all() still executes through the runner", async () => {
  const { runner, callCount } = countingRunner(
    JSON.stringify([{ results: [{ id: 1 }], success: true, meta: {} }]),
  );
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner,
  });
  const result = await db.prepare("SELECT * FROM drafts WHERE content_id = ?").bind("c1").all();
  assert.deepEqual(result.results, [{ id: 1 }]);
  assert.equal(callCount(), 1);
});

// 2. SELECT through .first() still executes.
test("a SELECT via .first() still executes through the runner", async () => {
  const { runner, callCount } = countingRunner(
    JSON.stringify([{ results: [{ id: 1 }], success: true, meta: {} }]),
  );
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner,
  });
  const row = await db.prepare("WITH x AS (SELECT 1) SELECT * FROM x").first();
  assert.deepEqual(row, { id: 1 });
  assert.equal(callCount(), 1);
});

// 3. DELETE via .all() is rejected before runner invocation.
test("assertReadOnlySql rejects a bare DELETE", () => {
  assert.throws(
    () => assertReadOnlySql("DELETE FROM drafts WHERE content_id = ?"),
    ReadOnlyD1ViolationError,
  );
});

test("DELETE via .all() is rejected and never reaches the process runner", async () => {
  const { runner, callCount } = countingRunner(
    JSON.stringify([{ results: [], success: true, meta: {} }]),
  );
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner,
  });
  await assert.rejects(
    db.prepare("DELETE FROM drafts WHERE content_id = ?").bind("c1").all(),
    ReadOnlyD1ViolationError,
  );
  assert.equal(callCount(), 0);
});

// 4. UPDATE via .first() is rejected before runner invocation.
test("UPDATE via .first() is rejected and never reaches the process runner", async () => {
  const { runner, callCount } = countingRunner(
    JSON.stringify([{ results: [], success: true, meta: {} }]),
  );
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner,
  });
  await assert.rejects(
    db.prepare("UPDATE drafts SET metadata_json = ? WHERE content_id = ?").bind("{}", "c1").first(),
    ReadOnlyD1ViolationError,
  );
  assert.equal(callCount(), 0);
});

// 5/6. WITH ... DELETE / WITH ... UPDATE rejected — not merely the first keyword.
test("assertReadOnlySql rejects mutation after a leading WITH clause", () => {
  assert.throws(
    () =>
      assertReadOnlySql(
        "WITH x AS (SELECT 1) DELETE FROM drafts WHERE content_id IN (SELECT * FROM x)",
      ),
    ReadOnlyD1ViolationError,
  );
  assert.throws(
    () => assertReadOnlySql("WITH x AS (SELECT 1) UPDATE drafts SET metadata_json = '{}'"),
    ReadOnlyD1ViolationError,
  );
});

// 7. INSERT/REPLACE/CREATE/DROP/ALTER/PRAGMA are rejected.
test("assertReadOnlySql rejects every forbidden mutation/control keyword", () => {
  const statements = [
    "INSERT INTO drafts (content_id) VALUES (?)",
    "REPLACE INTO drafts (content_id) VALUES (?)",
    "CREATE TABLE evil (id INTEGER)",
    "DROP TABLE drafts",
    "ALTER TABLE drafts ADD COLUMN evil TEXT",
    "PRAGMA writable_schema = 1",
    "VACUUM",
    "ATTACH DATABASE 'x.db' AS x",
    "DETACH DATABASE x",
    "BEGIN TRANSACTION",
    "COMMIT",
    "ROLLBACK",
    "SAVEPOINT sp1",
    "RELEASE sp1",
    "ANALYZE drafts",
    "REINDEX drafts",
  ];
  for (const sql of statements) {
    assert.throws(
      () => assertReadOnlySql(sql),
      ReadOnlyD1ViolationError,
      `expected rejection for: ${sql}`,
    );
  }
});

// 8. forbidden words inside quoted strings do NOT trigger.
test("assertReadOnlySql ignores forbidden keywords inside quoted strings", () => {
  assert.doesNotThrow(() =>
    assertReadOnlySql("SELECT * FROM drafts WHERE title = 'please DELETE this later'"),
  );
  assert.doesNotThrow(() =>
    assertReadOnlySql(`SELECT * FROM drafts WHERE title = "an UPDATE story"`),
  );
});

// 9. forbidden words inside comments do NOT trigger.
test("assertReadOnlySql ignores forbidden keywords inside comments", () => {
  assert.doesNotThrow(() =>
    assertReadOnlySql("SELECT * FROM drafts -- DROP TABLE drafts\nWHERE content_id = ?"),
  );
  assert.doesNotThrow(() =>
    assertReadOnlySql("SELECT * FROM drafts /* DELETE everything */ WHERE content_id = ?"),
  );
});

// 10. words such as updated_at do NOT trigger UPDATE.
test("assertReadOnlySql does not match forbidden keywords as substrings of identifiers", () => {
  assert.doesNotThrow(() => assertReadOnlySql("SELECT updated_at, created_by FROM drafts"));
  assert.doesNotThrow(() => assertReadOnlySql("SELECT * FROM drafts ORDER BY inserted_at"));
});

// 11. semicolon / multi-statement SQL is rejected.
test("assertReadOnlySql rejects a semicolon outside quotes/comments", () => {
  assert.throws(() => assertReadOnlySql("SELECT 1; DELETE FROM drafts"), ReadOnlyD1ViolationError);
  assert.throws(() => assertReadOnlySql("SELECT 1;"), ReadOnlyD1ViolationError);
});

// 12. semicolon inside a quoted string is allowed.
test("assertReadOnlySql allows a semicolon inside a quoted string", () => {
  assert.doesNotThrow(() => assertReadOnlySql("SELECT * FROM drafts WHERE title = 'a; b; c'"));
});

// 13. unterminated quote/comment states are rejected.
test("assertReadOnlySql rejects unterminated quotes, brackets, and block comments", () => {
  assert.throws(
    () => assertReadOnlySql("SELECT * FROM drafts WHERE title = 'unterminated"),
    ReadOnlyD1ViolationError,
  );
  assert.throws(
    () => assertReadOnlySql('SELECT * FROM drafts WHERE title = "unterminated'),
    ReadOnlyD1ViolationError,
  );
  assert.throws(() => assertReadOnlySql("SELECT * FROM `unterminated"), ReadOnlyD1ViolationError);
  assert.throws(() => assertReadOnlySql("SELECT * FROM [unterminated"), ReadOnlyD1ViolationError);
  assert.throws(
    () => assertReadOnlySql("SELECT * FROM drafts /* unterminated"),
    ReadOnlyD1ViolationError,
  );
});

// 14. rejected SQL causes zero process-runner calls (malformed SQL case).
test("malformed SQL is rejected before ever reaching the process runner", async () => {
  const { runner, callCount } = countingRunner(
    JSON.stringify([{ results: [], success: true, meta: {} }]),
  );
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner,
  });
  await assert.rejects(
    db.prepare("SELECT * FROM drafts WHERE title = 'unterminated").all(),
    ReadOnlyD1ViolationError,
  );
  assert.equal(callCount(), 0);
});

// --- D3A.4: bounded retry for transient Wrangler remote read failures ---

function noDelay(): { delay: DelayFn; delays: number[] } {
  const delays: number[] = [];
  return {
    delay: async (ms: number) => {
      delays.push(ms);
    },
    delays,
  };
}

function sequencedRunner(
  results: ReadonlyArray<{ stdout: string } | { throwProcessError: true }>,
): { runner: ProcessRunner; callCount: () => number } {
  let calls = 0;
  const runner: ProcessRunner = async () => {
    const outcome = results[calls];
    calls++;
    if (outcome === undefined) throw new Error("sequencedRunner: ran out of scripted outcomes");
    if ("throwProcessError" in outcome) {
      throw new WranglerProcessError("Wrangler subprocess failed: simulated non-zero exit");
    }
    return { stdout: outcome.stdout, stderr: "" };
  };
  return { runner, callCount: () => calls };
}

const VALID_STDOUT = JSON.stringify([{ results: [{ id: 1 }], success: true, meta: {} }]);

// 1. first attempt succeeds -> exactly 1 runner call.
test("a first-attempt success makes exactly one runner call", async () => {
  const { runner, callCount } = sequencedRunner([{ stdout: VALID_STDOUT }]);
  const { delay, delays } = noDelay();
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner,
    delay,
  });
  const result = await db.prepare("SELECT 1").all();
  assert.deepEqual(result.results, [{ id: 1 }]);
  assert.equal(callCount(), 1);
  assert.deepEqual(delays, []);
});

// 2. subprocess fails once, second succeeds -> result returned, 2 calls.
test("one transient subprocess failure is retried and the result is returned", async () => {
  const { runner, callCount } = sequencedRunner([
    { throwProcessError: true },
    { stdout: VALID_STDOUT },
  ]);
  const { delay, delays } = noDelay();
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner,
    delay,
  });
  const result = await db.prepare("SELECT 1").all();
  assert.deepEqual(result.results, [{ id: 1 }]);
  assert.equal(callCount(), 2);
  assert.deepEqual(delays, [250]);
});

// 3. malformed JSON once, second succeeds -> result returned, 2 calls.
test("one transient malformed-JSON response is retried and the result is returned", async () => {
  const { runner, callCount } = sequencedRunner([
    { stdout: "not json at all" },
    { stdout: VALID_STDOUT },
  ]);
  const { delay, delays } = noDelay();
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner,
    delay,
  });
  const row = await db.prepare("SELECT 1").first();
  assert.deepEqual(row, { id: 1 });
  assert.equal(callCount(), 2);
  assert.deepEqual(delays, [250]);
});

// 4. two transient failures, third succeeds -> result returned, 3 calls.
test("two transient failures followed by success returns the result on the third attempt", async () => {
  const { runner, callCount } = sequencedRunner([
    { throwProcessError: true },
    { stdout: "still not json" },
    { stdout: VALID_STDOUT },
  ]);
  const { delay, delays } = noDelay();
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner,
    delay,
  });
  const result = await db.prepare("SELECT 1").all();
  assert.deepEqual(result.results, [{ id: 1 }]);
  assert.equal(callCount(), 3);
  assert.deepEqual(delays, [250, 500]);
});

// 5. three subprocess failures -> final failure, exactly 3 calls.
test("three consecutive subprocess failures fail closed after exactly 3 attempts", async () => {
  const { runner, callCount } = sequencedRunner([
    { throwProcessError: true },
    { throwProcessError: true },
    { throwProcessError: true },
  ]);
  const { delay, delays } = noDelay();
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner,
    delay,
  });
  await assert.rejects(db.prepare("SELECT 1").all(), WranglerD1TransportError);
  assert.equal(callCount(), MAX_QUERY_ATTEMPTS);
  assert.deepEqual(delays, [250, 500]);
});

// 6. three malformed JSON responses -> final failure, exactly 3 calls.
test("three consecutive malformed-JSON responses fail closed after exactly 3 attempts", async () => {
  const { runner, callCount } = sequencedRunner([
    { stdout: "nope" },
    { stdout: "still nope" },
    { stdout: "nope again" },
  ]);
  const { delay, delays } = noDelay();
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner,
    delay,
  });
  await assert.rejects(db.prepare("SELECT 1").all(), WranglerD1TransportError);
  assert.equal(callCount(), MAX_QUERY_ATTEMPTS);
  assert.deepEqual(delays, [250, 500]);
});

// 7. success:false valid JSON -> NO retry, exactly 1 call.
test("a valid JSON response with success !== true is NOT retried", async () => {
  const { runner, callCount } = sequencedRunner([
    { stdout: JSON.stringify([{ results: [], success: false, meta: {} }]) },
    { stdout: VALID_STDOUT },
  ]);
  const { delay, delays } = noDelay();
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner,
    delay,
  });
  await assert.rejects(db.prepare("SELECT 1").all(), WranglerD1TransportError);
  assert.equal(callCount(), 1);
  assert.deepEqual(delays, []);
});

// 8. wrong valid JSON result shape -> NO retry, exactly 1 call.
test("a valid JSON response with an unexpected result shape is NOT retried", async () => {
  const { runner, callCount } = sequencedRunner([
    { stdout: JSON.stringify({ results: [] }) },
    { stdout: VALID_STDOUT },
  ]);
  const { delay, delays } = noDelay();
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner,
    delay,
  });
  await assert.rejects(db.prepare("SELECT 1").all(), WranglerD1TransportError);
  assert.equal(callCount(), 1);
  assert.deepEqual(delays, []);
});

// 9. read-only SQL rejection -> zero runner calls.
test("a read-only SQL rejection makes zero runner calls and is never retried", async () => {
  const { runner, callCount } = sequencedRunner([{ stdout: VALID_STDOUT }]);
  const { delay, delays } = noDelay();
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner,
    delay,
  });
  await assert.rejects(
    db.prepare("DELETE FROM drafts WHERE content_id = ?").bind("c1").all(),
    ReadOnlyD1ViolationError,
  );
  assert.equal(callCount(), 0);
  assert.deepEqual(delays, []);
});

// 10. bind/compiler failure -> zero runner calls.
test("a bind/compiler failure makes zero runner calls and is never retried", async () => {
  const { runner, callCount } = sequencedRunner([{ stdout: VALID_STDOUT }]);
  const { delay, delays } = noDelay();
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner,
    delay,
  });
  await assert.rejects(db.prepare("SELECT ?, ?").bind("only-one").all(), WranglerD1TransportError);
  assert.equal(callCount(), 0);
  assert.deepEqual(delays, []);
});

// 11. retry delay is bounded/deterministic and injectable — asserted via the
// exact captured delay sequence above ([250], [250, 500]) rather than real
// timers, so the suite is not slowed down.
test("the retry delay sequence is exactly 250ms then 500ms, with no third delay", async () => {
  const { runner } = sequencedRunner([
    { throwProcessError: true },
    { throwProcessError: true },
    { throwProcessError: true },
  ]);
  const { delay, delays } = noDelay();
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    runner,
    delay,
  });
  await assert.rejects(db.prepare("SELECT 1").all());
  assert.deepEqual(delays, [250, 500]);
});

// 12. local Wrangler version check is not retried by query retry logic.
test("assertLocalWranglerVersion makes exactly one runner call even when it fails, independent of query retry logic", async () => {
  let calls = 0;
  const runner: ProcessRunner = async () => {
    calls++;
    return { stdout: "4.0.0\n", stderr: "" };
  };
  await assert.rejects(assertLocalWranglerVersion(runner, "wrangler"), WranglerD1TransportError);
  assert.equal(calls, 1);
});

// --- D3A.5: hard subprocess lifetime bound (SIGTERM -> grace -> SIGKILL) ---

/** A fully injectable fake `SpawnedProcess` — no real process is ever
 * created. `killCalls` records exactly which signals were sent, in order,
 * so tests can assert on escalation without any real timing. */
function createFakeChild() {
  const stdout = new EventEmitter();
  const stderr = new EventEmitter();
  const events = new EventEmitter();
  const killCalls: NodeJS.Signals[] = [];
  const child: SpawnedProcess = {
    stdout: stdout as unknown as NodeJS.ReadableStream,
    stderr: stderr as unknown as NodeJS.ReadableStream,
    kill(signal: NodeJS.Signals) {
      killCalls.push(signal);
      return true;
    },
    once(event, listener) {
      events.once(event, listener as (...args: unknown[]) => void);
    },
  };
  return {
    child,
    stdout,
    stderr,
    killCalls,
    emitExit(code: number | null, signal: NodeJS.Signals | null) {
      events.emit("exit", code, signal);
    },
    emitError(error: Error) {
      events.emit("error", error);
    },
  };
}

/** Real `setImmediate` (never mocked by `t.mock.timers`) — used only to let
 * already-scheduled microtasks/promise continuations run between fake-timer
 * ticks. This is not a real wait: it never depends on wall-clock time. */
function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

const VALID_STDOUT_JSON = JSON.stringify([{ results: [{ id: 1 }], success: true, meta: {} }]);

// 1. normal process completion clears timeout/escalation timers.
test("a normal process completion clears the timeout and escalation timers", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const fake = createFakeChild();
  const runner = createExecFileProcessRunner(() => fake.child, DEFAULT_KILL_GRACE_MS);
  const promise = runner("wrangler", ["d1", "execute"], { timeoutMs: 30_000, env: {} });
  fake.stdout.emit("data", "ok");
  fake.emitExit(0, null);
  const result = await promise;
  assert.equal(result.stdout, "ok");
  // Advance well past timeout + grace: if the timers were not cleared on
  // settlement, this would fire a spurious SIGTERM/SIGKILL.
  t.mock.timers.tick(60_000);
  assert.deepEqual(fake.killCalls, []);
});

// 2. timeout sends SIGTERM.
test("a timeout sends SIGTERM to the subprocess", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const fake = createFakeChild();
  const runner = createExecFileProcessRunner(() => fake.child, DEFAULT_KILL_GRACE_MS);
  const promise = runner("wrangler", ["d1", "execute"], { timeoutMs: 30_000, env: {} });
  t.mock.timers.tick(30_000);
  assert.deepEqual(fake.killCalls, ["SIGTERM"]);
  fake.emitExit(null, "SIGTERM");
  await assert.rejects(promise, WranglerProcessError);
});

// 3. process exiting during the grace period does NOT receive SIGKILL.
test("a process that exits during the grace period is never sent SIGKILL", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const fake = createFakeChild();
  const runner = createExecFileProcessRunner(() => fake.child, DEFAULT_KILL_GRACE_MS);
  const promise = runner("wrangler", ["d1", "execute"], { timeoutMs: 30_000, env: {} });
  t.mock.timers.tick(30_000);
  assert.deepEqual(fake.killCalls, ["SIGTERM"]);
  fake.emitExit(null, "SIGTERM");
  await assert.rejects(promise, WranglerProcessError);
  // Advance past where the grace timer would have fired — it must have
  // already been cancelled by the exit-triggered settlement.
  t.mock.timers.tick(DEFAULT_KILL_GRACE_MS);
  assert.deepEqual(fake.killCalls, ["SIGTERM"]);
});

// 4. process surviving the grace period receives SIGKILL.
test("a process that survives the grace period receives SIGKILL", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const fake = createFakeChild();
  const runner = createExecFileProcessRunner(() => fake.child, DEFAULT_KILL_GRACE_MS);
  const promise = runner("wrangler", ["d1", "execute"], { timeoutMs: 30_000, env: {} });
  t.mock.timers.tick(30_000);
  assert.deepEqual(fake.killCalls, ["SIGTERM"]);
  t.mock.timers.tick(DEFAULT_KILL_GRACE_MS);
  assert.deepEqual(fake.killCalls, ["SIGTERM", "SIGKILL"]);
  fake.emitExit(null, "SIGKILL");
  // 5. hard timeout is classified as WranglerProcessError.
  await assert.rejects(promise, WranglerProcessError);
});

// 8. no duplicate settlement: a second exit event after settlement is a
// harmless no-op — it must not overwrite the already-settled result or
// throw.
test("a duplicate exit event after settlement does not change the outcome", async () => {
  const fake = createFakeChild();
  const runner = createExecFileProcessRunner(() => fake.child, DEFAULT_KILL_GRACE_MS);
  const promise = runner("wrangler", ["d1", "execute"], { timeoutMs: 30_000, env: {} });
  fake.stdout.emit("data", "first");
  fake.emitExit(0, null);
  fake.stdout.emit("data", "second");
  fake.emitExit(1, null);
  const result = await promise;
  assert.equal(result.stdout, "first");
});

// 6. hard timeout participates in the existing retry policy.
test("a hung first attempt (hard timeout) is retried and a subsequent success is returned", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const fakes = [createFakeChild(), createFakeChild()];
  let spawnCalls = 0;
  const spawnFn: SpawnFn = () => fakes[spawnCalls++]!.child;
  const runner = createExecFileProcessRunner(spawnFn, DEFAULT_KILL_GRACE_MS);
  const instantDelay: DelayFn = async () => {};
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    timeoutMs: 30_000,
    runner,
    delay: instantDelay,
  });

  const resultPromise = db.prepare("SELECT 1").all();

  // Attempt 1 hangs completely: timeout -> SIGTERM -> grace -> SIGKILL.
  t.mock.timers.tick(30_000);
  t.mock.timers.tick(DEFAULT_KILL_GRACE_MS);
  assert.deepEqual(fakes[0]!.killCalls, ["SIGTERM", "SIGKILL"]);
  fakes[0]!.emitExit(null, "SIGKILL");
  await flushMicrotasks();

  // Attempt 2 succeeds immediately.
  fakes[1]!.stdout.emit("data", VALID_STDOUT_JSON);
  fakes[1]!.emitExit(0, null);

  const result = await resultPromise;
  assert.deepEqual(result.results, [{ id: 1 }]);
  assert.equal(spawnCalls, 2);
});

// 7. three hung attempts remain bounded and fail after exactly 3 attempts.
test("three fully hung attempts fail closed after exactly MAX_QUERY_ATTEMPTS, never hanging indefinitely", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const fakes = [createFakeChild(), createFakeChild(), createFakeChild()];
  let spawnCalls = 0;
  const spawnFn: SpawnFn = () => fakes[spawnCalls++]!.child;
  const runner = createExecFileProcessRunner(spawnFn, DEFAULT_KILL_GRACE_MS);
  const instantDelay: DelayFn = async () => {};
  const db = createReadOnlyD1Database({
    wranglerBinPath: "wrangler",
    configPath: ".wrangler/production-d1.jsonc",
    databaseName: PRODUCTION_DATABASE_NAME,
    accountId: PRODUCTION_ACCOUNT_ID,
    timeoutMs: 30_000,
    runner,
    delay: instantDelay,
  });

  const resultPromise = db.prepare("SELECT 1").all();
  // Mark as handled immediately — the loop below advances fake timers
  // across several microtask turns before the final `assert.rejects` below
  // ever awaits this same promise, which would otherwise trip Node's
  // unhandled-rejection warning for the (harmless) interim window.
  resultPromise.catch(() => {});

  for (let i = 0; i < MAX_QUERY_ATTEMPTS; i++) {
    t.mock.timers.tick(30_000);
    t.mock.timers.tick(DEFAULT_KILL_GRACE_MS);
    assert.deepEqual(fakes[i]!.killCalls, ["SIGTERM", "SIGKILL"]);
    fakes[i]!.emitExit(null, "SIGKILL");
    await flushMicrotasks();
  }

  await assert.rejects(resultPromise, WranglerD1TransportError);
  assert.equal(spawnCalls, MAX_QUERY_ATTEMPTS);
});

// --- UTF-8 subprocess stdout/stderr decoding correctness ---
//
// Real production incident: a batched `wrangler d1 execute --json` response
// large enough to arrive across multiple `data` events corrupted an em dash
// in `wp-post:12105`'s title into two U+FFFD replacement characters,
// producing a metadata hash that didn't match the same row read via a small
// single-row query. Root cause: each `data` event was decoded to a string
// independently (`String(chunk)`), so a multi-byte UTF-8 character split
// across two events had each half decoded on its own. These tests force
// exactly that split, at the byte level, and assert the decoded result is
// byte-for-byte identical to decoding the complete buffer at once.

function emDashByteOffset(payload: string): number {
  const charIndex = payload.indexOf("–");
  assert.ok(charIndex >= 0, "fixture must contain an em dash");
  return Buffer.byteLength(payload.slice(0, charIndex), "utf8");
}

async function runWithSplitStdout(chunks: readonly Buffer[]): Promise<string> {
  const fake = createFakeChild();
  const runner = createExecFileProcessRunner(() => fake.child, DEFAULT_KILL_GRACE_MS);
  const promise = runner("wrangler", ["d1", "execute"], { timeoutMs: 30_000, env: {} });
  for (const chunk of chunks) fake.stdout.emit("data", chunk);
  fake.emitExit(0, null);
  const { stdout } = await promise;
  return stdout;
}

test("an em dash (3-byte UTF-8) split after its 1st byte across two data events decodes correctly, not as U+FFFD", async () => {
  const payload = JSON.stringify([
    { success: true, results: [{ title: "VDI-Brasil – Associação de Engenheiros" }], meta: {} },
  ]);
  const full = Buffer.from(payload, "utf8");
  const splitAt = emDashByteOffset(payload) + 1;
  const stdout = await runWithSplitStdout([full.subarray(0, splitAt), full.subarray(splitAt)]);
  assert.equal(stdout, payload);
  assert.ok(!stdout.includes("�"), "must not introduce a replacement character");
  const parsed = parseWranglerD1Json(stdout);
  assert.equal((parsed.results[0] as { title: string }).title, "VDI-Brasil – Associação de Engenheiros");
});

test("an em dash (3-byte UTF-8) split after its 2nd byte across two data events decodes correctly", async () => {
  const payload = JSON.stringify([
    { success: true, results: [{ title: "VDI-Brasil – Associação de Engenheiros" }], meta: {} },
  ]);
  const full = Buffer.from(payload, "utf8");
  const splitAt = emDashByteOffset(payload) + 2;
  const stdout = await runWithSplitStdout([full.subarray(0, splitAt), full.subarray(splitAt)]);
  assert.equal(stdout, payload);
  assert.ok(!stdout.includes("�"));
});

test("2-byte Portuguese accented characters (ã, ç) split across data events decode correctly, at every split point", async () => {
  const payload = JSON.stringify([
    { success: true, results: [{ text: "associação e produção contínua" }], meta: {} },
  ]);
  const full = Buffer.from(payload, "utf8");
  for (let splitAt = 1; splitAt < full.byteLength; splitAt++) {
    const stdout = await runWithSplitStdout([full.subarray(0, splitAt), full.subarray(splitAt)]);
    assert.equal(stdout, payload, `mismatch when splitting at byte offset ${splitAt}`);
    assert.ok(!stdout.includes("�"), `replacement character introduced splitting at byte offset ${splitAt}`);
  }
});

test("valid JSON split into many small chunks (byte-by-byte streaming) decodes byte-for-byte identically to the complete buffer", async () => {
  const payload = JSON.stringify([
    { success: true, results: [{ title: "Wilson Bricio, presidente da ZF América do Sul – VDI-Brasil" }], meta: {} },
  ]);
  const full = Buffer.from(payload, "utf8");
  const chunks: Buffer[] = [];
  for (let i = 0; i < full.byteLength; i++) chunks.push(full.subarray(i, i + 1));
  const stdout = await runWithSplitStdout(chunks);
  assert.equal(stdout, payload);
  assert.ok(!stdout.includes("�"));
});

test("plain ASCII stdout is unaffected by the byte-accumulation change", async () => {
  const payload = JSON.stringify([{ success: true, results: [{ id: 1 }], meta: {} }]);
  const full = Buffer.from(payload, "utf8");
  const mid = Math.floor(full.byteLength / 2);
  const stdout = await runWithSplitStdout([full.subarray(0, mid), full.subarray(mid)]);
  assert.equal(stdout, payload);
});

test("a multi-byte character split across stderr data events is reported correctly in a process-failure message", async () => {
  const stderrPayload = "erro: associação não encontrada";
  const full = Buffer.from(stderrPayload, "utf8");
  const splitAt = Buffer.byteLength("erro: associa", "utf8") + 1; // inside "ã"
  const fake = createFakeChild();
  const runner = createExecFileProcessRunner(() => fake.child, DEFAULT_KILL_GRACE_MS);
  const promise = runner("wrangler", ["d1", "execute"], { timeoutMs: 30_000, env: {} });
  fake.stderr.emit("data", full.subarray(0, splitAt));
  fake.stderr.emit("data", full.subarray(splitAt));
  fake.emitExit(1, null);
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof WranglerProcessError);
    assert.ok(error.message.includes("associação"), `expected undamaged text in: ${error.message}`);
    assert.ok(!error.message.includes("�"));
    return true;
  });
});

// --- Process-failure diagnostics (D3A.6) ---
//
// Real production incident: a chunked postflight read failed with a bare
// "Wrangler subprocess failed:" and zero usable stderr — Cloudflare's actual
// error (a D1 daily row-read quota message) had been written to Wrangler's
// STDOUT, not stderr, so the old stderr-only summary was blind to it. These
// tests lock in that any non-zero exit surfaces actionable diagnostics: exit
// code, byte counts, argv shape, and a tail of whichever stream has content.

test("a non-zero exit with ASCII stderr reports the exit code and the stderr tail", async () => {
  const fake = createFakeChild();
  const runner = createExecFileProcessRunner(() => fake.child, DEFAULT_KILL_GRACE_MS);
  const promise = runner("wrangler", ["d1", "execute", "db", "--command", "SELECT 1", "--json"], {
    timeoutMs: 30_000,
    env: {},
  });
  fake.stderr.emit("data", Buffer.from("Error: something went wrong", "utf8"));
  fake.emitExit(1, null);
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof WranglerProcessError);
    assert.match(error.message, /exited with code 1/);
    assert.match(error.message, /stderr: Error: something went wrong/);
    assert.match(error.message, /stdout: 0 bytes/);
    return true;
  });
});

test("a non-zero exit with EMPTY stderr falls back to a stdout tail — the exact D3A.6 incident shape (Cloudflare's error arrives on stdout)", async () => {
  const fake = createFakeChild();
  const runner = createExecFileProcessRunner(() => fake.child, DEFAULT_KILL_GRACE_MS);
  const promise = runner("wrangler", ["d1", "execute", "db", "--command", "SELECT 1", "--json"], {
    timeoutMs: 30_000,
    env: {},
  });
  const cloudflareErrorJson = JSON.stringify({
    error: { text: "A request to the Cloudflare API failed.", notes: [{ text: "Your account has exceeded D1's free tier daily row read limit." }] },
  });
  fake.stdout.emit("data", Buffer.from(cloudflareErrorJson, "utf8"));
  fake.emitExit(1, null);
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof WranglerProcessError);
    assert.match(error.message, /exited with code 1/);
    assert.match(error.message, /stdout \(stderr empty\):/);
    assert.ok(error.message.includes("daily row read limit"), `expected the real Cloudflare error text, got: ${error.message}`);
    return true;
  });
});

test("a non-zero exit with neither stdout nor stderr states that explicitly, never a blank message", async () => {
  const fake = createFakeChild();
  const runner = createExecFileProcessRunner(() => fake.child, DEFAULT_KILL_GRACE_MS);
  const promise = runner("wrangler", ["d1", "execute"], { timeoutMs: 30_000, env: {} });
  fake.emitExit(1, null);
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof WranglerProcessError);
    assert.match(error.message, /no stdout or stderr captured/);
    return true;
  });
});

test("diagnostics are bounded — a huge stderr is truncated, not dumped in full", async () => {
  const fake = createFakeChild();
  const runner = createExecFileProcessRunner(() => fake.child, DEFAULT_KILL_GRACE_MS);
  const promise = runner("wrangler", ["d1", "execute"], { timeoutMs: 30_000, env: {} });
  fake.stderr.emit("data", Buffer.from("x".repeat(50_000), "utf8"));
  fake.emitExit(1, null);
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof WranglerProcessError);
    assert.ok(error.message.length < 1_000, `diagnostic message was not bounded: ${error.message.length} chars`);
    assert.match(error.message, /stderr: 50000 bytes/);
    return true;
  });
});

test("a large compiled SQL text is never leaked into argv diagnostics — only its length is shown", async () => {
  const fake = createFakeChild();
  const runner = createExecFileProcessRunner(() => fake.child, DEFAULT_KILL_GRACE_MS);
  const hugeSql = `SELECT * FROM article_drafts WHERE content_id IN (${"'wp-post:1', ".repeat(500)})`;
  const promise = runner(
    "wrangler",
    ["d1", "execute", "mm-editorial-production", "--remote", "--command", hugeSql, "--json"],
    { timeoutMs: 30_000, env: {} },
  );
  fake.emitExit(1, null);
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof WranglerProcessError);
    assert.ok(!error.message.includes("wp-post:1"), "raw SQL/row content must never appear in diagnostics");
    assert.match(error.message, new RegExp(`<sql: ${hugeSql.length} chars>`));
    return true;
  });
});

test("no environment variables (and therefore no OAuth/API tokens) ever appear in a process-failure message", async () => {
  const fake = createFakeChild();
  const runner = createExecFileProcessRunner(() => fake.child, DEFAULT_KILL_GRACE_MS);
  const promise = runner("wrangler", ["d1", "execute"], {
    timeoutMs: 30_000,
    env: { CLOUDFLARE_API_TOKEN: "super-secret-token-value", CLOUDFLARE_ACCOUNT_ID: "acct-123" },
  });
  fake.stderr.emit("data", Buffer.from("permission denied", "utf8"));
  fake.emitExit(1, null);
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof WranglerProcessError);
    assert.ok(!error.message.includes("super-secret-token-value"));
    return true;
  });
});

test("a spawn error (e.g. ENOENT) reports its error code and argv shape, not a blank message", async () => {
  const runner = createExecFileProcessRunner(() => {
    const fake = createFakeChild();
    setImmediate(() => {
      const spawnError = Object.assign(new Error("spawn wrangler ENOENT"), { code: "ENOENT" });
      fake.emitError(spawnError);
    });
    return fake.child;
  }, DEFAULT_KILL_GRACE_MS);
  await assert.rejects(runner("wrangler", ["d1", "execute"], { timeoutMs: 30_000, env: {} }), (error: unknown) => {
    assert.ok(error instanceof WranglerProcessError);
    assert.match(error.message, /ENOENT/);
    assert.match(error.message, /argv:/);
    return true;
  });
});
