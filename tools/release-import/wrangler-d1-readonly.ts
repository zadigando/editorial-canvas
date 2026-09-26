/**
 * READ-ONLY D1 transport backed by the Wrangler CLI's own remote JSON
 * output (`wrangler d1 execute --remote --json`), used ONLY by
 * editorial-date-backfill-live-cli.ts's dry-run preflight. `getPlatformProxy`
 * is unreliable in this environment (hangs or mis-parses remote D1 JSON);
 * the Wrangler CLI itself, invoked directly as a child process, is
 * verified to work against the same production database. This module
 * structurally satisfies enough of src/server/editorial/db/d1-types.ts's
 * D1Database/D1PreparedStatement for the read paths runGlobalPreflight
 * exercises (prepare().bind().first()/.first(column)/.all()) — mutation
 * entry points (`run`, `batch`, `exec`) throw loudly rather than no-op,
 * so a future write path can never silently believe it succeeded here.
 * The read-only guarantee does not rely on caller discipline alone:
 * `assertReadOnlySql` inspects the actual SQL text of every `.all()`/
 * `.first()` call (including after a leading `WITH` clause) and rejects
 * mutation/control keywords, multiple statements, and malformed/
 * unterminated SQL BEFORE that SQL is compiled or sent to Wrangler.
 * Every subprocess attempt also has a REAL hard lifetime bound (D3A.5):
 * `createExecFileProcessRunner` spawns Wrangler with an argument array (no
 * shell) and, on timeout, escalates SIGTERM -> SIGKILL rather than relying
 * on `execFile`'s single-signal `timeout` option, which a hung Wrangler
 * process was observed to survive.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import type {
  D1Database,
  D1PreparedStatement,
  D1Result,
} from "../../src/server/editorial/db/d1-types.ts";

export const REQUIRED_WRANGLER_VERSION = "4.133.0";
export const PRODUCTION_ACCOUNT_ID = "7c8a4be2dabda94421a2b5c324182209";
export const PRODUCTION_DATABASE_NAME = "mm-editorial-production";
export const PRODUCTION_D1_CONFIG_PATH = ".wrangler/production-d1.jsonc";
const DEFAULT_TIMEOUT_MS = 30_000;

export class ReadOnlyD1ViolationError extends Error {
  constructor(detail: string) {
    super(`READ-ONLY violation: ${detail}`);
    this.name = "ReadOnlyD1ViolationError";
  }
}

export class WranglerD1TransportError extends Error {}

/** The Wrangler subprocess itself failed to run to completion (non-zero
 * exit, killed, or timed out) — retryable, since this has been observed to
 * be transient remote-transport behavior against the same query/database. */
export class WranglerProcessError extends WranglerD1TransportError {
  constructor(message: string) {
    super(message);
    this.name = "WranglerProcessError";
  }
}

/** The subprocess exited cleanly but its stdout could not be parsed as JSON
 * at all — retryable for the same reason as WranglerProcessError. A valid
 * JSON response with an unexpected shape or `success !== true` is a
 * DIFFERENT, non-retryable failure (plain WranglerD1TransportError) —
 * only "stdout wasn't JSON" is transient transport noise. */
export class WranglerMalformedJsonError extends WranglerD1TransportError {
  constructor(message: string) {
    super(message);
    this.name = "WranglerMalformedJsonError";
  }
}

/** Injectable process runner — the real implementation spawns the local
 * Wrangler binary with a hard process-lifetime guarantee (see
 * `createExecFileProcessRunner` below); tests inject a fake to avoid any
 * real Cloudflare access. */
export type ProcessRunner = (
  command: string,
  args: readonly string[],
  options: { readonly timeoutMs: number; readonly env: NodeJS.ProcessEnv },
) => Promise<{ readonly stdout: string; readonly stderr: string }>;

const DIAGNOSTIC_TAIL_MAX_CHARS = 500;

/** Last N characters of `text`, trimmed — never the head, since the useful
 * part of a Wrangler/Cloudflare error is typically at the end. Marked with a
 * leading ellipsis when truncated so a reader can tell it's partial. */
