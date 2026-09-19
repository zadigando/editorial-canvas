/**
 * SEO Slice 4 — legacy URL migration foundation.
 *
 * Turns a resolved alias (see canonical-resolution.ts) into a real HTTP
 * redirect, but ONLY after confirming the resolved content is genuinely
 * public right now. Publication visibility is never re-derived here — the
 * exact same publicArticle/publicOrganization/publicCase/publicEvent
 * functions the real public routes already use are called with the
 * resolved PRIMARY path, so a draft-only, withdrawn, trashed or
 * permanently-deleted item is refused a redirect by construction (those
 * functions already return null for all of those states) — never a
 * second, parallel publication-state model.
 */
import { getRequestCloudflareEnv } from "./runtime/request-context.ts";
import { extractEditorialBinding } from "./runtime/env.ts";
import { resolveCanonicalPath, type CanonicalDomain } from "./canonical-resolution.ts";
import { publicArticle } from "./public.ts";
import { publicOrganization } from "./public-organizations.ts";
import { publicCase } from "./public-cases.ts";
import { publicEvent } from "./public-events.ts";

function optionalDb() {
  const env = getRequestCloudflareEnv();
  if (!env || typeof env !== "object" || !("EDITORIAL_DB" in env) || env.EDITORIAL_DB === undefined)
    return null;
  return extractEditorialBinding(env);
}

const PUBLIC_LOOKUP: Record<CanonicalDomain, (path: string) => Promise<unknown>> = {
  article: publicArticle,
  organization: publicOrganization,
  case: publicCase,
  event: publicEvent,
};

/**
 * Returns the site-relative Location to redirect a legacy alias request to,
 * or `null` when no redirect should happen: the path isn't a known alias,
 * it's already the primary path (Part D requirement 5 — a primary must
 * never redirect to itself), or the resolved content isn't currently
 * public. The caller decides the HTTP status/response shape; this function
 * only ever returns a trusted, DB-derived pathname — never anything built
 * from request input, so it can never become an open redirect.
 */
export async function resolveLegacyAliasRedirect(pathname: string): Promise<string | null> {
  const db = optionalDb();
  if (!db) return null;
  const match = await resolveCanonicalPath(db, pathname);
  if (match.kind !== "alias") return null;
  const isPublic = await PUBLIC_LOOKUP[match.domain](match.primaryPath);
  if (!isPublic) return null;
  return match.primaryPath;
}
