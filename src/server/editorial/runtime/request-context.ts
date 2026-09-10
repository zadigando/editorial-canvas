import { AsyncLocalStorage } from "node:async_hooks";

/**
 * The smallest safe way to carry the current request's raw Cloudflare env
 * through server-side call graphs without a mutable module-global such as
 * `let currentEnv = env` (unsafe: a Worker isolate can interleave multiple
 * in-flight requests at await points, and a plain module variable would be
 * overwritten mid-request by whichever request runs last).
 *
 * This is deliberately NOT a general framework abstraction — it is
 * installed at exactly one seam this codebase already owns: src/server.ts's
 * own `fetch(request, env, ctx)`. Nitro's Vite SSR service forwards only the
 * request; its Cloudflare adapter attaches env to request.runtime.cloudflare.
 * Direct Worker callers may supply env explicitly. AsyncLocalStorage is the same
 * primitive TanStack Start itself uses internally (its own private
 * AsyncLocalStorage instance backs getRequest()/getCookie()/etc. in
 * @tanstack/start-server-core) — it correctly isolates concurrent async
 * call graphs in both Node and the Workers runtime (Workers has supported
 * node:async_hooks' AsyncLocalStorage for years specifically for this
 * pattern), so two requests handled concurrently in the same isolate never
 * observe each other's env even though both run through this same module.
 *
 * The env itself is stored as `unknown` and validated lazily by
 * extractEditorialBinding() (env.ts) only when editorial services are
 * actually requested — storing it here does not require EDITORIAL_DB to be
 * present, so unrelated requests (the current public site) are unaffected
 * by this wrapper's mere presence.
 */
const editorialRuntimeStorage = new AsyncLocalStorage<{
  env: unknown;
  accessToken: string | undefined;
  servingOrigin: string | undefined;
}>();

/**
 * Wraps `run` so any code it calls — synchronously, or later via awaits
 * within the same call graph — can call getRequestCloudflareEnv(). Call
 * once per incoming request (src/server.ts does this around the single
 * call to the TanStack Start server entry).
 */
export function runWithEditorialRuntimeEnv<T>(env: unknown, run: () => T, request?: Request): T {
  // Snapshot the untrusted assertion at the existing request entry point.
  // Presence confers no trust; auth/index.ts verifies it only when requested.
  const accessToken = request?.headers.get("Cf-Access-Jwt-Assertion") ?? undefined;
  // Runtime-owned Request property, never an HTTP header or global __env__.
  const runtimeRequest = request as
    (Request & { runtime?: { cloudflare?: { env?: unknown } } }) | undefined;
  const requestEnv = env === undefined ? runtimeRequest?.runtime?.cloudflare?.env : env;
  let servingOrigin: string | undefined;
  if (request) {
    const url = new URL(request.url);
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password)
      servingOrigin = url.origin;
  }
  return editorialRuntimeStorage.run({ env: requestEnv, accessToken, servingOrigin }, run);
}

/**
 * The current request's raw Cloudflare env, or undefined when called
 * outside a runWithEditorialRuntimeEnv() scope (module load time, a plain
 * unit test that never set one up, etc). Deliberately does not throw here:
 * "no request context at all" and "request context present but the
 * binding is missing/malformed" are different failures — the former is not
 * even editorial-specific, the latter is what extractEditorialBinding()
 * (env.ts) turns into a clear, specific diagnostic. Callers needing a
 * hard failure use getEditorialServices() (runtime/index.ts), which
 * combines both checks into the single error future server-side code sees.
 */
export function getRequestCloudflareEnv(): unknown {
  return editorialRuntimeStorage.getStore()?.env;
}

/** Untrusted credential only. Never use this value directly as an actor. */
export function getRequestAccessToken(): string | undefined {
  return editorialRuntimeStorage.getStore()?.accessToken;
}

/** Platform-normalized request target origin captured at the Worker boundary.
 * Never consults Forwarded/X-Forwarded-* headers or SITE_ORIGIN. */
export function getRequestServingOrigin(): string | undefined {
  return editorialRuntimeStorage.getStore()?.servingOrigin;
}