function boundedTail(text: string, maxChars: number = DIAGNOSTIC_TAIL_MAX_CHARS): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `…${trimmed.slice(-maxChars)}`;
}

/**
 * A real production incident (D3A.6) hit a bare "Wrangler subprocess
 * failed: " with no stderr at all — Cloudflare's D1 API error (in that case,
 * a daily row-read quota message) was written to Wrangler's STDOUT as a JSON
 * error object, not stderr, so the old stderr-only summary was blind to it.
 * This always produces SOME actionable text: stderr's tail when non-empty,
 * else stdout's tail, else an explicit "nothing captured" marker — never a
 * silent blank.
 */
function processFailureDiagnostic(stdout: string, stderr: string): string {
  const stderrTail = boundedTail(stderr);
  if (stderrTail) return `stderr: ${stderrTail}`;
  const stdoutTail = boundedTail(stdout);
  if (stdoutTail) return `stdout (stderr empty): ${stdoutTail}`;
  return "(no stdout or stderr captured)";
}

/**
 * The argv actually passed to Wrangler, with the SQL text (the `--command`
 * value — the only argument that can be arbitrarily large or contain row
 * content) replaced by its length. Every other argument (subcommand flags,
 * database name, config path) is safe to show as-is and is never a secret;
 * OAuth/API tokens are passed via environment variables, never argv, and are
 * never included here.
 */
function redactedArgvForDiagnostics(args: readonly string[]): string[] {
  const out = [...args];
  const commandFlagIndex = out.indexOf("--command");
  const sqlIndex = commandFlagIndex + 1;
  if (commandFlagIndex !== -1 && sqlIndex < out.length) {
    out[sqlIndex] = `<sql: ${out[sqlIndex]!.length} chars>`;
  }
  return out;
}

/** The minimal subset of a Node `ChildProcess` this runner needs — kept
 * narrow and injectable so tests can simulate a hung/slow/failing process
 * without ever spawning a real one. */
export type SpawnedProcess = {
  readonly stdout: NodeJS.ReadableStream | null;
  readonly stderr: NodeJS.ReadableStream | null;
  kill(signal: NodeJS.Signals): boolean;
  once(event: "exit", listener: (code: number | null, signal: NodeJS.Signals | null) => void): void;
  once(event: "error", listener: (error: Error) => void): void;
};

export type SpawnFn = (
  command: string,
  args: readonly string[],
  options: { readonly env: NodeJS.ProcessEnv },
) => SpawnedProcess;

const nodeSpawn: SpawnFn = (command, args, { env }) =>
  spawn(command, args, { env, shell: false }) as unknown as SpawnedProcess;

export const DEFAULT_KILL_GRACE_MS = 2_000;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

/**
 * Builds a `ProcessRunner` with a REAL hard process-lifetime bound, not
 * merely `execFile`'s single-signal `timeout` option (which sends one
 * SIGTERM and gives up — the D3A.5 incident showed a Wrangler subprocess
 * that survived SIGTERM and stayed alive for minutes). For each attempt:
 * spawn, wait up to `timeoutMs`; on timeout send SIGTERM; if the process
 * hasn't exited within `killGraceMs` afterward, send SIGKILL. Exactly one
 * of resolve/reject ever fires (`settle` guards against the exit/error
 * callback firing after a timeout already settled the promise, and against
 * the kill-grace timer firing after the process already exited on its
 * own) — every timer is cleared on that same settlement, in every path
 * (normal exit, error, timeout, SIGTERM success, SIGKILL escalation), so
 * no timer or listener outlives the call and no orphaned Wrangler process
 * is left holding a reference open.
 */
