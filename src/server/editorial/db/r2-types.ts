/**
 * Minimal, hand-written R2 binding surface — exactly the methods Slice 4A's
 * upload/delivery code actually calls (put/get/head), mirroring this same
 * directory's d1-types.ts and its own rationale for staying structural
 * rather than pulling in `@cloudflare/workers-types`'s large ambient type
 * surface for the sake of a handful of already-well-known method
 * signatures. Any object satisfying this shape works — both the real
 * Cloudflare R2 binding in production and miniflare's local R2 emulation in
 * dev/tests structurally satisfy it, with zero import coupling between this
 * file and either implementation.
 */
export type R2HttpMetadata = { contentType?: string };
export type R2Object = {
  key: string;
  size: number;
  etag: string;
  httpMetadata?: R2HttpMetadata;
};
export type R2ObjectBody = R2Object & { body: ReadableStream<Uint8Array> };
export type R2PutOptions = { httpMetadata?: R2HttpMetadata };
export type R2Bucket = {
  put(
    key: string,
    value: ReadableStream | ArrayBuffer | ArrayBufferView | string,
    options?: R2PutOptions,
  ): Promise<R2Object>;
  get(key: string): Promise<R2ObjectBody | null>;
  head(key: string): Promise<R2Object | null>;
};
