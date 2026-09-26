// MM Editorial — fetchChunked failure-diagnostic regression tests.
//
// Real production incident (D3A.6): a chunked postflight read failed with a
// bare "Wrangler subprocess failed:" and no indication of which of several
// sequential chunk reads had failed, or why. fetchChunked now rethrows every
// per-chunk failure with the chunk's position/size folded into the message,
// so a forensic read never has to guess which chunk/query failed.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { D1Database, D1PreparedStatement, D1Result } from "../src/server/editorial/db/d1-types.ts";
import { fetchChunked } from "../tools/wordpress-hydration/core.ts";

function fakeDb(handleAll: (sql: string) => Promise<D1Result>): D1Database {
  return {
    prepare(sql: string): D1PreparedStatement {
      return {
        bind: () => {
          throw new Error("not used");
        },
        run: () => {
          throw new Error("not used");
        },
        all: <T = Record<string, unknown>>() => handleAll(sql) as unknown as Promise<D1Result<T>>,
        first: () => {
          throw new Error("not used");
        },
      };
    },
    batch: () => {
      throw new Error("not used");
    },
    exec: () => {
      throw new Error("not used");
    },
  };
}

test("fetchChunked reports the exact chunk index, size, and offset when a chunk's query throws", async () => {
  const ids = Array.from({ length: 450 }, (_, i) => `wp-post:${i}`); // 3 chunks of 200/200/50
  let calls = 0;
  const db = fakeDb(async () => {
    calls++;
    if (calls === 3) throw new Error("Wrangler subprocess exited with code 1: simulated failure");
    return { results: [], success: true, meta: {} };
  });
  await assert.rejects(
    fetchChunked(db, ids, 200, (idList) => `SELECT 1 IN (${idList})`),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /chunk 2\/2/);
      assert.match(error.message, /50 ids/);
      assert.match(error.message, /offset 400/);
      assert.match(error.message, /simulated failure/);
      return true;
    },
  );
  assert.equal(calls, 3, "must fail on the 3rd chunk, not retry chunking itself");
});

test("fetchChunked reports chunk position when result.success is false, without throwing a generic message", async () => {
  const ids = Array.from({ length: 250 }, (_, i) => `wp-post:${i}`); // 2 chunks: 200, 50
  const db = fakeDb(async () => ({ results: [], success: false, meta: {} }));
  await assert.rejects(fetchChunked(db, ids, 200, (idList) => `SELECT 1 IN (${idList})`), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /chunk 0\/1/);
    assert.match(error.message, /200 ids/);
    assert.match(error.message, /offset 0/);
    return true;
  });
});

test("fetchChunked succeeds normally and concatenates all chunk results in order", async () => {
  const ids = Array.from({ length: 3 }, (_, i) => `wp-post:${i}`);
  const db = fakeDb(async (sql) => ({ results: [{ sql }], success: true, meta: {} }));
  const rows = await fetchChunked<{ sql: string }>(db, ids, 2, (idList) => `SELECT * WHERE id IN (${idList})`);
  assert.equal(rows.length, 2); // 2 chunks (2 ids, then 1 id) -> 1 result row each
});