export function createExecFileProcessRunner(
  spawnFn: SpawnFn = nodeSpawn,
  killGraceMs: number = DEFAULT_KILL_GRACE_MS,
): ProcessRunner {
  return (command, args, { timeoutMs, env }) =>
    new Promise((resolvePromise, reject) => {
      let settled = false;
      let timedOut = false;
      let sigkillSent = false;
      let outputExceeded = false;
      // Accumulated as raw bytes and decoded as UTF-8 exactly once, after the
      // stream ends (see `resolvePromise` below) — never per chunk. A
      // multi-byte UTF-8 character (e.g. an em dash or an accented
      // Portuguese letter) can land across two separate `data` events;
      // decoding each chunk independently (the previous `String(chunk)`
      // approach) corrupts any character split that way into U+FFFD
      // replacement characters, silently changing the JSON payload.
      const stdoutBuffers: Buffer[] = [];
      const stderrBuffers: Buffer[] = [];
      let stdoutBytes = 0;

      let timeoutTimer: NodeJS.Timeout | undefined;
      let killTimer: NodeJS.Timeout | undefined;

      const clearTimers = () => {
        if (timeoutTimer !== undefined) clearTimeout(timeoutTimer);
        if (killTimer !== undefined) clearTimeout(killTimer);
        timeoutTimer = undefined;
        killTimer = undefined;
      };

      const settle = (run: () => void) => {
        if (settled) return;
        settled = true;
        clearTimers();
        run();
      };

      const child = spawnFn(command, args, { env });

      child.stdout?.on("data", (chunk: Buffer | string) => {
        if (outputExceeded) return;
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        stdoutBytes += buf.byteLength;
        if (stdoutBytes > MAX_OUTPUT_BYTES) {
          outputExceeded = true;
          child.kill("SIGKILL");
          return;
        }
        stdoutBuffers.push(buf);
      });
      child.stderr?.on("data", (chunk: Buffer | string) => {
        stderrBuffers.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });

      timeoutTimer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGTERM");
        killTimer = setTimeout(() => {
          if (settled) return;
          sigkillSent = true;
          child.kill("SIGKILL");
        }, killGraceMs);
      }, timeoutMs);

      const argvSummary = () => JSON.stringify(redactedArgvForDiagnostics(args));

      child.once("error", (error) => {
        settle(() => {
          const code = (error as NodeJS.ErrnoException).code;
          reject(
            new WranglerProcessError(
              `Wrangler subprocess failed to start (spawn error${code ? ` ${code}` : ""}: ${error.message}); argv: ${argvSummary()}`,
            ),
          );
        });
      });

      child.once("exit", (code, signal) => {
        settle(() => {
          const stdoutText = Buffer.concat(stdoutBuffers).toString("utf8");
          const stderrText = Buffer.concat(stderrBuffers).toString("utf8");
          const context =
            `argv: ${argvSummary()}, stdout: ${Buffer.byteLength(stdoutText)} bytes, ` +
            `stderr: ${Buffer.byteLength(stderrText)} bytes`;
          if (timedOut) {
            reject(
              new WranglerProcessError(
                `Wrangler process timed out after ${timeoutMs}ms` +
                  (sigkillSent ? " and required SIGKILL." : " (terminated via SIGTERM).") +
                  ` (${context})`,
              ),
            );
            return;
          }
          if (outputExceeded) {
            reject(
              new WranglerProcessError(
                `Wrangler subprocess output exceeded ${MAX_OUTPUT_BYTES} bytes and was terminated. (${context})`,
              ),
            );
            return;
          }
          if (signal) {
            reject(
              new WranglerProcessError(
                `Wrangler subprocess was terminated by signal ${signal}. (${context})`,
              ),
            );
            return;
          }
          if (code !== 0) {
            reject(
              new WranglerProcessError(
                `Wrangler subprocess exited with code ${code}: ${processFailureDiagnostic(stdoutText, stderrText)} (${context})`,
              ),
            );
            return;
          }
          resolvePromise({
            stdout: Buffer.concat(stdoutBuffers).toString("utf8"),
            stderr: Buffer.concat(stderrBuffers).toString("utf8"),
          });
        });
      });
    });
}

export const execFileProcessRunner: ProcessRunner = createExecFileProcessRunner();

