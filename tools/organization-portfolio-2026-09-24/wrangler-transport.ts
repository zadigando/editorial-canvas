/**
 * Write-capable D1 + R2 transports for apply.ts, backed by the Wrangler CLI
 * the operator is already logged into — the same `wrangler d1 execute
 * --remote --json` path the read-only preflight has proven against this
 * production database (tools/release-import/wrangler-d1-readonly.ts), plus
 * `wrangler r2 object put/get --remote`. No Worker is deployed; remote
 * bindings through getPlatformProxy are avoided because they were
 * reproducibly broken for this project's D1 (see
 * tools/release-import/one-shot/worker.ts).
 *
 * These are dumb pipes: every SQL statement comes from the canonical
 * Organization/media services (src/server/editorial/**) — this file authors
 * none. Values are inlined with the same tested compileD1Sql() the
 * read-only transport uses.
 *
 * Atomicity: `db.batch([...])` is sent as ONE `--command` (Wrangler 4.133
 * posts it unsplit to D1's /query endpoint, documented as executing
 * multiple statements "as a batch"). Each statement the canonical services
 * batch is additionally guarded (expected version / publication head), and
 * apply.ts re-reads and verifies the full state after every operation, so
 * any partial outcome fails closed instead of being trusted.
 *
 * Retries: a statement that passes assertReadOnlySql may be retried (same
 * bounded policy as the read-only transport). A write is NEVER retried — a
 * lost response may still have committed; the idempotent rerun reconciles.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type {
  D1Database,
  D1PreparedStatement,
  D1Result,
} from "../../src/server/editorial/db/d1-types.ts";
import type { R2Bucket, R2Object } from "../../src/server/editorial/db/r2-types.ts";
import {
  assertReadOnlySql,
  compileD1Sql,
  execFileProcessRunner,
  MAX_QUERY_ATTEMPTS,
  realDelay,
  WranglerD1TransportError,
  WranglerMalformedJsonError,
  WranglerProcessError,
  type DelayFn,
  type ProcessRunner,
} from "../release-import/wrangler-d1-readonly.ts";

export type WranglerTarget = {
  wranglerBinPath: string;
  configPath: string;
  accountId: string;
  databaseName: string;
  bucketName: string;
  timeoutMs: number;
  runner?: ProcessRunner;
  delay?: DelayFn;
};

/** Rejects SQL that is not exactly one statement (a `;` outside quotes and
 * comments), so a batch always yields exactly one result per statement. */
export function assertSingleStatement(sql: string) {
  let quote: string | null = null;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i]!;
    if (quote) {
      if (ch === quote) {
        if (sql[i + 1] === quote) i++;
        else quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") quote = ch;
    else if (ch === "-" && sql[i + 1] === "-") {
      while (i < sql.length && sql[i] !== "\n") i++;
    } else if (ch === "/" && sql[i + 1] === "*") {
      const end = sql.indexOf("*/", i + 2);
      if (end === -1) throw new WranglerD1TransportError("Unterminated block comment in SQL.");
      i = end + 1;
    } else if (ch === ";" && sql.slice(i + 1).trim() !== "") {
      throw new WranglerD1TransportError("Refusing SQL with more than one statement.");
    }
  }
  if (quote) throw new WranglerD1TransportError("Unterminated quoted string in SQL.");
}

function isReadOnly(sql: string) {
  try {
    assertReadOnlySql(sql);
    return true;
  } catch {
    return false;
  }
}

/** Parses `wrangler d1 execute --remote --json`: one result per statement.
 * For writes, every result must carry D1's numeric `meta.changes` — the
 * canonical services decide success vs. stale-version from it, so a missing
 * value must never be mistaken for "0 rows changed". (Remote D1 always
 * reports it; Wrangler's --local mode strips it, which is why this tool is
 * remote-only.) */
export function parseWranglerD1Results(
  stdout: string,
  expected: number,
  requireChanges = false,
): D1Result[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new WranglerMalformedJsonError(`Wrangler stdout was not JSON (${stdout.length} bytes).`);
  }
  if (!Array.isArray(parsed) || parsed.length !== expected)
    throw new WranglerD1TransportError(
      `Expected ${expected} D1 result(s), got ${Array.isArray(parsed) ? parsed.length : "non-array"}.`,
    );
  return parsed.map((entry) => {
    const record = entry as Record<string, unknown> | null;
    if (!record || record["success"] !== true || !Array.isArray(record["results"]))
      throw new WranglerD1TransportError("D1 statement did not report success.");
    const meta = record["meta"] as Record<string, unknown> | undefined;
    if (requireChanges && typeof meta?.["changes"] !== "number")
      throw new WranglerD1TransportError("D1 write result is missing numeric meta.changes.");
    return {
      results: record["results"] as Record<string, unknown>[],
      success: true,
      meta: (record["meta"] as Record<string, unknown>) ?? {},
    };
  });
}

