import type { R2Bucket, R2Object, R2ObjectBody, R2PutOptions } from "../../src/server/editorial/db/r2-types.ts";

type Entry = { bytes: Uint8Array; contentType?: string };
export type PutCall = { key: string; wasStream: boolean; sha256?: string };

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes).buffer as ArrayBuffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Minimal in-memory R2Bucket for tests — real bytes, real streaming
 * body semantics, no network/Miniflare dependency.
 *
 * put() emulates R2's own `sha256` integrity option: it streams/collects
 * the bytes (this mock's internal storage necessarily buffers, exactly as
 * the REAL R2 backend does server-side — the point being tested is that
 * the WORKER never does this, which `putCalls[].wasStream` proves
 * independently of how this fake store happens to keep bytes around) and,
 * if a `sha256` was supplied, verifies it and THROWS on mismatch —
 * mirroring R2 rejecting a put whose streamed bytes don't match the
 * declared checksum. */
export function createMemoryR2Bucket(): R2Bucket & {
  seed(key: string, bytes: Uint8Array, contentType?: string): void;
  putCalls: PutCall[];
} {
  const store = new Map<string, Entry>();
  const putCalls: PutCall[] = [];
  return {
    putCalls,
    seed(key, bytes, contentType) {
      store.set(key, contentType === undefined ? { bytes } : { bytes, contentType });
    },
    async put(key, value, options?: R2PutOptions): Promise<R2Object> {
      const wasStream = value instanceof ReadableStream;
      putCalls.push({ key, wasStream, ...(options?.sha256 !== undefined ? { sha256: options.sha256 } : {}) });

      const bytes =
        value instanceof Uint8Array
          ? value
          : value instanceof ArrayBuffer
            ? new Uint8Array(value)
            : typeof value === "string"
              ? new TextEncoder().encode(value)
              : new Uint8Array(await new Response(value as ReadableStream).arrayBuffer());

      let checksums: { sha256: ArrayBuffer } | undefined;
      if (options?.sha256 !== undefined) {
        const actual = await sha256Hex(bytes);
        if (actual !== options.sha256)
          throw new Error(`R2 checksum mismatch: expected sha256=${options.sha256}, computed=${actual}`);
        const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes).buffer as ArrayBuffer);
        checksums = { sha256: digest };
      }

      const contentType = options?.httpMetadata?.contentType;
      store.set(key, contentType === undefined ? { bytes } : { bytes, contentType });
      const result: R2Object = { key, size: bytes.byteLength, etag: "test-etag" };
      return {
        ...result,
        ...(options?.httpMetadata ? { httpMetadata: options.httpMetadata } : {}),
        ...(checksums ? { checksums } : {}),
      };
    },
    async get(key): Promise<R2ObjectBody | null> {
      const entry = store.get(key);
      if (!entry) return null;
      const body = new Response(new Uint8Array(entry.bytes) as BodyInit).body!;
      const base: R2ObjectBody = { key, size: entry.bytes.byteLength, etag: "test-etag", body };
      return entry.contentType !== undefined
        ? { ...base, httpMetadata: { contentType: entry.contentType } }
        : base;
    },
    async head(key): Promise<R2Object | null> {
      const entry = store.get(key);
      if (!entry) return null;
      return { key, size: entry.bytes.byteLength, etag: "test-etag" };
    },
  };
}