/* ------------------------------------------------------------------ */
/* Placeholder compiler — deterministic, comment/quote-aware.         */
/* ------------------------------------------------------------------ */

export type BindValue = string | number | boolean | null;

function isSupportedBindValue(value: unknown): value is BindValue {
  if (value === null) return true;
  if (typeof value === "string") return true;
  if (typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  return false;
}

function sqliteLiteral(value: BindValue): string {
  if (value === null) return "NULL";
  if (typeof value === "boolean") return value ? "1" : "0";
  if (typeof value === "number") return String(value);
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Replaces only genuine anonymous (`?`) or ordered (`?NNN`) placeholders
 * that appear outside single-quoted strings, double-quoted identifiers,
 * backtick identifiers, bracket identifiers, line comments (`--`), and
 * block comments (`/* ... *\/`). Everything else in the SQL text passes
 * through unchanged — no caller-controlled interpolation of any other
 * kind occurs here.
 */
export function compileD1Sql(sql: string, values: readonly unknown[]): string {
  for (const value of values) {
    if (!isSupportedBindValue(value)) {
      throw new WranglerD1TransportError(
        `Unsupported bind value type: ${value === undefined ? "undefined" : typeof value}` +
          (typeof value === "number" ? " (non-finite)" : ""),
      );
    }
  }

  let out = "";
  let anonymousIndex = 0;
  let usedOrdered = false;
  let usedAnonymous = false;
  let maxOrderedIndex = 0;
  let i = 0;
  const n = sql.length;

  while (i < n) {
    const ch = sql[i];

    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      const start = i;
      i++;
      while (i < n) {
        if (sql[i] === quote) {
          if (sql[i + 1] === quote) {
            i += 2;
            continue;
          }
          i++;
          break;
        }
        i++;
      }
      out += sql.slice(start, i);
      continue;
    }

    if (ch === "[") {
      const start = i;
      i++;
      while (i < n && sql[i] !== "]") i++;
      i = Math.min(i + 1, n);
      out += sql.slice(start, i);
      continue;
    }

    if (ch === "-" && sql[i + 1] === "-") {
      const start = i;
      while (i < n && sql[i] !== "\n") i++;
      out += sql.slice(start, i);
      continue;
    }

    if (ch === "/" && sql[i + 1] === "*") {
      const start = i;
      i += 2;
      while (i < n && !(sql[i] === "*" && sql[i + 1] === "/")) i++;
      i = Math.min(i + 2, n);
      out += sql.slice(start, i);
      continue;
    }

    if (ch === "?") {
      let j = i + 1;
      let digits = "";
      while (j < n) {
        const digit = sql[j];
        if (digit === undefined || digit < "0" || digit > "9") break;
        digits += digit;
        j++;
      }
      if (digits.length > 0) {
        usedOrdered = true;
        const idx = Number.parseInt(digits, 10);
        maxOrderedIndex = Math.max(maxOrderedIndex, idx);
        const value = values[idx - 1];
        if (idx < 1 || idx > values.length) {
          throw new WranglerD1TransportError(`Invalid ordered placeholder index: ?${digits}`);
        }
        out += sqliteLiteral(value as BindValue);
        i = j;
        continue;
      }
      usedAnonymous = true;
      anonymousIndex++;
      if (anonymousIndex > values.length) {
        throw new WranglerD1TransportError(
          `Too few bound values: placeholder #${anonymousIndex} has no matching value.`,
        );
      }
      out += sqliteLiteral(values[anonymousIndex - 1] as BindValue);
      i++;
      continue;
    }

    out += ch;
    i++;
  }

  if (usedOrdered && usedAnonymous) {
    throw new WranglerD1TransportError(
      "Mixed anonymous (?) and ordered (?NNN) placeholders are not supported.",
    );
  }
  const usedCount = usedOrdered ? maxOrderedIndex : anonymousIndex;
  if (usedCount < values.length) {
    throw new WranglerD1TransportError(
      `Too many bound values: ${values.length} provided but only ${usedCount} placeholder(s) present.`,
    );
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* SQL-level read-only guard — independent of caller discipline.      */
/* ------------------------------------------------------------------ */

const FORBIDDEN_SQL_KEYWORDS = new Set([
  "INSERT",
  "UPDATE",
  "DELETE",
  "REPLACE",
  "CREATE",
  "DROP",
  "ALTER",
  "VACUUM",
  "ATTACH",
  "DETACH",
  "PRAGMA",
  "BEGIN",
  "COMMIT",
  "END",
  "ROLLBACK",
  "SAVEPOINT",
  "RELEASE",
  "ANALYZE",
  "REINDEX",
]);

function isIdentStart(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z_]/.test(ch);
}

function isIdentChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9_]/.test(ch);
}

