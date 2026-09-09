import { extractEditorialBinding } from "./env.ts";
import { getRequestCloudflareEnv, runWithEditorialRuntimeEnv } from "./request-context.ts";
import { createEditorialServices, type EditorialServices } from "./services.ts";

export type { MMCloudflareEnv } from "./env.ts";
export { MissingEditorialBindingError } from "./env.ts";
export { runWithEditorialRuntimeEnv } from "./request-context.ts";
export { createEditorialServices, type EditorialServices } from "./services.ts";

/**
 * THE server-side entry point for reaching editorial persistence during a
 * request. A future route or server function asks for this — never for
 * `env`, never for `EDITORIAL_DB` directly — so Cloudflare-specific details
 * (binding name, env shape, how the current request's env was obtained)
 * never spread through application code (task's "separate env extraction
 * from business services" requirement).
 *
 * Composes exactly two already-independent pieces, each testable alone:
 *   1. env extraction — getRequestCloudflareEnv() (request-scoped, via
 *      runWithEditorialRuntimeEnv()) + extractEditorialBinding() (structural
 *      validation, env.ts).
 *   2. service composition — createEditorialServices(db) (services.ts, no
 *      Cloudflare knowledge at all).
 *
 * Fails clearly and LAZILY: nothing here runs until a caller actually
 * invokes getEditorialServices(). Unrelated public routes do not call
 * this, so EDITORIAL_DB being absent (local dev without a binding, or any
 * environment that has never provisioned one) never breaks unrelated
 * requests — it only ever surfaces as a thrown MissingEditorialBindingError
 * to the specific caller that asked for editorial services. Public Article
 * reads explicitly handle absent bindings in ../public.ts. Never falls
 * back to an in-memory mock in its place.
 */
export function getEditorialServices(): EditorialServices {
  const env = getRequestCloudflareEnv();
  const db = extractEditorialBinding(env);
  return createEditorialServices(db);
}
