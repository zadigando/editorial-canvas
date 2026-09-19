/**
 * SEO Slice 4 — legacy URL migration foundation.
 *
 * Resolves an arbitrary incoming pathname against all four canonical-URL
 * tables (Article, Organization, Case, Event) and classifies it as a
 * PRIMARY match, an ALIAS match (with the current primary path it should
 * redirect to), or no match at all. Deliberately does NOT rely on
 * `content_id` alone — the whole point of this module is to know whether
 * the requested path itself was primary or an alias (see each domain's
 * `resolvePath`-equivalent, which only ever returns a bare content_id and
 * would lose that distinction).
 *
 * This module never decides whether the resolved content is actually
 * public — that is Part C's job (see server.ts's alias-redirect branch,
 * which calls the existing publicArticle/publicOrganization/publicCase/
 * publicEvent functions with the resolved primary path before ever
 * issuing a redirect). Keeping resolution and publication-visibility
 * strictly separate means this module never becomes a second,
 * independent publication-state model.
 */
import type { D1Database } from "./db/d1-types.ts";
import { getCanonicalPath as getArticleCanonicalPath } from "./persistence/canonical-urls.ts";
import { getOrganizationCanonicalPath } from "./persistence/organizations.ts";
import { getCaseCanonicalPath } from "./persistence/cases.ts";
import { getEventCanonicalPath } from "./persistence/events.ts";

export type CanonicalDomain = "article" | "organization" | "case" | "event";

export type CanonicalPathMatch =
  | { kind: "primary"; domain: CanonicalDomain; contentId: string; canonicalPath: string }
  | { kind: "alias"; domain: CanonicalDomain; contentId: string; primaryPath: string }
  | { kind: "none" };

const DOMAIN_TABLES: ReadonlyArray<{
  domain: CanonicalDomain;
  table: string;
  getPrimaryPath: (db: D1Database, contentId: string) => Promise<string | null>;
}> = [
  { domain: "article", table: "canonical_urls", getPrimaryPath: getArticleCanonicalPath },
  {
    domain: "organization",
    table: "organization_canonical_urls",
    getPrimaryPath: getOrganizationCanonicalPath,
  },
  { domain: "case", table: "case_canonical_urls", getPrimaryPath: getCaseCanonicalPath },
  { domain: "event", table: "event_canonical_urls", getPrimaryPath: getEventCanonicalPath },
];

/**
 * `table` values above are a small, fixed, hardcoded internal enum — never
 * derived from request input — so building each SELECT with the table name
 * inlined is safe; the bound parameter (`path`) still carries the only
 * caller-supplied value.
 */
export async function resolveCanonicalPath(
  db: D1Database,
  path: string,
): Promise<CanonicalPathMatch> {
  const rows = await Promise.all(
    DOMAIN_TABLES.map(({ table }) =>
      db
        .prepare(`SELECT content_id, is_primary FROM ${table} WHERE canonical_path = ?`)
        .bind(path)
        .first<{ content_id: string; is_primary: number }>(),
    ),
  );
  const index = rows.findIndex((row) => row !== null);
  if (index === -1) return { kind: "none" };
  const entry = DOMAIN_TABLES[index]!;
  const row = rows[index]!;
  if (row.is_primary) {
    return {
      kind: "primary",
      domain: entry.domain,
      contentId: row.content_id,
      canonicalPath: path,
    };
  }
  // Alias whose primary row no longer exists (e.g. the content was
  // permanently deleted after the alias was registered): never redirect
  // to a path that isn't genuinely the current primary — Part C's
  // explicit "alias whose primary canonical row no longer exists -> NO
  // redirect" requirement, enforced structurally here rather than left to
  // the caller.
  const primaryPath = await entry.getPrimaryPath(db, row.content_id);
  if (!primaryPath) return { kind: "none" };
  return { kind: "alias", domain: entry.domain, contentId: row.content_id, primaryPath };
}