/**
 * Fails closed on any SQL that is not a single, well-formed, mutation-free
 * statement — independent of which method eventually executes it. Walks the
 * SQL with the same quote/identifier/comment-tracking discipline as
 * `compileD1Sql`, but (a) rejects any standalone mutation/control keyword
 * token found outside quotes/comments (including after a leading `WITH`
 * clause — this is not a "check only the first keyword" test), (b) rejects
 * any semicolon outside quotes/comments (no multi-statement SQL), and
 * (c) rejects SQL left in an unterminated quote/bracket/comment state
 * rather than guessing at intent. Never sends rejected SQL to the process
 * runner — this runs before compilation and before any subprocess call.
 */
export function assertReadOnlySql(sql: string): void {
  const n = sql.length;
  let i = 0;

  while (i < n) {
    const ch = sql[i];

    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      i++;
      let closed = false;
      while (i < n) {
        if (sql[i] === quote) {
          if (sql[i + 1] === quote) {
            i += 2;
            continue;
          }
          i++;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        throw new ReadOnlyD1ViolationError(
          `unterminated ${quote === "'" ? "string literal" : "quoted identifier"} in SQL — refusing malformed SQL.`,
        );
      }
      continue;
    }

    if (ch === "[") {
      i++;
      let closed = false;
      while (i < n) {
        if (sql[i] === "]") {
          i++;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        throw new ReadOnlyD1ViolationError(
          "unterminated bracket identifier in SQL — refusing malformed SQL.",
        );
      }
      continue;
    }

    if (ch === "-" && sql[i + 1] === "-") {
      while (i < n && sql[i] !== "\n") i++;
      continue;
    }

    if (ch === "/" && sql[i + 1] === "*") {
      i += 2;
      let closed = false;
      while (i < n) {
        if (sql[i] === "*" && sql[i + 1] === "/") {
          i += 2;
          closed = true;
          break;
        }
        i++;
      }
      if (!closed) {
        throw new ReadOnlyD1ViolationError(
          "unterminated block comment in SQL — refusing malformed SQL.",
        );
      }
      continue;
    }

    if (ch === ";") {
      throw new ReadOnlyD1ViolationError(
        "multiple statements (semicolon outside a quoted string) are not permitted in read-only SQL.",
      );
    }

    if (isIdentStart(ch)) {
      const start = i;
      i++;
      while (i < n && isIdentChar(sql[i])) i++;
      const token = sql.slice(start, i).toUpperCase();
      if (FORBIDDEN_SQL_KEYWORDS.has(token)) {
        throw new ReadOnlyD1ViolationError(
          `mutation/control keyword "${token}" is not permitted in read-only SQL.`,
        );
      }
      continue;
    }

    i++;
  }
}

/* ------------------------------------------------------------------ */
/* Wrangler JSON -> D1Result                                          */
/* ------------------------------------------------------------------ */

export function parseWranglerD1Json(stdout: string): D1Result {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new WranglerMalformedJsonError(
      `Wrangler stdout was not valid JSON (${stdout.length} bytes).`,
    );
  }
  if (!Array.isArray(parsed)) {
    throw new WranglerD1TransportError("Expected a top-level JSON array from Wrangler.");
  }
  if (parsed.length !== 1) {
    throw new WranglerD1TransportError(
      `Expected exactly one result object for one compiled statement, got ${parsed.length}.`,
    );
  }
  const [entry] = parsed;
  if (
    typeof entry !== "object" ||
    entry === null ||
    !("success" in entry) ||
    !("results" in entry)
  ) {
    throw new WranglerD1TransportError("Malformed Wrangler D1 result shape.");
  }
  const record = entry as Record<string, unknown>;
  if (record["success"] !== true) {
    throw new WranglerD1TransportError("Wrangler D1 query reported success !== true.");
  }
  if (!Array.isArray(record["results"])) {
    throw new WranglerD1TransportError("Wrangler D1 result 'results' field was not an array.");
  }
  return {
    results: record["results"] as Record<string, unknown>[],
    success: true,
    meta: (record["meta"] as Record<string, unknown>) ?? {},
  };
}

