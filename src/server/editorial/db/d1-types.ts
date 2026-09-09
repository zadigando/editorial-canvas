/**
 * Minimal, hand-written D1 binding surface — exactly the methods this
 * persistence layer actually calls, not the full `@cloudflare/workers-types`
 * package. Kept local deliberately: pulling in that package would add a
 * large ambient global type surface (declaring its own `fetch`/`Response`/…
 * globals) for the sake of a handful of method signatures we already know
 * precisely from the real D1 API. Any object satisfying this shape works —
 * both the real Cloudflare D1 binding in production and miniflare's local
 * D1 emulation in dev/tests structurally satisfy it, with zero import
 * coupling between this file and either implementation.
 */
export type D1Result<T = Record<string, unknown>> = {
  results: T[];
  success: boolean;
  meta: Record<string, unknown>;
};
export type D1PreparedStatement = {
  bind(...values: unknown[]): D1PreparedStatement;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
};
export type D1Database = {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(query: string): Promise<{ count: number; duration: number }>;
};