type Statement = D1PreparedStatement & { readonly sql: string; readonly values: unknown[] };

export function createWranglerD1(target: WranglerTarget): D1Database {
  const runner = target.runner ?? execFileProcessRunner;
  const delay = target.delay ?? realDelay;

  async function execute(statements: readonly Statement[]): Promise<D1Result[]> {
    if (statements.length === 0) return [];
    const compiled = statements.map((statement) => {
      assertSingleStatement(statement.sql);
      return compileD1Sql(statement.sql, statement.values).trim().replace(/;$/, "");
    });
    const retryable = statements.length === 1 && isReadOnly(statements[0]!.sql);
    const attempts = retryable ? MAX_QUERY_ATTEMPTS : 1;
    let lastError: unknown;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        const { stdout } = await runner(
          target.wranglerBinPath,
          [
            "d1",
            "execute",
            target.databaseName,
            "--remote",
            "--config",
            target.configPath,
            "--command",
            compiled.join(";\n"),
            "--json",
          ],
          {
            timeoutMs: target.timeoutMs,
            env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: target.accountId },
          },
        );
        return parseWranglerD1Results(stdout, statements.length, !retryable);
      } catch (error) {
        lastError = error;
        const transient =
          error instanceof WranglerProcessError || error instanceof WranglerMalformedJsonError;
        if (!retryable || !transient || attempt === attempts) break;
        await delay(250 * attempt);
      }
    }
    throw lastError;
  }

  function statement(sql: string, values: unknown[] = []): Statement {
    return {
      sql,
      values,
      bind: (...next: unknown[]) => statement(sql, next),
      run: async <T>() => (await execute([statement(sql, values)]))[0] as D1Result<T>,
      all: async <T>() => (await execute([statement(sql, values)]))[0] as D1Result<T>,
      first: async <T>(column?: string) => {
        const row = (await execute([statement(sql, values)]))[0]!.results[0];
        if (row === undefined) return null;
        return (column === undefined ? row : (row as Record<string, unknown>)[column]) as T;
      },
    };
  }

  return {
    prepare: (sql) => statement(sql),
    batch: async <T>(statements: D1PreparedStatement[]) => {
      for (const item of statements)
        if (typeof (item as Partial<Statement>).sql !== "string")
          throw new WranglerD1TransportError("batch() only accepts statements from this database.");
      return (await execute(statements as Statement[])) as D1Result<T>[];
    },
    exec: async () => {
      throw new WranglerD1TransportError("exec() is not supported by this transport.");
    },
  };
}

/** R2 over `wrangler r2 object put/get --remote`. Only what the canonical
 * upload handler (put) and apply.ts's byte verification (get/head) use. */
export function createWranglerR2(target: WranglerTarget): R2Bucket {
  const runner = target.runner ?? execFileProcessRunner;
  const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: target.accountId };
  const objectPath = (key: string) => `${target.bucketName}/${key}`;

  async function download(key: string): Promise<Uint8Array | null> {
    const dir = mkdtempSync(path.join(tmpdir(), "mm-portfolio-r2-"));
    const file = path.join(dir, "object");
    try {
      await runner(
        target.wranglerBinPath,
        [
          "r2",
          "object",
          "get",
          objectPath(key),
          "--file",
          file,
          "--remote",
          "--config",
          target.configPath,
        ],
        { timeoutMs: target.timeoutMs, env },
      );
      return new Uint8Array(readFileSync(file));
    } catch (error) {
      if (
        error instanceof WranglerProcessError &&
        /not found|does not exist|404/i.test(error.message)
      )
        return null;
      throw error;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  const describe = (key: string, bytes: Uint8Array): R2Object => ({
    key,
    size: bytes.byteLength,
    etag: "",
  });

  return {
    async put(key, value, options) {
      if (!(value instanceof Uint8Array))
        throw new WranglerD1TransportError("R2 put only accepts Uint8Array bytes here.");
      const contentType = options?.httpMetadata?.contentType;
      if (!contentType) throw new WranglerD1TransportError("R2 put requires a content type.");
      const dir = mkdtempSync(path.join(tmpdir(), "mm-portfolio-r2-"));
      const file = path.join(dir, "object");
      try {
        writeFileSync(file, value);
        await runner(
          target.wranglerBinPath,
          [
            "r2",
            "object",
            "put",
            objectPath(key),
            "--file",
            file,
            "--content-type",
            contentType,
            "--remote",
            "--config",
            target.configPath,
          ],
          { timeoutMs: target.timeoutMs, env },
        );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
      return describe(key, value);
    },
    async get(key) {
      const bytes = await download(key);
      if (!bytes) return null;
      return {
        ...describe(key, bytes),
        body: new Blob([bytes as BlobPart]).stream() as ReadableStream<Uint8Array>,
      };
    },
    async head(key) {
      const bytes = await download(key);
      return bytes ? describe(key, bytes) : null;
    },
  };
}