/* ------------------------------------------------------------------ */
/* Wrangler version guard                                             */
/* ------------------------------------------------------------------ */

export async function assertLocalWranglerVersion(
  runner: ProcessRunner,
  wranglerBinPath: string,
): Promise<void> {
  const { stdout } = await runner(wranglerBinPath, ["--version"], {
    timeoutMs: DEFAULT_TIMEOUT_MS,
    env: process.env,
  });
  if (!stdout.includes(REQUIRED_WRANGLER_VERSION)) {
    throw new WranglerD1TransportError(
      `Local Wrangler version mismatch: expected ${REQUIRED_WRANGLER_VERSION}, got output: ${stdout.trim().slice(0, 200)}`,
    );
  }
}

/* ------------------------------------------------------------------ */
/* Read-only D1 database                                              */
/* ------------------------------------------------------------------ */

/** Injectable delay — the real implementation sleeps via setTimeout; tests
 * inject a no-op/instant fake so the retry policy is exercised without
 * slowing the suite. */
export type DelayFn = (ms: number) => Promise<void>;

export const realDelay: DelayFn = (ms) =>
  new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

/** Bounded, deterministic retry policy for D3A.4: at most 3 total attempts
 * per read query, with a 250ms delay before the 2nd attempt and a 500ms
 * delay before the 3rd — no randomness/jitter. Only transient transport
 * failures (WranglerProcessError) and non-JSON stdout
 * (WranglerMalformedJsonError) are retried; every other error (SQL guard
 * rejections, compiler/bind errors, valid-JSON semantic errors such as
 * success !== true or an unexpected result shape) propagates on the first
 * attempt. */
export const MAX_QUERY_ATTEMPTS = 3;
const RETRY_DELAYS_MS: readonly number[] = [250, 500];

export type ReadOnlyD1Options = {
  readonly wranglerBinPath: string;
  readonly configPath: string;
  readonly databaseName: string;
  readonly accountId: string;
  readonly timeoutMs?: number;
  readonly runner?: ProcessRunner;
  readonly delay?: DelayFn;
};

function isRetryableQueryError(error: unknown): boolean {
  return error instanceof WranglerProcessError || error instanceof WranglerMalformedJsonError;
}

async function runReadOnlyQueryOnce(
  options: ReadOnlyD1Options,
  compiledSql: string,
): Promise<D1Result> {
  const runner = options.runner ?? execFileProcessRunner;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const { stdout } = await runner(
    options.wranglerBinPath,
    [
      "d1",
      "execute",
      options.databaseName,
      "--remote",
      "--config",
      options.configPath,
      "--command",
      compiledSql,
      "--json",
    ],
    {
      timeoutMs,
      env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: options.accountId },
    },
  );
  return parseWranglerD1Json(stdout);
}

/**
 * Wraps `runReadOnlyQueryOnce` with the bounded retry policy above. Never
 * sends the SQL text itself in any diagnostic — only safe metadata already
 * present on the classified error (a bounded stderr summary or a stdout
 * byte length), plus attempt count and failure category.
 */
async function runReadOnlyQuery(
  options: ReadOnlyD1Options,
  compiledSql: string,
): Promise<D1Result> {
  const delay = options.delay ?? realDelay;
  let lastError: unknown;

  for (let attempt = 1; attempt <= MAX_QUERY_ATTEMPTS; attempt++) {
    try {
      return await runReadOnlyQueryOnce(options, compiledSql);
    } catch (error) {
      if (!isRetryableQueryError(error)) throw error;
      lastError = error;
      if (attempt < MAX_QUERY_ATTEMPTS) {
        await delay(RETRY_DELAYS_MS[attempt - 1] ?? 0);
      }
    }
  }

  const category =
    lastError instanceof WranglerMalformedJsonError ? "malformed-json" : "process-failure";
  const detail = lastError instanceof Error ? lastError.message : String(lastError);
  throw new WranglerD1TransportError(
    `Wrangler remote D1 read failed after ${MAX_QUERY_ATTEMPTS} attempts (category: ${category}): ${detail}`,
  );
}

function createReadOnlyPreparedStatement(
  options: ReadOnlyD1Options,
  sql: string,
  boundValues: readonly unknown[] = [],
): D1PreparedStatement {
  return {
    bind(...values: unknown[]): D1PreparedStatement {
      return createReadOnlyPreparedStatement(options, sql, values);
    },
    async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
      throw new ReadOnlyD1ViolationError("run() is not permitted on this read-only D1 transport.");
    },
    async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
      assertReadOnlySql(sql);
      const compiled = compileD1Sql(sql, boundValues);
      return (await runReadOnlyQuery(options, compiled)) as D1Result<T>;
    },
    async first<T = Record<string, unknown>>(column?: string): Promise<T | null> {
      assertReadOnlySql(sql);
      const compiled = compileD1Sql(sql, boundValues);
      const result = await runReadOnlyQuery(options, compiled);
      const row = result.results[0];
      if (row === undefined) return null;
      if (column === undefined) return row as unknown as T;
      if (!Object.prototype.hasOwnProperty.call(row, column)) {
        throw new WranglerD1TransportError(`first(): column "${column}" not present on row.`);
      }
      return (row as Record<string, unknown>)[column] as T;
    },
  };
}

export function createReadOnlyD1Database(options: ReadOnlyD1Options): D1Database {
  return {
    prepare(query: string): D1PreparedStatement {
      return createReadOnlyPreparedStatement(options, query);
    },
    async batch<T = Record<string, unknown>>(): Promise<D1Result<T>[]> {
      throw new ReadOnlyD1ViolationError(
        "batch() is not permitted on this read-only D1 transport.",
      );
    },
    async exec(): Promise<{ count: number; duration: number }> {
      throw new ReadOnlyD1ViolationError("exec() is not permitted on this read-only D1 transport.");
    },
  };
}

/**
 * Convenience constructor for the production database this backfill tool is
 * hard-bound to. Verifies the local Wrangler executable version before
 * returning the database object; the caller must resolve `repoRoot` itself
 * (this module does no filesystem walking).
 */
export async function createProductionReadOnlyD1(
  repoRoot: string,
  overrides?: Partial<ReadOnlyD1Options>,
): Promise<D1Database> {
  const wranglerBinPath =
    overrides?.wranglerBinPath ?? path.join(repoRoot, "node_modules", ".bin", "wrangler");
  const runner = overrides?.runner ?? execFileProcessRunner;
  await assertLocalWranglerVersion(runner, wranglerBinPath);

  return createReadOnlyD1Database({
    wranglerBinPath,
    configPath: overrides?.configPath ?? path.join(repoRoot, PRODUCTION_D1_CONFIG_PATH),
    databaseName: overrides?.databaseName ?? PRODUCTION_DATABASE_NAME,
    accountId: overrides?.accountId ?? PRODUCTION_ACCOUNT_ID,
    timeoutMs: overrides?.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    runner,
    ...(overrides?.delay !== undefined ? { delay: overrides.delay } : {}),
  });
}
